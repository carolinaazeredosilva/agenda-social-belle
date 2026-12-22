// Liga o canal do YouTube da Belle à Agenda Social.
//
// POST { acao: "status" }  -> { chaves, conectado, canal }          (só a dona, com o login da Agenda)
// POST { acao: "iniciar" } -> { url } da tela de permissão do Google (só a dona)
// GET ?code&state          -> volta do Google: guarda a conexão e devolve a pessoa para a Agenda
//
// O GET chega sem login (verify_jwt = false). A segurança dele é o "state": assinado aqui, só é entregue
// para a dona e vale 15 minutos.
import { banco, CFG } from "../_shared/agente.ts";
import { trocarToken, YT, YtErro } from "../_shared/youtube.ts";

const APP = (Deno.env.get("AGENDA_URL") || "https://carolinaazeredosilva.github.io/agenda-social-belle/").trim();
const VOLTA = Deno.env.get("SUPABASE_URL") + "/functions/v1/yt-conectar";
const ESCOPOS = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const resp = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const voltar = (resultado: string) =>
  new Response(null, { status: 302, headers: { Location: APP + "?youtube=" + encodeURIComponent(resultado) } });

async function assinar(txt: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("yt-conectar:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const b = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(txt)));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function novoState() {
  const base = Date.now() + 15 * 60e3 + "." + crypto.randomUUID();
  return base + "." + (await assinar(base));
}
async function stateVale(s: string) {
  const [ate, id, ass] = s.split(".");
  return !!ass && Number(ate) > Date.now() && ass === (await assinar(ate + "." + id));
}

async function daVolta(q: URLSearchParams) {
  if (!(await stateVale(q.get("state") || ""))) return voltar("link vencido, tente conectar de novo");
  if (q.get("error")) return voltar("permissão não concedida");
  try {
    const t = await trocarToken({ grant_type: "authorization_code", code: q.get("code") || "", redirect_uri: VOLTA });
    if (!t.refresh_token) return voltar("o Google não mandou a chave de renovação, tente de novo");
    if (!/youtube\.upload/.test(t.scope || "")) return voltar("faltou marcar a permissão de enviar vídeos");
    const r = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: "Bearer " + t.access_token } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return voltar("não consegui ler o canal: " + (j?.error?.message || r.status));
    const canal = j.items?.[0];
    if (canal?.id !== YT.canalId) return voltar("o canal escolhido foi " + (canal?.snippet?.title || "outro") + ", escolha Belle Software");
    const { error } = await banco().from("yt_conta").upsert({
      id: 1, refresh_token: t.refresh_token, canal_id: canal.id, canal: canal.snippet.title, conectado_em: new Date().toISOString(),
    });
    return voltar(error ? "não consegui guardar a conexão: " + error.message : "ok");
  } catch (e) {
    return voltar(e instanceof YtErro ? e.message : "erro inesperado, tente de novo");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "GET") return await daVolta(new URL(req.url).searchParams);
  if (req.method !== "POST") return resp(405, { erro: "método não aceito" });

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = jwt ? await banco().auth.getUser(jwt) : { data: null };
  if ((u?.user?.email || "").toLowerCase() !== CFG.dona) return resp(403, { erro: "Só a dona da Agenda conecta o YouTube." });

  const { acao } = await req.json().catch(() => ({ acao: "" }));
  const chaves = !!(YT.clientId && YT.clientSecret);
  if (acao === "status") {
    const { data, error } = await banco().from("yt_conta").select("canal").eq("id", 1).maybeSingle();
    return resp(200, { chaves, tabela: !error, conectado: chaves && !!data, canal: data?.canal || null });
  }
  if (acao === "iniciar") {
    if (!chaves) return resp(409, { erro: "Faltam as chaves do Google no repositório." });
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: YT.clientId, redirect_uri: VOLTA, response_type: "code", scope: ESCOPOS,
      access_type: "offline", prompt: "consent select_account", state: await novoState(),
    }).toString();
    return resp(200, { url: url.toString() });
  }
  return resp(400, { erro: "ação desconhecida" });
});
