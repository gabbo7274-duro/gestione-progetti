-- Gestione progetti · correzione di salva_prestatore
-- Su Supabase le richieste del portale hanno attivo "safeupdate": ogni UPDATE o DELETE senza WHERE viene
-- rifiutato ("UPDATE requires a WHERE clause"), anche dentro le funzioni. prestatore ha una sola riga
-- (id = true): la si indica esplicitamente. Stessa firma: i permessi di 06_permessi restano validi.

create or replace function salva_prestatore(p_nome text, p_indirizzo text, p_cap text, p_citta text, p_cf text, p_piva text, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me profili := _richiedi_admin(); v_cf text := upper(regexp_replace(coalesce(p_cf, ''), '\s+', '', 'g'));
  v_piva text := regexp_replace(coalesce(p_piva, ''), '\s+', '', 'g'); v_cap text := trim(coalesce(p_cap, '')); v_email text := trim(coalesce(p_email, ''));
begin
  if coalesce(trim(p_nome), '') = '' then perform _errore('Inserisci nome e cognome.'); end if;
  if v_cap <> '' and v_cap !~ '^\d{5}$' then perform _errore('Il CAP ha 5 cifre.'); end if;
  if v_cf <> '' and v_cf !~ '^[A-Z0-9]{16}$' then perform _errore('Il codice fiscale ha 16 caratteri: controlla di averlo scritto tutto.'); end if;
  if v_cf <> '' and not cf_persona_valido(v_cf) then perform _errore('Il codice fiscale non è valido: probabilmente c’è un carattere sbagliato.'); end if;
  if v_piva <> '' and v_piva !~ '^\d{11}$' then perform _errore('La partita IVA ha 11 cifre: controlla di averla scritta tutta.'); end if;
  if v_piva <> '' and not piva_valida(v_piva) then perform _errore('La partita IVA non è valida: probabilmente c’è una cifra sbagliata.'); end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then perform _errore('Inserisci un’email valida.'); end if;
  update prestatore set nome = trim(p_nome), indirizzo = trim(coalesce(p_indirizzo, '')), cap = v_cap, citta = trim(coalesce(p_citta, '')),
    cf = v_cf, piva = v_piva, email = v_email
  where id;
  return jsonb_build_object('messaggio', 'I tuoi dati sono salvati');
end $$;
