// Edge Function "invita-referente": l'amministratore invita una persona del cliente, o le manda di nuovo l'invito.
// Primo invito (cliente_id, nome, cognome, email):
// 1. controlla con il token di chi chiama che sia l'amministratore e che i dati vadano bene (funzione controlla_invito)
// 2. crea l'utente in Supabase Auth e gli manda l'email di invito (modello supabase/templates/invito.html)
// 3. crea il profilo "in attesa di invito" collegato al cliente
// Nuovo invito (referente_id), per chi non ha ancora scelto la password, per esempio perché il link è scaduto:
// 1. controlla_reinvito verifica che sia l'amministratore e che il referente sia ancora in attesa
// 2. Auth manda di nuovo l'invito con un link nuovo. Se lo rifiuta perché l'email risulta già confermata
//    (la persona ha aperto un link ma non ha scelto la password), parte l'email di recupero, che porta alla stessa pagina.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { cors } from '../_shared/email.ts';
import { chiavePubblica, chiaveSegreta } from '../_shared/chiavi.ts';

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const giaRegistrato = (e: { message?: string } | null) => !!e?.message?.toLowerCase().includes('already');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!;
  const { cliente_id, nome, cognome, email, referente_id, redirect } = await req.json().catch(() => ({}));
  const portale = Deno.env.get('URL_PORTALE');
  const destinazione = portale ? `${portale.replace(/\/$/, '')}/nuova-password?modo=invito` : redirect;

  // con il token di chi chiama: i controlli li fa il database (controlla_invito e controlla_reinvito vogliono l'amministratore collegato).
  // verify_jwt è spento (vedi config.toml): senza un token valido qui si ferma tutto.
  const comeUtente = createClient(url, chiavePubblica(), { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } });
  const admin = createClient(url, chiaveSegreta(), { auth: { persistSession: false } });

  if (referente_id) {
    const { data: r, error: errControllo } = await comeUtente.rpc('controlla_reinvito', { p_id: referente_id });
    if (errControllo) return json({ errore: errControllo.code === 'P0001' ? errControllo.message : 'Accesso non valido: entra di nuovo nel portale.' }, 400);
    const indirizzo = (r as { email: string }).email;
    const { error: errInvito } = await admin.auth.admin.inviteUserByEmail(indirizzo, { redirectTo: destinazione });
    if (!errInvito) return json({ email: indirizzo });
    if (giaRegistrato(errInvito)) {
      // flowType implicit come il portale: il link porta i token nell'indirizzo e non serve un codice salvato qui
      const pubblico = createClient(url, chiavePubblica(), { auth: { persistSession: false, flowType: 'implicit' } });
      const { error: errRecupero } = await pubblico.auth.resetPasswordForEmail(indirizzo, { redirectTo: destinazione });
      if (!errRecupero) return json({ email: indirizzo });
    }
    return json({ errore: 'Non è stato possibile inviare di nuovo l’invito: riprova tra qualche minuto.' }, 400);
  }

  const { data: ok, error: errControllo } = await comeUtente.rpc('controlla_invito', { p_cliente: cliente_id, p_nome: nome, p_cognome: cognome, p_email: email });
  if (errControllo) return json({ errore: errControllo.code === 'P0001' ? errControllo.message : 'Accesso non valido: entra di nuovo nel portale.' }, 400);

  const indirizzo = (ok as { email: string }).email;
  const { data: invito, error: errInvito } = await admin.auth.admin.inviteUserByEmail(indirizzo, {
    redirectTo: destinazione,
    data: { nome: String(nome).trim(), cognome: String(cognome).trim() },
  });
  if (errInvito || !invito.user) {
    return json({ errore: giaRegistrato(errInvito) ? 'Questa email è già associata a un account.' : 'Non è stato possibile inviare l’invito: riprova tra qualche istante.' }, 400);
  }
  const { error: errProfilo } = await admin.rpc('crea_profilo_invitato', { p_user: invito.user.id, p_cliente: cliente_id, p_nome: nome, p_cognome: cognome, p_email: indirizzo });
  if (errProfilo) {
    await admin.auth.admin.deleteUser(invito.user.id);
    return json({ errore: 'Non è stato possibile creare il referente: riprova.' }, 400);
  }
  return json({ email: indirizzo });
});
