// Publica no Instagram, no Facebook e no YouTube Shorts o que a Kaká agendou pelo botão "Agendar na Meta" da Agenda Social.
//
// Roda a cada minuto (pg_cron, ver supabase/migrations/*_ig_agendamentos.sql) e também quando o app chama
// logo depois de agendar. Não recebe nada para publicar: só olha a tabela ig_agendamentos e publica as linhas
// cuja hora já chegou. Por isso pode ficar sem login (verify_jwt = false): chamar a mais não publica nada a mais.
//
// Instagram: cria o contêiner da mídia, espera a Meta processar (vídeo pode levar minutos, então a espera
// continua nas próximas rodadas) e publica. Facebook: publica direto na página.
// Antes de publicar, confere se o mesmo conteúdo já está no ar (ver liberar) e, a cada 10 minutos, se o que
// saiu está mesmo lá (ver _shared/auditoria.ts).
// Capa do Reels: no Instagram vai junto (cover_url); no Facebook entra logo depois de publicar (ver porCapas).
// Perfil: a linha do Gestão de Estética sai só no @gestaodeestetica, e a do Belle só no @bellesoftware (ver perfilDe em _shared/meta.ts).
// YouTube: envia o vídeo do Reels como Short público (ver _shared/youtube.ts).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { instagramId, meta, metaArquivo, MetaErro, type Pagina, pagina, type Perfil, perfilDe } from "../_shared/meta.ts";
import { auditar, Conferente, type Linha, type Midia } from "../_shared/auditoria.ts";
import { publicarShort, YtErro } from "../_shared/youtube.ts";

const env = (k: string, padrao = "") => (Deno.env.get(k) ?? padrao).trim();
const MAX_TENTATIVAS = 3;
const ESPERA_MAX_MIN = 45; // vídeo que não termina de processar em 45 min vira erro
const CAPA_MAX_MIN = 60; // quanto esperar o Facebook processar o Reels para pôr a capa
const CAPA_TENTATIVAS = 5;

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

async function linkAssinado(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from("artes").createSignedUrl(path, 3 * 3600);
  if (error || !data?.signedUrl) throw new MetaErro("não achei a arte " + path + " no armazenamento");
  return data.signedUrl;
}

/* ---------------- trava contra duplicata ---------------- */

/** O conteúdo já está no ar: não publica. meu = foi esta mesma linha que publicou, numa tentativa que pareceu falhar. */
class JaNoAr extends Error {
  constructor(public meu: boolean, public id: string | null, public link: string | null, public quando: string) {
    super("já está no ar");
  }
}
class Parar extends Error {
  constructor(public motivo: "cancelado" | "esperando") {
    super(motivo);
  }
}
type Liberar = () => Promise<void>;

/** Última checagem, chamada logo antes do pedido que publica de verdade.
 *  Primeira tentativa: se não der para ler a Meta, publica assim mesmo (a trava do banco já impede linha repetida).
 *  Nova tentativa depois de uma falha: só publica se der para provar que a anterior não saiu. */
async function liberar(db: SupabaseClient, c: Conferente, l: Linha, et: Record<string, any>) {
  const segunda = !!et.tentou_em;
  if (l.rede !== "youtube" && (segunda || !l.repetir)) {
    try {
      const r = await c.procurar(l, segunda ? Date.parse(et.tentou_em) - 60e3 : Conferente.desde(l));
      if (r.achou) throw new JaNoAr(segunda, r.achou.id, r.achou.link, r.achou.quando);
      if (r.parcial && (et.conferindo || 0) < 6) {
        et.conferindo = (et.conferindo || 0) + 1;
        throw new Parar("esperando");
      }
      // No Instagram o contêiner só publica uma vez, então repetir o pedido é seguro.
      if (segunda && l.rede === "facebook" && (r.duvida || (l.tipo !== "story" && !(l.legenda || "").trim()))) {
        throw new MetaErro("a tentativa anterior pode ter saído. Confira no Facebook antes de publicar de novo");
      }
    } catch (e) {
      if (e instanceof JaNoAr || e instanceof Parar) throw e;
      if (segunda && l.rede === "facebook") throw e;
      console.warn("publicando sem conferir a Meta:", l.id, e instanceof MetaErro ? e.message : "erro");
    }
  }
  if (!segunda && !l.repetir) {
    const o = await c.outraLinha(l);
    if (o) throw new JaNoAr(false, null, o.link, o.quando);
  }
  // Deixa registrado que vai publicar ANTES de publicar: se a rodada cair no meio, a próxima sabe que precisa conferir.
  et.tentou_em ||= new Date().toISOString();
  const { data, error } = await db.from("ig_agendamentos").update({ etapa: et }).eq("id", l.id).neq("status", "cancelado").select("id");
  if (error) throw new MetaErro("não consegui registrar a publicação: " + error.message, true);
  if (!data?.length) throw new Parar("cancelado");
}

/* ---------------- Instagram ---------------- */

async function igStatus(id: string): Promise<string> {
  const r = await meta("GET", id, { fields: "status_code,status" });
  if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new MetaErro("a Meta recusou a mídia: " + (r.status || r.status_code));
  return r.status_code || "IN_PROGRESS";
}

/** Um passo do Instagram. Devolve "pronto" quando publicou, "esperando" quando o vídeo ainda processa. */
async function passoInstagram(db: SupabaseClient, l: Linha, et: Record<string, any>, liberar: Liberar) {
  const ig = await instagramId(perfilDe(l.item_id));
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
  let st: string;
  try {
    st = await igStatus(et.conteiner);
  } catch (e) {
    // Contêiner recusado ou vencido não volta: a próxima tentativa cria outro.
    if (e instanceof MetaErro && !e.temporario) { delete et.conteiner; delete et.filhos; }
    throw e;
  }
  if (st === "PUBLISHED") {
    // Já saiu numa rodada que caiu antes de anotar. liberar() acha o link; se a lista ainda não mostrar, vale assim mesmo.
    et.tentou_em ||= l.criado_em;
    await liberar();
    return { id: "", link: "" };
  }
  if (st !== "FINISHED") return "esperando";
  await liberar();
  const pub = await meta("POST", `${ig}/media_publish`, { creation_id: et.conteiner });
  let link = "";
  try { link = (await meta("GET", pub.id, { fields: "permalink" })).permalink || ""; } catch { /* sem link, tudo bem */ }
  return { id: pub.id as string, link };
}

/* ---------------- Facebook ---------------- */

async function fbVideo(pg: Pagina, rota: "video_reels" | "video_stories", arquivo: string, fim: Record<string, unknown>, liberar: Liberar, antes?: (video: string) => void) {
  const ini = await meta("POST", `${pg.id}/${rota}`, { upload_phase: "start" }, pg.token);
  const up = await fetch(ini.upload_url || `https://rupload.facebook.com/video-upload/v23.0/${ini.video_id}`, {
    method: "POST", headers: { Authorization: "OAuth " + pg.token, file_url: arquivo }, signal: AbortSignal.timeout(120e3),
  });
  const uj = await up.json().catch(() => ({}));
  if (!up.ok || uj.success === false) throw new MetaErro("o Facebook não recebeu o vídeo (" + (uj.debug_info?.message || up.status) + ")", up.status >= 500);
  antes?.(String(ini.video_id));
  await liberar();
  const r = await meta("POST", `${pg.id}/${rota}`, { upload_phase: "finish", video_id: ini.video_id, ...fim }, pg.token);
  return { id: (r.post_id || ini.video_id) as string, video: String(ini.video_id) };
}

async function passoFacebook(db: SupabaseClient, l: Linha, et: Record<string, any>, liberar: Liberar) {
  const pg = await pagina(perfilDe(l.item_id));
  const leg = l.legenda || "";
  const url = (m: Midia) => linkAssinado(db, m.path);
  let id = "";
  if (l.tipo === "reels") {
    // A publicação do Facebook não aceita capa: ela entra depois, quando o vídeo terminar de processar (ver porCapas).
    const capa = (video: string) => { if (l.midias[1]) et.capa_fb = { video, estado: "pendente", tentativas: 0 }; };
    // Anota antes de publicar, para a capa não se perder se a rodada cair. Numa nova tentativa, mantém o vídeo da anterior até sair.
    const v = await fbVideo(pg, "video_reels", await url(l.midias[0]), { video_state: "PUBLISHED", description: leg }, liberar,
      (video) => { if (!et.tentou_em) capa(video); });
    id = v.id;
    capa(v.video);
  } else if (l.tipo === "story") {
    const m = l.midias[0];
    if (m.video) id = (await fbVideo(pg, "video_stories", await url(m), {}, liberar)).id;
    else {
      const foto = await meta("POST", `${pg.id}/photos`, { url: await url(m), published: false }, pg.token);
      await liberar();
      id = (await meta("POST", `${pg.id}/photo_stories`, { photo_id: foto.id }, pg.token)).post_id || foto.id;
    }
  } else if (l.tipo === "carrossel") {
    if (l.midias.some((m) => m.video)) throw new MetaErro("carrossel com vídeo não sai no Facebook pela API: publique esse à mão");
    const fotos: string[] = [];
    for (const m of l.midias) fotos.push((await meta("POST", `${pg.id}/photos`, { url: await url(m), published: false }, pg.token)).id);
    await liberar();
    id = (await meta("POST", `${pg.id}/feed`, { message: leg, attached_media: fotos.map((f) => ({ media_fbid: f })) }, pg.token)).id;
  } else {
    const arte = await url(l.midias[0]);
    await liberar();
    const r = await meta("POST", `${pg.id}/photos`, { url: arte, message: leg }, pg.token);
    id = r.post_id || r.id;
  }
  return { id, link: id ? "https://www.facebook.com/" + id : "" };
}

/** Capa do Reels no Facebook: a imagem da pasta vira a miniatura preferida do vídeo já publicado.
 *  Se não der, o Reels continua no ar e a Agenda avisa para trocar a capa à mão. */
async function porCapas(db: SupabaseClient): Promise<Record<string, string>> {
  const feito: Record<string, string> = {}, agora = new Date().toISOString();
  const { data } = await db.from("ig_agendamentos").select("*")
    .eq("rede", "facebook").eq("tipo", "reels").eq("status", "publicado").eq("etapa->capa_fb->>estado", "pendente")
    .or(`bloqueado_ate.is.null,bloqueado_ate.lt."${agora}"`).order("publicado_em").limit(3);
  for (const l of (data || []) as Linha[]) {
    const { data: meu } = await db.from("ig_agendamentos").update({ bloqueado_ate: new Date(Date.now() + 5 * 60e3).toISOString() })
      .eq("id", l.id).or(`bloqueado_ate.is.null,bloqueado_ate.lt."${agora}"`).select("id");
    if (!meu?.length) continue;
    const c = { ...l.etapa.capa_fb };
    const velha = Date.now() - Date.parse(l.publicado_em || l.quando) > CAPA_MAX_MIN * 60e3;
    try {
      const pg = await pagina(perfilDe(l.item_id));
      const st = (await meta("GET", c.video, { fields: "status" }, pg.token)).status?.video_status;
      if (st === "ready") {
        const r = await fetch(await linkAssinado(db, l.midias[1].path), { signal: AbortSignal.timeout(30e3) }).catch(() => null);
        if (!r?.ok) throw new MetaErro("não consegui abrir a imagem da capa", true);
        await metaArquivo(`${c.video}/thumbnails`, { is_preferred: "true" }, "source", new Blob([await r.arrayBuffer()], { type: "image/jpeg" }), pg.token);
        c.estado = "ok";
      } else if (st === "error") {
        throw new MetaErro("o Facebook não processou o vídeo");
      } else if (velha) {
        throw new MetaErro("o Facebook demorou demais para processar o vídeo");
      }
    } catch (e) {
      const conhecido = e instanceof MetaErro;
      c.tentativas = (c.tentativas || 0) + 1;
      c.erro = conhecido ? e.message : "erro inesperado";
      if (velha || c.tentativas >= CAPA_TENTATIVAS || (conhecido && !e.temporario)) c.estado = "falhou";
    }
    await db.from("ig_agendamentos").update({ etapa: { ...l.etapa, capa_fb: c }, bloqueado_ate: null }).eq("id", l.id);
    feito[l.id] = "capa " + c.estado;
  }
  return feito;
}

/* ---------------- YouTube ---------------- */

async function passoYoutube(db: SupabaseClient, l: Linha, et: Record<string, any>, liberar: Liberar) {
  if (l.tipo !== "reels") throw new YtErro("só Reels vai para o YouTube Shorts");
  if (perfilDe(l.item_id) !== "belle") throw new YtErro("o canal do YouTube ligado aqui é o do Belle");
  await liberar();
  return await publicarShort(db, {
    titulo: (l.titulo || "").trim() || "Belle Software", descricao: l.legenda || "", arquivo: await linkAssinado(db, l.midias[0].path),
  }, et, async () => {
    const { error } = await db.from("ig_agendamentos").update({ etapa: et }).eq("id", l.id);
    if (error) throw new YtErro("não consegui guardar o andamento do envio: " + error.message, true);
  });
}

/* ---------------- rodada ---------------- */

async function processar(db: SupabaseClient, c: Conferente, l: Linha) {
  // Story de sequência só sai depois do anterior da mesma rede.
  if (l.grupo && l.ordem > 0) {
    const { data: antes } = await db.from("ig_agendamentos").select("id")
      .eq("grupo", l.grupo).eq("rede", l.rede).lt("ordem", l.ordem).in("status", ["pendente", "processando"]).limit(1);
    if (antes?.length) return "fila";
  }
  const et = { ...(l.etapa || {}) };
  let disparou = false; // o pedido que publica já foi feito nesta rodada?
  const lib = async () => { await liberar(db, c, l, et); disparou = true; };
  try {
    const r = l.rede === "instagram" ? await passoInstagram(db, l, et, lib)
      : l.rede === "youtube" ? await passoYoutube(db, l, et, lib) : await passoFacebook(db, l, et, lib);
    if (r === "esperando") {
      const desde = Date.parse(et.desde || new Date().toISOString());
      if (!et.desde) et.desde = new Date().toISOString();
      if (Date.now() - desde > ESPERA_MAX_MIN * 60e3) throw new MetaErro("a Meta não terminou de processar o vídeo em " + ESPERA_MAX_MIN + " minutos");
      await db.from("ig_agendamentos").update({ status: "processando", etapa: et, bloqueado_ate: null }).eq("id", l.id).neq("status", "cancelado");
      return "esperando";
    }
    await db.from("ig_agendamentos").update({
      status: "publicado", etapa: et, publicado_id: r.id, link: r.link || null, publicado_em: new Date().toISOString(), erro: null, bloqueado_ate: null,
    }).eq("id", l.id);
    await c.anotar(l, r.id, r.link);
    return "publicado";
  } catch (e) {
    if (e instanceof JaNoAr) {
      await db.from("ig_agendamentos").update({
        status: e.meu ? "publicado" : "pulado", etapa: et, publicado_id: e.id, link: e.link, publicado_em: e.quando, bloqueado_ate: null,
        erro: null, conferencia: { ok: true, em: new Date().toISOString() },
      }).eq("id", l.id);
      return e.meu ? "publicado" : "pulado";
    }
    if (e instanceof Parar) {
      if (e.motivo === "esperando") await db.from("ig_agendamentos").update({ etapa: et, bloqueado_ate: null }).eq("id", l.id);
      return e.motivo;
    }
    const conhecido = e instanceof MetaErro || e instanceof YtErro;
    const msg = conhecido ? e.message : String(e);
    const temp = conhecido ? e.temporario : true;
    // Recusa clara da Meta: não publicou, a próxima tentativa começa do zero. Falha sem resposta continua em dúvida.
    if (disparou && conhecido && !temp) delete et.tentou_em;
    const n = (l.tentativas || 0) + 1;
    const desiste = !temp || n >= MAX_TENTATIVAS;
    // Erro temporário volta pra fila; o contêiner já criado é aproveitado (etapa).
    await db.from("ig_agendamentos").update({
      status: desiste ? "erro" : l.status, tentativas: n, erro: msg, etapa: et,
      bloqueado_ate: desiste ? null : new Date(Date.now() + 2 * 60e3 * n).toISOString(),
    }).eq("id", l.id).neq("status", "cancelado");
    return desiste ? "erro" : "tentar de novo";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const db = banco();
  const pedido = await req.json().catch(() => ({}));
  const c = new Conferente(db, (path) => linkAssinado(db, path));
  if (pedido?.acao === "conferir") {
    const r = await auditar(db, c);
    return resp(200, { ok: true, recente: !r, erros: r?.erros || [] });
  }
  // O app pergunta quais contas a chave alcança antes de liberar o botão do Gestão. Só leitura.
  if (pedido?.acao === "perfis") {
    const alcanca = (p: Perfil) => pagina(p).then(() => true, () => false);
    return resp(200, { ok: true, perfis: { belle: await alcanca("belle"), gestao: await alcanca("gestao") } });
  }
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
    // Pega a linha só se nenhuma outra rodada pegou (trava de 7 min, mais que a vida máxima de uma rodada).
    const { data: meu } = await db.from("ig_agendamentos")
      .update({ bloqueado_ate: new Date(Date.now() + 7 * 60e3).toISOString() })
      .eq("id", l.id).in("status", ["pendente", "processando"]).or(`bloqueado_ate.is.null,bloqueado_ate.lt."${agora}"`)
      .select("id");
    if (!meu?.length) continue;
    const r = await processar(db, c, l);
    if (r === "fila") await db.from("ig_agendamentos").update({ bloqueado_ate: null }).eq("id", l.id);
    feito[l.id] = r;
  }
  if (Date.now() - inicio < 60e3) Object.assign(feito, await porCapas(db));
  // Confere a Meta a cada 10 minutos, numa rodada sem nada para publicar para não gastar o tempo dela.
  let conferiu = false;
  if (!Object.keys(feito).length) {
    const { data: a } = await db.from("ig_auditoria").select("conferido_em").eq("id", 1).maybeSingle();
    if (a && Date.now() - Date.parse(a.conferido_em) > 9.5 * 60e3) conferiu = !!(await auditar(db, c));
  }
  return resp(200, { ok: true, linhas: feito, conferiu });
});
