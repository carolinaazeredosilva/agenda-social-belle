// Conversa com a API da Meta: usado por ig-publicar (publicar) e _shared/auditoria.ts (conferir).
const env = (k: string, padrao = "") => (Deno.env.get(k) ?? padrao).trim();
const API = "https://graph.facebook.com/" + env("IG_API_VERSION", "v23.0");
const TOKEN = env("IG_PUBLICAR_TOKEN") || env("IG_RESPOSTAS_TOKEN");
const IG_USER_ID = env("IG_USER_ID");

export class MetaErro extends Error {
  constructor(msg: string, public temporario = false) {
    super(msg);
  }
}

export async function meta(metodo: "GET" | "POST", caminho: string, params: Record<string, unknown> = {}, token = TOKEN) {
  if (!token) throw new MetaErro("falta a chave IG_PUBLICAR_TOKEN no repositório");
  const url = new URL(caminho.startsWith("http") ? caminho : API + "/" + caminho.replace(/^\//, ""));
  let init: RequestInit = { method: metodo };
  if (metodo === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    url.searchParams.set("access_token", token);
  } else {
    init = { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(params) };
  }
  return await pedir(url, init);
}

/** Envia um arquivo (multipart). Usado na capa do Reels no Facebook, que não aceita endereço de imagem. */
export async function metaArquivo(caminho: string, campos: Record<string, string>, nome: string, arquivo: Blob, token: string) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  f.set(nome, arquivo, "capa.jpg");
  return await pedir(new URL(API + "/" + caminho), { method: "POST", headers: { Authorization: "Bearer " + token }, body: f });
}

async function pedir(url: URL, init: RequestInit) {
  let r: Response;
  try {
    r = await fetch(url, { ...init, signal: AbortSignal.timeout(60e3) });
  } catch {
    // Não repassa o erro original: ele traz o endereço com a chave.
    throw new MetaErro("a Meta não respondeu", true);
  }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) {
    const e = j?.error || {};
    // 1, 2, 4, 17, 32, 341 e 5xx costumam passar sozinhos; o resto é problema da peça ou da chave.
    const temp = r.status >= 500 || !j || [1, 2, 4, 17, 32, 341, 9007].includes(Number(e.code)) || !!e.is_transient;
    throw new MetaErro(`${e.error_user_msg || e.message || "erro HTTP " + r.status} (código ${e.code ?? r.status}${e.error_subcode ? "/" + e.error_subcode : ""})`, temp);
  }
  return j;
}

/** De quem é a linha. O app põe "g" na frente do id dos itens do Gestão de Estética (gf_..., gs_...); o resto é do Belle. */
export type Perfil = "belle" | "gestao";
export const perfilDe = (itemId: string): Perfil => /^g[fs]_/.test(itemId || "") ? "gestao" : "belle";
const GESTAO_USER = "gestaodeestetica";

export type Pagina = { id: string; token: string; igId: string };
const paginaCache: Partial<Record<Perfil, Pagina>> = {};
export async function pagina(perfil: Perfil): Promise<Pagina> {
  const pronta = paginaCache[perfil];
  if (pronta) return pronta;
  const r = await meta("GET", "me/accounts", { fields: "id,name,access_token,instagram_business_account{id,username}", limit: 100 });
  const ps = (r.data || []).filter((p: any) => p.instagram_business_account);
  if (!ps.length) throw new MetaErro("a chave não enxerga nenhuma página do Facebook com o Instagram da Belle ligado");
  const user = (p: any) => String(p.instagram_business_account.username || "").toLowerCase();
  // Cada perfil só usa a própria conta. O do Gestão nunca cai em outra: sem ela, a linha dá erro e nada é publicado.
  const p = perfil === "gestao"
    ? ps.find((p: any) => user(p) === GESTAO_USER)
    : ps.find((p: any) => p.instagram_business_account.id === IG_USER_ID)
      || ps.find((p: any) => /belle/.test(user(p)))
      || ps.find((p: any) => user(p) !== GESTAO_USER);
  if (!p) throw new MetaErro(perfil === "gestao" ? `a chave não alcança o Instagram @${GESTAO_USER}` : "a chave não alcança o Instagram do Belle");
  return paginaCache[perfil] = { id: p.id, token: p.access_token, igId: p.instagram_business_account.id };
}

export const instagramId = async (perfil: Perfil) => (perfil === "belle" && IG_USER_ID) || (await pagina(perfil)).igId;
