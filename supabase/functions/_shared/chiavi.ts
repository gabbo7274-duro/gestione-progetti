// Chiavi del progetto per le Edge Functions.
// Prima le chiavi nuove (sb_publishable_… / sb_secret_…), che Supabase mette in SUPABASE_PUBLISHABLE_KEYS e
// SUPABASE_SECRET_KEYS come JSON {"default": "…"}; poi le legacy (anon / service_role), che Supabase ritira nel 2027.

function leggi(nuove: string, legacy: string): string {
  try {
    const k = JSON.parse(Deno.env.get(nuove) ?? '{}')?.default;
    if (typeof k === 'string' && k) return k;
  } catch { /* formato inatteso: si prova la chiave legacy */ }
  const l = Deno.env.get(legacy);
  if (l) return l;
  throw new Error(`Manca la chiave del progetto: né ${nuove} né ${legacy} sono impostate`);
}

/** Chiave pubblica (come il browser): con il token dell'utente, i permessi sono i suoi. */
export const chiavePubblica = () => leggi('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');

/** Chiave secret: scavalca le RLS. Solo per il lavoro lato server. */
export const chiaveSegreta = () => leggi('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');

/** Tutte le chiavi secret valide (nuova e legacy), per riconoscere chi chiama una funzione interna. */
export function chiaviSegreteValide(): string[] {
  const tutte = new Set<string>();
  try {
    const v = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    for (const k of Object.values(v ?? {})) if (typeof k === 'string' && k) tutte.add(k);
  } catch { /* ignorato */ }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) tutte.add(legacy);
  return [...tutte];
}
