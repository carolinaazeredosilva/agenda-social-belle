// Recebe as métricas dos robôs (Meta Ads, Google Ads, GA4 e Instagram) e grava em painel_dados.
// Quem chama precisa da chave PAINEL_CHAVE, que só serve para isto: não lê nada e não dá acesso ao banco.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const CHAVE = /^(?:(?:trafego|trafego-google|trafego-ga4|instagram)\/[a-z0-9-]+|insights)\.json$/;
const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
const resumo = async (t: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));

async function igual(a: string, b: string) {
  const [x, y] = [await resumo(a), await resumo(b)];
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return resposta(405, { erro: 'método' });
  const certa = Deno.env.get('PAINEL_CHAVE') || '';
  if (certa.length < 32 || !(await igual(req.headers.get('x-painel-chave') || '', certa))) return resposta(401, { erro: 'chave' });
  let c: { chave?: unknown; dados?: unknown };
  try {
    const t = await req.text(); if (t.length > 2_000_000) return resposta(413, { erro: 'tamanho' });
    c = JSON.parse(t);
  } catch { return resposta(400, { erro: 'json' }); }
  if (typeof c?.chave !== 'string' || !CHAVE.test(c.chave) || c.dados === null || typeof c.dados !== 'object') return resposta(400, { erro: 'conteúdo' });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { error } = await sb.from('painel_dados').upsert({ chave: c.chave, dados: c.dados, atualizado_em: new Date().toISOString() });
  return error ? resposta(500, { erro: 'gravação' }) : resposta(200, { ok: true, chave: c.chave });
});
