import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
// La chiave publishable (sb_publishable_…) sostituisce la vecchia "anon", che Supabase ritira nel 2027.
// VITE_SUPABASE_ANON_KEY resta accettata per compatibilità.
const chiave = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

export const configurato = !!url && !!chiave;

// Senza configurazione l'app mostra una pagina che spiega cosa manca (vedi App.tsx).
export const supabase = createClient(url || 'http://localhost:54321', chiave || 'manca-la-chiave', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
  // implicito: è il formato dei link di invito creati dal server, e vale anche per recupero password e link di accesso
});
