// Auditoria do agendamento: lê o que está publicado de verdade na Meta e compara com a tabela ig_agendamentos.
//
// procurar(): antes de publicar uma linha, diz se o mesmo conteúdo já está no ar.
// auditar(): a cada 10 minutos (e pelo botão "Conferir agora"), confirma se o que saiu está mesmo no ar,
//   corrige linhas que deram erro mas publicaram, e avisa das pendentes que já saíram por fora.
//
// O que a Meta não deixa ver: posts programados no Business Suite para o Instagram (só os da página do Facebook)
// e a imagem de stories em vídeo. Esses casos dependem da trava por item, no banco.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { instagramId, meta, MetaErro, pagina, type Perfil, perfilDe } from "./meta.ts";
import { assinarJpeg, mesmaImagem } from "./imagem.ts";

export type Midia = { path: string; video?: boolean; sig?: string };
export type Linha = {
  id: string; item_id: string; rede: "instagram" | "facebook" | "youtube"; tipo: "foto" | "carrossel" | "reels" | "story";
  midias: Midia[]; legenda: string | null; titulo?: string | null; quando: string; grupo: string | null; ordem: number;
  status: string; etapa: Record<string, any>; tentativas: number; criado_em: string; atualizado_em: string;
  repetir?: boolean; conferencia?: Record<string, any> | null; publicado_id?: string | null; publicado_em?: string | null; link?: string | null;
};
export type NoAr = {
  id: string; rede: "instagram" | "facebook"; tipo: "feed" | "story" | "programado";
  legenda: string | null; link: string | null; quando: string; sig?: string | null; img?: string; fotoId?: string;
};

const MIN = 60e3, HORA = 60 * MIN, DIA = 24 * HORA;
/** Até quanto tempo atrás o mesmo conteúdo conta como duplicata. Story reaproveitado dias depois é de propósito. */
const janela = (tipo: string) => tipo === "story" ? 2 * DIA : 7 * DIA;
const IMAGENS_POR_RODADA = 3; // abrir JPEG gasta processador, e a função tem limite

export const normal = (s?: string | null) => String(s || "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
const mesmaLegenda = (a?: string | null, b?: string | null) => { const x = normal(a); return x.length >= 15 && x === normal(b); };
/** Na tabela ig_meta_midias, o que é do Gestão de Estética leva "gestao:" na frente do id da Meta. */
const DO_GESTAO = "gestao:";
const chave = (perfil: Perfil, id: string) => (perfil === "gestao" ? DO_GESTAO : "") + id;
const tipoNoAr = (l: Linha) => l.tipo === "story" ? "story" as const : "feed" as const;

/* ---------------- o que está no ar ---------------- */

async function lerMeta(perfil: Perfil, rede: "instagram" | "facebook", tipo: NoAr["tipo"]): Promise<NoAr[]> {
  if (rede === "instagram") {
    const ig = await instagramId(perfil);
    const r = await meta("GET", `${ig}/${tipo === "story" ? "stories" : "media"}`, {
      fields: "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp", limit: 40,
    });
    return (r.data || []).map((m: any): NoAr => ({
      id: m.id, rede, tipo, legenda: m.caption || null, link: m.permalink || null, quando: new Date(m.timestamp).toISOString(),
      img: m.media_type === "VIDEO" ? undefined : m.media_url,
    }));
  }
  const pg = await pagina(perfil);
  if (tipo === "story") {
    const r = await meta("GET", `${pg.id}/stories`, { limit: 40 }, pg.token);
    return (r.data || []).map((m: any): NoAr => ({
      id: String(m.post_id), rede, tipo, legenda: null, link: m.url || null, quando: new Date(Number(m.creation_time) * 1000).toISOString(),
      fotoId: m.media_type === "photo" ? m.media_id : undefined,
    }));
  }
  const prog = tipo === "programado";
  const r = await meta("GET", `${pg.id}/${prog ? "scheduled_posts" : "published_posts"}`, {
    fields: "id,message,created_time,permalink_url,full_picture" + (prog ? ",scheduled_publish_time" : ""), limit: 40,
  }, pg.token);
  return (r.data || []).map((m: any): NoAr => ({
    id: m.id, rede, tipo, legenda: m.message || null, link: m.permalink_url || null,
    quando: prog && m.scheduled_publish_time ? new Date(Number(m.scheduled_publish_time) * 1000).toISOString() : new Date(m.created_time).toISOString(),
    img: m.full_picture,
  }));
}

/** Uma por rodada: guarda as listas lidas e quantas imagens já abriu. */
export class Conferente {
  private listas = new Map<string, Promise<NoAr[]>>();
  private abertas = 0;
  constructor(private db: SupabaseClient, private linkArte: (path: string) => Promise<string>) {}

  lista(perfil: Perfil, rede: "instagram" | "facebook", tipo: NoAr["tipo"]): Promise<NoAr[]> {
    const k = perfil + "/" + rede + "/" + tipo;
    if (!this.listas.has(k)) this.listas.set(k, this.ler(perfil, rede, tipo));
    return this.listas.get(k)!;
  }

  private async ler(perfil: Perfil, rede: "instagram" | "facebook", tipo: NoAr["tipo"]) {
    const L = await lerMeta(perfil, rede, tipo);
    if (!L.length) return L;
    const { data } = await this.db.from("ig_meta_midias").select("id,sig").in("id", L.map((m) => chave(perfil, m.id))).not("sig", "is", null);
    const sig = new Map((data || []).map((x: any) => [x.id, x.sig]));
    for (const m of L) m.sig = sig.get(chave(perfil, m.id)) || null;
    // Sem a coluna sig no upsert, a que já estava guardada continua.
    await this.db.from("ig_meta_midias").upsert(L.map((m) => ({
      id: chave(perfil, m.id), rede: m.rede, tipo: m.tipo, legenda: m.legenda, link: m.link, quando: m.quando, visto_em: new Date().toISOString(),
    })));
    return L;
  }

  /** Abre as imagens que ainda não têm assinatura, até o limite da rodada. Devolve quantas ficaram para depois. */
  async assinar(perfil: Perfil, L: NoAr[]): Promise<number> {
    let faltam = 0;
    for (const m of L) {
      if (m.sig || (!m.img && !m.fotoId)) continue;
      if (this.abertas >= IMAGENS_POR_RODADA) { faltam++; continue; }
      this.abertas++;
      try {
        let url = m.img;
        if (!url) {
          const pg = await pagina(perfil);
          const ims = ((await meta("GET", m.fotoId!, { fields: "images" }, pg.token)).images || []).sort((a: any, b: any) => a.width - b.width);
          url = (ims.find((i: any) => i.width >= 480) || ims[ims.length - 1])?.source;
        }
        m.sig = url ? await assinarJpeg(url) : "x";
      } catch {
        m.sig = "x"; // não abriu: marca para não tentar em toda rodada
      }
      await this.db.from("ig_meta_midias").update({ sig: m.sig }).eq("id", chave(perfil, m.id));
    }
    return faltam;
  }

  /** Assinatura da arte da linha. O app já manda pronta; a das linhas antigas é calculada aqui e guardada.
   *  null: não dá para comparar (vídeo ou arquivo que não abre). "depois": acabou o limite desta rodada. */
  private async sigDa(l: Linha): Promise<string | null> {
    const m = l.midias[0];
    if (!m || m.video) return null;
    if (!m.sig) {
      if (this.abertas >= IMAGENS_POR_RODADA) return "depois";
      this.abertas++;
      try { m.sig = await assinarJpeg(await this.linkArte(m.path)); } catch { m.sig = "x"; }
      await this.db.from("ig_agendamentos").update({ midias: l.midias }).eq("id", l.id);
    }
    return m.sig === "x" ? null : m.sig;
  }

  /** O conteúdo da linha já está no ar desde a hora dada?
   *  achou: a publicação encontrada. parcial: ficou imagem sem comparar (continua na próxima rodada).
   *  duvida: há publicação do período que não deu para comparar com esta linha. */
  async procurar(l: Linha, desde: number): Promise<{ achou?: NoAr; parcial: boolean; duvida: boolean }> {
    if (l.rede === "youtube") return { parcial: false, duvida: false };
    const L = (await this.lista(perfilDe(l.item_id), l.rede, tipoNoAr(l))).filter((m) => Date.parse(m.quando) >= desde);
    const porTexto = L.find((m) => mesmaLegenda(m.legenda, l.legenda));
    if (porTexto) return { achou: porTexto, parcial: false, duvida: false };
    if (!L.length) return { parcial: false, duvida: false };
    const sig = await this.sigDa(l);
    if (sig === "depois") return { parcial: true, duvida: true };
    // Post do feed com legenda se compara pelo texto; a imagem só ajuda se já tiver sido lida.
    const soImagem = l.tipo === "story" || normal(l.legenda).length < 15;
    const faltam = sig && soImagem ? await this.assinar(perfilDe(l.item_id), L) : 0;
    const achou = sig ? L.find((m) => mesmaImagem(m.sig, sig)) : undefined;
    return { achou, parcial: !achou && faltam > 0, duvida: !achou && soImagem && L.some((m) => !sig || !m.sig || m.sig === "x") };
  }

  /** Acabou de publicar: entra na lista desta rodada, que foi lida antes. */
  async anotar(l: Linha, id: string, link: string) {
    if (l.rede === "youtube") return;
    const L = await this.listas.get(perfilDe(l.item_id) + "/" + l.rede + "/" + tipoNoAr(l))?.catch(() => null);
    L?.push({ id: id || l.id, rede: l.rede, tipo: tipoNoAr(l), legenda: l.legenda, link: link || null, quando: new Date().toISOString(), sig: l.midias[0]?.sig });
  }

  /** Outra linha da Agenda que já publicou o mesmo arquivo nesta rede. */
  async outraLinha(l: Linha): Promise<{ link: string | null; quando: string } | null> {
    const { data } = await this.db.from("ig_agendamentos").select("id,item_id,midias,link,publicado_em")
      .eq("rede", l.rede).eq("status", "publicado").neq("id", l.id)
      .gte("publicado_em", new Date(Date.now() - (l.rede === "youtube" ? 60 * DIA : janela(l.tipo))).toISOString()).limit(300);
    const o = (data || []).find((x: any) => perfilDe(x.item_id) === perfilDe(l.item_id) && x.midias?.[0]?.path && x.midias[0].path === l.midias[0]?.path);
    return o ? { link: o.link, quando: o.publicado_em } : null;
  }

  static desde(l: Linha) { return Date.now() - janela(l.tipo); }
}

/* ---------------- conferência periódica ---------------- */

/** Pergunta pela publicação direto pelo id. null: não deu para saber. */
async function existe(l: Linha): Promise<boolean | null> {
  try {
    if (l.rede === "youtube") {
      const r = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + l.publicado_id), { signal: AbortSignal.timeout(15e3) });
      await r.body?.cancel();
      return r.ok ? true : r.status === 404 || r.status === 400 ? false : null;
    }
    await meta("GET", l.publicado_id!, { fields: "id" }, l.rede === "facebook" ? (await pagina(perfilDe(l.item_id))).token : undefined);
    return true;
  } catch (e) {
    // 100 é o "objeto não existe" da Meta. Outro erro não prova nada.
    // No Facebook, story e Reels devolvem ids que nem sempre abrem por aqui, mesmo no ar.
    if (l.rede === "facebook" && (l.tipo === "story" || l.tipo === "reels")) return null;
    return e instanceof MetaErro && /código 100\b/.test(e.message) ? false : null;
  }
}

export async function auditar(db: SupabaseClient, c: Conferente): Promise<{ erros: string[] } | null> {
  const inicio = new Date();
  // Uma conferência por minuto no máximo, mesmo com vários pedidos ao mesmo tempo.
  const { data: vez } = await db.from("ig_auditoria").update({ conferido_em: inicio.toISOString() })
    .eq("id", 1).lt("conferido_em", new Date(inicio.getTime() - MIN).toISOString()).select("id");
  if (!vez?.length) return null;

  const erros: string[] = [], lido = new Set<string>();
  const NOME = { feed: "posts", story: "stories", programado: "programados" };
  // O Gestão só é lido quando tem algo dele agendado ou publicado pela Agenda há pouco.
  const { data: g } = await db.from("ig_agendamentos").select("id").or("item_id.like.gf_*,item_id.like.gs_*").neq("status", "cancelado")
    .gte("quando", new Date(Date.now() - 4 * DIA).toISOString()).limit(1);
  const perfis: Perfil[] = g?.length ? ["belle", "gestao"] : ["belle"];
  for (const perfil of perfis) for (const [rede, tipo] of [["instagram", "story"], ["facebook", "story"], ["instagram", "feed"], ["facebook", "feed"], ["facebook", "programado"]] as const) {
    try {
      const L = await c.lista(perfil, rede, tipo);
      lido.add(perfil + "/" + rede + "/" + tipo);
      if (tipo !== "programado") await c.assinar(perfil, L.filter((m) => Date.parse(m.quando) > Date.now() - 7 * DIA));
    } catch (e) {
      erros.push(`${perfil === "gestao" ? DO_GESTAO : ""}${rede === "instagram" ? "Instagram" : "Facebook"}, ${NOME[tipo]}: ${e instanceof MetaErro ? e.message : "não consegui ler"}`);
    }
  }
  for (const perfil of perfis) {
    if (!lido.has(perfil + "/facebook/programado")) continue;
    const velhos = db.from("ig_meta_midias").delete().eq("tipo", "programado").lt("visto_em", inicio.toISOString());
    await (perfil === "gestao" ? velhos.like("id", DO_GESTAO + "%") : velhos.not("id", "like", DO_GESTAO + "%"));
  }
  await db.from("ig_meta_midias").delete().lt("quando", new Date(Date.now() - 90 * DIA).toISOString());

  const agora = new Date().toISOString();
  const { data } = await db.from("ig_agendamentos").select("*")
    .in("status", ["publicado", "erro", "pendente"])
    .gte("quando", new Date(Date.now() - 4 * DIA).toISOString()).lte("quando", new Date(Date.now() + 45 * DIA).toISOString()).limit(500);

  for (const l of (data || []) as Linha[]) {
    const perfil = perfilDe(l.item_id);
    if (l.rede !== "youtube" && !lido.has(perfil + "/" + l.rede + "/" + tipoNoAr(l))) continue;
    const grava = (m: Record<string, unknown>) => db.from("ig_agendamentos").update(m).eq("id", l.id).eq("status", l.status);
    try {
      if (l.status === "publicado") {
        if (l.conferencia?.ok) continue;
        const saiu = Date.parse(l.publicado_em || l.quando);
        if (Date.now() - saiu < 2 * MIN) continue; // a Meta demora um pouco para listar
        let ok: boolean | null = null, link = l.link;
        if (l.rede !== "youtube") {
          const L = await c.lista(perfil, l.rede, tipoNoAr(l)), id = l.publicado_id || "";
          const m = L.find((m) => id && (m.id === id || m.id.endsWith("_" + id) || id.endsWith("_" + m.id))) || (await c.procurar(l, saiu - 10 * MIN)).achou;
          if (m) { ok = true; link = m.link || link; }
        }
        if (ok === null && l.publicado_id) ok = await existe(l);
        // Story some sozinho em 24 h: depois disso não dá para dizer que não saiu.
        if (ok === false && l.tipo === "story" && Date.now() - saiu > 23 * HORA) continue;
        if (ok !== null) await grava({ conferencia: { ok, em: agora }, link });
      } else if (l.status === "erro") {
        if (l.rede === "youtube" || !l.etapa?.tentou_em) continue;
        const { achou } = await c.procurar(l, Date.parse(l.etapa.tentou_em) - MIN);
        if (achou) await grava({ status: "publicado", erro: null, publicado_id: achou.id, link: achou.link, publicado_em: achou.quando, conferencia: { ok: true, em: agora } });
      } else if (l.rede !== "youtube" && Date.parse(l.quando) > Date.now()) {
        let alerta: Record<string, unknown> | null = null;
        if (!l.repetir) {
          // Só vale o que ainda vai contar como duplicata na hora de publicar.
          const desde = Date.parse(l.quando) - janela(l.tipo);
          const achou = desde < Date.now() ? (await c.procurar(l, desde)).achou : undefined;
          const prog = lido.has(perfil + "/facebook/programado") && l.tipo !== "story"
            ? (await c.lista(perfil, "facebook", "programado")).find((m) => mesmaLegenda(m.legenda, l.legenda)) : undefined;
          if (achou) alerta = { tipo: "no_ar", quando: achou.quando, link: achou.link };
          else if (prog) alerta = { tipo: "programado", quando: prog.quando, link: null };
        }
        if (JSON.stringify(alerta) !== JSON.stringify(l.conferencia?.alerta ?? null)) await grava({ conferencia: alerta ? { alerta, em: agora } : null });
      }
    } catch (e) {
      erros.push(`${perfil === "gestao" ? DO_GESTAO : ""}${l.item_id}: ${e instanceof MetaErro ? e.message : "não consegui conferir"}`);
    }
  }
  // Capa do Reels no Facebook pede permissões próprias: avisa antes da hora de publicar, não depois.
  if ((data || []).some((l: any) => l.rede === "facebook" && l.tipo === "reels" && l.status === "pendente" && l.midias?.[1])) {
    try {
      const tem = new Set(((await meta("GET", "me/permissions")).data || []).filter((p: any) => p.status === "granted").map((p: any) => p.permission));
      const falta = ["pages_manage_engagement", "pages_read_user_content"].filter((p) => !tem.has(p));
      if (falta.length) erros.push(`Falta permissão na chave da Meta para pôr a capa do Reels no Facebook: ${falta.join(" e ")}`);
    } catch { /* não deu para saber: a tentativa real avisa */ }
  }
  await db.from("ig_auditoria").update({ erros: erros.slice(0, 10) }).eq("id", 1);
  return { erros };
}
