# Gestione progetti

Portale per seguire i progetti dei clienti: novità, richieste, preventivi, pagamenti e scadenze.
Ha due versioni, **admin** e **cliente**, costruite sul design “nuovo stile” di Claude Design.

- **`supabase/`**: il database e tutta la logica (Postgres su Supabase), le Edge Functions per le email e i modelli delle email di accesso.
- **`web/`**: il portale (React + Vite + TypeScript). Mostra i dati e chiama le funzioni del database, senza regole sue.

## Dove sta la logica

Le regole del portale stanno nel database, in `supabase/migrations/`. Il browser non scrive mai direttamente nelle tabelle (le RLS lo vietano): ogni pulsante chiama una funzione con `supabase.rpc(...)`. La funzione controlla chi la chiama, applica le regole, aggiorna i dati, scrive la cronologia e mette in coda le email.

| File | Cosa contiene |
| --- | --- |
| `…01_schema.sql` | Tabelle, tipi, permessi di lettura (RLS): il cliente vede solo i suoi dati e mai le bozze |
| `…02_calcoli.sql` | Calcolo dei preventivi (ritenuta 20%, marca da bollo sopra 77,47 €, IVA o forfettario), controlli su partita IVA e codice fiscale, formattazione |
| `…03_notifiche.sql` | Chi riceve quale email (preferenze, “le mie richieste” / “tutte”, riepilogo delle 18) e coda `email_outbox` |
| `…04_azioni.sql` | Le azioni: richieste, messaggi, preventivi (bozza, invio con numerazione, risposta del cliente), pagamenti e ricevute, novità, scadenze, link, note, dati fiscali |
| `…05_letture.sql` | Una funzione per ogni schermata (`da_gestire`, `dettaglio_richiesta`, `dettaglio_progetto`, …) con stati e permessi già calcolati, documenti PDF |
| `…06_permessi.sql` | Chi può chiamare quali funzioni, bucket privato degli allegati, avvisi automatici delle scadenze (pg_cron) |
| `…07_prestatore_where.sql`, `…08_reinvia_invito.sql` | Correzioni successive: `WHERE` in `salva_prestatore`, nuovo invito ai referenti ancora in attesa |

I test dei flussi principali sono in `supabase/tests/`. Girano su un Postgres qualsiasi, senza Supabase:

```bash
supabase/tests/run.sh
```

## Mettere in piedi Supabase

Il progetto online è `gabri-gestionale` (ref `jgxfqcxkmbdclpyzgrop`). La CLI si usa con `npx supabase …`, sempre dalla cartella `gestione-progetti`. Dalla versione 3 i comandi `db` puntano al database locale: per quello online serve `--remote`.

1. Crea un progetto su [supabase.com](https://supabase.com) (regione UE), poi collega la cartella e carica il database:

   ```bash
   npx supabase login
   npx supabase link --project-ref IL_TUO_PROJECT_REF
   npx supabase db push --remote --dry-run
   npx supabase db push --remote
   ```

   I dati di esempio (`supabase/seed.sql`) servono solo in locale (`supabase start` e `supabase db reset`). Non caricarli in produzione: niente `--include-seed`.

2. **Impostazioni di accesso.** Stanno in `supabase/config.toml`: iscrizioni chiuse (accesso solo su invito), password di almeno 10 caratteri, modelli delle email. La sezione `[remotes.production]` contiene Site URL e Redirect URLs del portale online. Si caricano con:

   ```bash
   npx supabase config diff
   npx supabase config push
   ```

   Sul piano gratuito Supabase accetta i modelli delle email solo con un SMTP tuo (punto 4). Finché manca, `config push` si ferma con l’errore `entitlement_required`.

3. **Crea il tuo utente amministratore.** In Authentication › Users usa “Add user” con la tua email, una password e “Auto Confirm User”. Poi, nell’editor SQL:

   ```sql
   insert into profili (id, ruolo, nome, cognome, email)
   select id, 'admin', 'Nome', 'Cognome', email from auth.users where email = 'la-tua@email.it';
   ```

   I tuoi dati per preventivi e ricevute li compili dal portale, nella pagina “I tuoi dati”.

4. **SMTP (Authentication › SMTP Settings).** Quello di Supabase manda email solo agli indirizzi del team del progetto, con limiti molto bassi: per inviti e notifiche ai clienti serve un SMTP tuo, per esempio Resend con un dominio verificato. Dopo, `npx supabase config push` carica anche i modelli `supabase/templates/invito.html`, `recupero.html` e `link-accesso.html`, che hanno la stessa grafica delle notifiche.

5. **Edge Functions.** Le impostazioni `verify_jwt` sono in `config.toml`: spente per tutte e due, perché la verifica della piattaforma funziona solo con le chiavi legacy, e i controlli li fanno le funzioni stesse.

   ```bash
   npx supabase functions deploy invia-email invita-referente --use-api
   ```

   ```bash
   npx supabase secrets set RESEND_API_KEY=... EMAIL_MITTENTE="Gestione progetti <notifiche@tuodominio.it>" URL_PORTALE=https://indirizzo-del-portale
   ```

   - `invita-referente`: il pulsante “Invita referente” crea l’utente e manda l’invito. “Invia di nuovo l’invito”, accanto a chi è ancora in attesa, manda un link nuovo (per esempio se il primo è scaduto).
   - `invia-email`: spedisce la coda delle notifiche. Le email di chi ha scelto il riepilogo partono insieme dalle 18:00.
   - Le chiavi del progetto le leggono da `SUPABASE_SECRET_KEYS` / `SUPABASE_PUBLISHABLE_KEYS` (nuove) e, in mancanza, da quelle legacy (`supabase/functions/_shared/chiavi.ts`).
   - `EMAIL_RISPOSTA`, facoltativo, è l’indirizzo a cui arrivano le risposte alle notifiche.

6. **Invio delle email ogni minuto.** `invia-email` accetta solo chiamate con l’header `x-cron-secret` uguale al segreto `CRON_SECRET`, oppure con una chiave secret del progetto. Il segreto si genera a caso e si salva in due posti: tra i segreti delle funzioni e nel Vault del database, da dove lo legge il job. Nell’editor SQL:

   ```sql
   create extension if not exists pg_net;

   select vault.create_secret('LO_STESSO_VALORE_DI_CRON_SECRET', 'invia_email_cron_secret', 'Segreto condiviso con la Edge Function invia-email');

   select cron.schedule('invia-email', '* * * * *', $job$
     select net.http_post(
       url := 'https://IL_TUO_PROJECT_REF.supabase.co/functions/v1/invia-email',
       headers := jsonb_build_object('Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'invia_email_cron_secret')),
       body := '{}'::jsonb,
       timeout_milliseconds := 20000)
   $job$);
   ```

   Per controllare che funzioni: `select status_code, content from net._http_response order by created desc limit 5;` deve mostrare `200` e `{"inviate":…,"errori":…}`. Le email in coda e gli eventuali errori sono in `email_outbox`.

   Gli avvisi delle scadenze (30 giorni prima) li pianifica già la migrazione, ogni giorno alle 7 UTC (le 8 d’inverno, le 9 d’estate).

## Il portale web

```bash
cd web
```

```bash
npm install
```

```bash
cp .env.example .env.local
```

In `.env.local` metti l’URL del progetto e la chiave publishable `sb_publishable_…` (Project Settings › API Keys). La vecchia chiave `anon` in `VITE_SUPABASE_ANON_KEY` funziona ancora, ma Supabase la ritira nel 2027. Poi:

```bash
npm run dev
```

Per la pubblicazione, `npm run build` crea la cartella `web/dist`, da caricare su Vercel, Netlify o simili. Su Vercel il file `vercel.json` fa funzionare i link diretti alle pagine. Su Netlify serve un file `public/_redirects` con `/*  /index.html  200`. Non va aggiunto se pubblichi su Cloudflare: lo rifiuta e il deploy fallisce.

**Su Cloudflare** (configurazione in `web/wrangler.jsonc`): il Worker `gestione-progetti` è collegato a questo repository GitHub e si ripubblica a ogni push su `main` (Workers Builds: cartella `web`, build `npm run build`, deploy `npx wrangler deploy`, `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` come *build variables*). Per pubblicare a mano dal PC: la prima volta `npx wrangler login`, poi `npm run deploy`, che crea la build e la pubblica. Le variabili `VITE_…` finiscono nella build, quindi `.env.local` va compilato prima. Dopo la prima pubblicazione metti l'indirizzo del portale nella Site URL e nelle Redirect URLs di Supabase e nel segreto `URL_PORTALE`.

`VITE_EMAIL_CONTATTO`, facoltativa, è l’indirizzo mostrato a chi ha l’account disattivato.

### Struttura

- `src/admin/`: Da gestire, clienti, progetto, editor delle novità, richiesta, i tuoi dati
- `src/cliente/`: i miei progetti, progetto, nuova o modifica richiesta, richiesta
- `src/comune/`: intestazione, sessione, notifiche, parti condivise della richiesta, stampa dei PDF
- `src/componenti/`: i componenti del design (Logo, Badge di stato, Allegato, Testo formattato, Riepilogo preventivo, Preventivo e Ricevuta in PDF)
- `src/stile.css`: colori, caratteri e misure del “nuovo stile”

## Cosa c’è in più rispetto al design

- **Nuovo cliente, nuovo progetto, modifica o archiviazione del progetto e disattivazione di un referente.** Il design non aveva queste schermate. Le ho aggiunte con gli stessi elementi grafici: finestre e pulsanti secondari.
- **Quando il cliente accetta un preventivo, la richiesta passa da “Nuova” ad “Accettata”.** Così compare in Da gestire tra quelle da iniziare. Nel prototipo restava “Nuova” e non compariva da nessuna parte.
- **I PDF si creano con la stampa del browser** (“Salva come PDF”) da una pagina A4 identica ai documenti del design.
- **La barra demo del prototipo non c’è**: cambio ruolo, posta in uscita simulata, errore simulato.
