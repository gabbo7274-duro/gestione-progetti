-- Gestione progetti · nuovo invito a un referente
-- controlla_invito rifiuta un'email che ha già un profilo, anche se la persona non ha mai scelto la password
-- (per esempio perché il link dell'invito è scaduto). Questa funzione permette di mandarle di nuovo l'invito:
-- la usa la Edge Function "invita-referente" con il token dell'amministratore, poi Auth manda un link nuovo.

create or replace function controlla_reinvito(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me profili := _richiedi_admin(); p profili;
begin
  select * into p from profili where id = p_id and ruolo = 'cliente';
  if not found then perform _errore('Referente non trovato.'); end if;
  if not p.invito_in_attesa then perform _errore('Questo referente ha già scelto la password. Se l’ha dimenticata, può chiederne una nuova dalla pagina di accesso.'); end if;
  if not p.attivo then perform _errore('Il referente è disattivato: riattivalo prima di inviare di nuovo l’invito.'); end if;
  return jsonb_build_object('email', p.email);
end $$;

grant execute on function controlla_reinvito(uuid) to authenticated;
