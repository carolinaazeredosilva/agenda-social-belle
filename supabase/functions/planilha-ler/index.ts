// Lê as planilhas do calendário para quem está logado, para elas não precisarem do link aberto.
// Segredos: GOOGLE_CONTA_SERVICO (JSON da conta de serviço, só leitura) e PLANILHAS (ids separados por vírgula).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const EQUIPE = ['carolinaazeredosilva@gmail.com', 'mariocesarseibel@gmail.com'];
const ABAS = ['Calendário', 'Stories'];
const ORIGEM = 'https://carolinaazeredosilva.github.io';
const cab = { 'Access-Control-Allow-Origin': ORIGEM, 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST', 'Content-Type': 'application/json', Vary: 'Origin' };
const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: cab });
const b64 = (b: Uint8Array | string) => btoa(typeof b === 'string' ? b : String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

let guardado = { token: '', ate: 0 };
async function tokenGoogle() {
  if (guardado.ate > Date.now() + 60_000) return guardado.token;
  const c = JSON.parse(Deno.env.get('GOOGLE_CONTA_SERVICO')!), agora = Math.floor(Date.now() / 1000);
  const corpo = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64(JSON.stringify({ iss: c.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly', aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600 }))}`;
  const der = Uint8Array.from(atob(c.private_key.replace(/-----[^-]+-----|\s/g, '')), (x) => x.charCodeAt(0));
  const chave = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const assinado = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(corpo)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${b64(assinado)}` }) });
  if (!r.ok) throw new Error('login do Google');
  const j = await r.json(); guardado = { token: j.access_token, ate: Date.now() + j.expires_in * 1000 };
  return guardado.token;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  if (req.method !== 'POST') return resposta(405, { erro: 'método' });
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  const { data } = await sb.auth.getUser(jwt);
  if (!data?.user?.email || !EQUIPE.includes(data.user.email.toLowerCase())) return resposta(403, { erro: 'sem acesso' });
  const { planilha, aba } = await req.json().catch(() => ({}));
  if (!(Deno.env.get('PLANILHAS') || '').split(',').map((x) => x.trim()).filter(Boolean).includes(planilha) || !ABAS.includes(aba)) return resposta(400, { erro: 'planilha ou aba fora da lista' });
  try {
    const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${planilha}/values/${encodeURIComponent(`'${aba}'`)}?valueRenderOption=FORMATTED_VALUE`, { headers: { Authorization: `Bearer ${await tokenGoogle()}` } });
    if (!r.ok) return resposta(502, { erro: `Google ${r.status}` });
    const linhas: string[][] = (await r.json()).values || [], n = Math.max(0, ...linhas.map((l) => l.length));
    // A leitura antiga (CSV) trazia todas as linhas com o mesmo número de colunas.
    return resposta(200, { values: linhas.map((l) => Array.from({ length: n }, (_, i) => String(l[i] ?? ''))) });
  } catch { return resposta(502, { erro: 'leitura' }); }
});
