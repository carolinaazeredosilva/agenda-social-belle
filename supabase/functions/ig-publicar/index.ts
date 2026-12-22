// Publica no Instagram, no Facebook e no YouTube Shorts o que a Kaká agendou pelo botão "Agendar na Meta" da Agenda Social.
//
// Roda a cada minuto (pg_cron, ver supabase/migrations/*_ig_agendamentos.sql) e também quando o app chama
// logo depois de agendar. Não recebe nada para publicar: só olha a tabela ig_agendamentos e publica as linhas
// cuja hora já chegou. Por isso pode ficar sem login (verify_jwt = false): chamar a mais não publica nada a mais.
//
// Instagram: cria o contêiner da mídia, espera a Meta processar (vídeo pode levar minutos, então a espera
// continua nas próximas rodadas) e publica. Facebook: publica direto na página.
// YouTube: envia o vídeo do Reels como Short público (ver _shared/youtube.ts).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { publicarShort, YtErro } from "../_shared/youtube.ts";

const env = (k: string, padrao = "") => (Deno.env.get(k) ?? padrao).trim();
const API = "https://graph.facebook.com/" + env("IG_API_VERSION", "v23.0");
const TOKEN = env("IG_PUBLICAR_TOKEN") || env("IG_RESPOSTAS_TOKEN");
const IG_USER_ID = env("IG_USER_ID");
const MAX_TENTATIVAS = 3;
const ESPERA_MAX_MIN = 45; // vídeo que não termina de processar em 45 min vira erro

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resp = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function banco(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
}

/* ---------------- Meta ---------------- */

class MetaErro extends Error {
  constructor(msg: string, public temporario = false) {
    super(msg);
  }
}

async function meta(metodo: "GET" | "POST", caminho: string, params: Record<string, unknown> = {}, token = TOKEN) {
  if (!token) throw new MetaErro("falta a chave IG_PUBLICAR_TOKEN no repositório");
  const url = new URL(caminho.startsWith("http") ? caminho : API + "/" + caminho.replace(/^\//, ""));
  let init: RequestInit = { method: metodo };
  if (metodo === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    url.searchParams.set("access_token", token);
  } else {
    init = { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(params) };
  }
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j.error || {};
    // 1, 2, 4, 17, 32, 341 e 5xx costumam passar sozinhos; o resto é problema da peça ou da chave.
    const temp = r.status >= 500 || [1, 2, 4, 17, 32, 341, 9007].includes(Number(e.code)) || !!e.is_transient;
    throw new MetaErro(`${e.error_user_msg || e.message || "erro HTTP " + r.status} (código ${e.code ?? r.status}${e.error_subcode ? "/" + e.error_subcode : ""})`, temp);
  }
  return j;
}

type Pagina = { id: string; token: string; igId: string };
let paginaCache: Pagina | null = null;
async function pagina(): Promise<Pagina> {
  if (paginaCache) return paginaCache;
  const r = await meta("GET", "me/accounts", { fields: "id,name,access_token,instagram_business_account{id,username}", limit: 100 });
  const ps = (r.data || []).filter((p: any) => p.instagram_business_account);
  if (!ps.length) throw new MetaErro("a chave não enxerga nenhuma página do Facebook com o Instagram da Belle ligado");
  const p = ps.find((p: any) => p.instagram_business_account.id === IG_USER_ID)
    || ps.find((p: any) => /belle/i.test(p.instagram_business_account.username || ""))
    || ps[0];
  paginaCache = { id: p.id, token: p.access_token, igId: p.instagram_business_account.id };
  return paginaCache;
}

/* ---------------- tabela ---------------- */

type Midia = { path: string; video?: boolean };
type Linha = {
  id: string; item_id: string; rede: "instagram" | "facebook" | "youtube"; tipo: "foto" | "carrossel" | "reels" | "story";
  midias: Midia[]; legenda: string | null; titulo?: string | null; quando: string; grupo: string | null; ordem: number;
  status: string; etapa: Record<string, any>; tentativas: number; criado_em: string; atualizado_em: string;
};

async function linkAssinado(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from("artes").createSignedUrl(path, 3 * 3600);
  if (error || !data?.signedUrl) throw new MetaErro("não achei a arte " + path + " no armazenamento");
  return data.signedUrl;
}

/* ---------------- Instagram ---------------- */

async function igStatus(id: string): Promise<string> {
  const r = await meta("GET", id, { fields: "status_code,status" });
  if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new MetaErro("a Meta recusou a mídia: " + (r.status || r.status_code));
  return r.status_code || "IN_PROGRESS";
}

/** Um passo do Instagram. Devolve "pronto" quando publicou, "esperando" quando o vídeo ainda processa. */
async function passoInstagram(db: SupabaseClient, l: Linha, et: Record<string, any>) {
  const ig = IG_USER_ID || (await pagina()).igId;
  const leg = l.legenda || "";
  const url = (m: Midia) => linkAssinado(db, m.path);

  if (!et.conteiner) {
    if (l.tipo === "carrossel") {
      if (!et.filhos) {
        const filhos: string[] = [];
        for (const m of l.midias.slice(0, 20)) {
          const p: Record<string, unknown> = { is_carousel_item: true };
          if (m.video) { p.media_type = "VIDEO"; p.video_url = await url(m); } else p.image_url = await url(m);
          filhos.push((await meta("POST", `${ig}/media`, p)).id);
        }
        et.filhos = filhos;
      }
      for (const f of et.filhos) if ((await igStatus(f)) !== "FINISHED") return "esperando";
      et.conteiner = (await meta("POST", `${ig}/media`, { media_type: "CAROUSEL", children: et.filhos.join(","), caption: leg })).id;
    } else {
      const m = l.midias[0];
      const p: Record<string, unknown> = {};
      if (l.tipo === "reels") { p.media_type = "REELS"; p.video_url = await url(m); p.share_to_feed = true; p.caption = leg; if (l.midias[1]) p.cover_url = await url(l.midias[1]); }
      else if (l.tipo === "story") { p.media_type = "STORIES"; if (m.video) p.video_url = await url(m); else p.image_url = await url(m); }
      else { p.image_url = await url(m); p.caption = leg; }
      et.conteiner = (await meta("POST", `${ig}/media`, p)).id;
    }
  }
  if ((await igStatus(et.conteiner)) !== "FINISHED") return "esperando";
  const pub = await meta("POST", `${ig}/media_publish`, { creation_id: et.conteiner });
  let link = "";
  try { link = (await meta("GET", pub.id, { fields: "permalink" })).permalink || ""; } catch { /* sem link, tudo bem */ }
  return { id: pub.id as string, link };
}

/* ---------------- Facebook ---------------- */

async function fbVideo(pg: Pagina, rota: "video_reels" | "video_stories", arquivo: string, fim: Record<string, unknown>) {
  const ini = await meta("POST", `${pg.id}/${rota}`, { upload_phase: "start" }, pg.token);
  const up = await fetch(ini.upload_url || `https://rupload.facebook.com/video-upload/v23.0/${ini.video_id}`, {
    method: "POST", headers: { Authorization: "OAuth " + pg.token, file_url: arquivo },
  });
  const uj = await up.json().catch(() => ({}));
  if (!up.ok || uj.success === false) throw new MetaErro("o Facebook não recebeu o vídeo (" + (uj.debug_info?.message || up.status) + ")", up.status >= 500);
  const r = await meta("POST", `${pg.id}/${rota}`, { upload_phase: "finish", video_id: ini.video_id, ...fim }, pg.token);
  return (r.post_id || ini.video_id) as string;
}

async function passoFacebook(db: SupabaseClient, l: Linha) {
  const pg = await pagina();
  const leg = l.legenda || "";
  const url = (m: Midia) => linkAssinado(db, m.path);
  let id = "";
  if (l.tipo === "reels") {
    id = await fbVideo(pg, "video_reels", await url(l.midias[0]), { video_state: "PUBLISHED", description: leg });
  } else if (l.tipo === "story") {
    const m = l.midias[0];
    if (m.video) id = await fbVideo(pg, "video_stories", await url(m), {});
    else {
      const foto = await meta("POST", `${pg.id}/photos`, { url: await url(m), published: false }, pg.token);
      id = (await meta("POST", `${pg.id}/photo_stories`, { photo_id: foto.id }, pg.token)).post_id || foto.id;
    }
  } else if (l.tipo === "carrossel") {
    if (l.midias.some((m) => m.video)) throw new MetaErro("carrossel com vídeo não sai no Facebook pela API: publique esse à mão");
    const fotos: string[] = [];
    for (const m of l.midias) fotos.push((await meta("POST", `${pg.id}/photos`, { url: await url(m), published: false }, pg.token)).id);
    id = (await meta("POST", `${pg.id}/feed`, { message: leg, attached_media: fotos.map((f) => ({ media_fbid: f })) }, pg.token)).id;
  } else {
    const r = await meta("POST", `${pg.id}/photos`, { url: await url(l.midias[0]), message: leg }, pg.token);
    id = r.post_id || r.id;
  }
  return { id, link: id ? "https://www.facebook.com/" + id : "" };
}

/* ---------------- YouTube ---------------- */

async function passoYoutube(db: SupabaseClient, l: Linha, et: Record<string, any>) {
  if (l.tipo !== "reels") throw new YtErro("só Reels vai para o YouTube Shorts");
  return await publicarShort(db, {
    titulo: (l.titulo || "").trim() || "Belle Software", descricao: l.legenda || "", arquivo: await linkAssinado(db, l.midias[0].path),
  }, et, async () => {
    const { error } = await db.from("ig_agendamentos").update({ etapa: et }).eq("id", l.id);
    if (error) throw new YtErro("não consegui guardar o andamento do envio: " + error.message, true);
  });
}

/* ---------------- rodada ---------------- */

async function processar(db: SupabaseClient, l: Linha) {
  // Story de sequência só sai depois do anterior da mesma rede.
  if (l.grupo && l.ordem > 0) {
    const { data: antes } = await db.from("ig_agendamentos").select("id")
      .eq("grupo", l.grupo).eq("rede", l.rede).lt("ordem", l.ordem).in("status", ["pendente", "processando"]).limit(1);
    if (antes?.length) return "fila";
  }
  const et = { ...(l.etapa || {}) };
  try {
    const r = l.rede === "instagram" ? await passoInstagram(db, l, et)
      : l.rede === "youtube" ? await passoYoutube(db, l, et) : await passoFacebook(db, l);
    if (r === "esperando") {
      const desde = Date.parse(et.desde || new Date().toISOString());
      if (!et.desde) et.desde = new Date().toISOString();
      if (Date.now() - desde > ESPERA_MAX_MIN * 60e3) throw new MetaErro("a Meta não terminou de processar o vídeo em " + ESPERA_MAX_MIN + " minutos");
      await db.from("ig_agendamentos").update({ status: "processando", etapa: et, bloqueado_ate: null }).eq("id", l.id);
      return "esperando";
    }
    await db.from("ig_agendamentos").update({
      status: "publicado", etapa: et, publicado_id: r.id, link: r.link || null, publicado_em: new Date().toISOString(), erro: null, bloqueado_ate: null,
    }).eq("id", l.id);
    return "publicado";
  } catch (e) {
    const conhecido = e instanceof MetaErro || e instanceof YtErro;
    const msg = conhecido ? e.message : String(e);
    const temp = conhecido ? e.temporario : true;
    const n = (l.tentativas || 0) + 1;
    const desiste = !temp || n >= MAX_TENTATIVAS;
    // Erro temporário volta pra fila; o contêiner já criado é aproveitado (etapa).
    await db.from("ig_agendamentos").update({
      status: desiste ? "erro" : l.status, tentativas: n, erro: msg, etapa: et,
      bloqueado_ate: desiste ? null : new Date(Date.now() + 2 * 60e3 * n).toISOString(),
    }).eq("id", l.id);
    return desiste ? "erro" : "tentar de novo";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const db = banco();
  const agora = new Date().toISOString();
  const { data, error } = await db.from("ig_agendamentos").select("*")
    .in("status", ["pendente", "processando"]).lte("quando", agora)
    .or(`bloqueado_ate.is.null,bloqueado_ate.lt."${agora}"`)
    .order("quando").order("ordem").limit(15);
  if (error) return resp(500, { erro: error.message });

  const feito: Record<string, string> = {};
  const inicio = Date.now();
  for (const l of (data || []) as Linha[]) {
    if (Date.now() - inicio > 100e3) break; // deixa o resto para o próximo minuto
    // Pega a linha só se nenhuma outra rodada pegou (trava de 3 min).
    const { data: meu } = await db.from("ig_agendamentos")
      .update({ bloqueado_ate: new Date(Date.now() + 3 * 60e3).toISOString() })
      .eq("id", l.id).in("status", ["pendente", "processando"]).or(`bloqueado_ate.is.null,bloqueado_ate.lt."${agora}"`)
      .select("id");
    if (!meu?.length) continue;
    const r = await processar(db, l);
    if (r === "fila") await db.from("ig_agendamentos").update({ bloqueado_ate: null }).eq("id", l.id);
    feito[l.id] = r;
  }
  return resp(200, { ok: true, linhas: feito });
});
