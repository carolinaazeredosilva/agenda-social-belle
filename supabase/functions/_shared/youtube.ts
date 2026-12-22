// Acesso ao canal do YouTube da Belle: usado por yt-conectar (login) e ig-publicar (envio do Short).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const env = (k: string, padrao = "") => (Deno.env.get(k) ?? padrao).trim();
export const YT = {
  clientId: env("YT_CLIENT_ID"),
  clientSecret: env("YT_CLIENT_SECRET"),
  canalId: env("YT_CHANNEL_ID", "UCXHxzzJx0CgeU9lXaubiHxw"), // Belle Software
};
const ENVIO = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";

export class YtErro extends Error {
  constructor(msg: string, public temporario = false) {
    super(msg);
  }
}

async function erroDe(r: Response, oque: string): Promise<YtErro> {
  const j = await r.json().catch(() => ({}));
  const motivo = j?.error?.errors?.[0]?.reason || "";
  const msg = j?.error?.message || j?.error_description || "erro HTTP " + r.status;
  return new YtErro(`${oque}: ${String(msg).replace(/<[^>]+>/g, "")}${motivo ? " (" + motivo + ")" : ""}`, r.status >= 500 || r.status === 429);
}

export async function trocarToken(params: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: YT.clientId, client_secret: YT.clientSecret, ...params }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.error === "invalid_grant") throw new YtErro("a conexão com o YouTube venceu ou foi removida. Conecte o canal de novo na Agenda");
    throw new YtErro("o Google recusou o acesso: " + (j.error_description || j.error || r.status), r.status >= 500);
  }
  return j as { access_token: string; refresh_token?: string; scope?: string };
}

async function acesso(db: SupabaseClient): Promise<string> {
  if (!YT.clientId || !YT.clientSecret) throw new YtErro("faltam as chaves YT_CLIENT_ID e YT_CLIENT_SECRET no repositório");
  const { data, error } = await db.from("yt_conta").select("refresh_token").eq("id", 1).maybeSingle();
  if (error) throw new YtErro("não consegui ler a conexão do YouTube: " + error.message, true);
  if (!data) throw new YtErro("o canal do YouTube ainda não foi conectado na Agenda");
  return (await trocarToken({ grant_type: "refresh_token", refresh_token: data.refresh_token })).access_token;
}

type Peca = { titulo: string; descricao: string; arquivo: string };

/** Envia o vídeo como público. O endereço do envio fica guardado em et.yt_envio antes de mandar o arquivo:
 *  se a rodada cair no meio, a próxima pergunta ao YouTube se o vídeo já entrou, em vez de enviar outro igual. */
export async function publicarShort(db: SupabaseClient, p: Peca, et: Record<string, any>, guardar: () => Promise<void>) {
  const token = await acesso(db);
  const auth = { Authorization: "Bearer " + token };

  let inicio = 0; // quantos bytes o YouTube já tem de uma rodada anterior
  if (et.yt_envio) {
    const r = await fetch(et.yt_envio, { method: "PUT", headers: { ...auth, "Content-Range": "bytes */*" } });
    if (r.ok) return pronto(await r.json());
    await r.body?.cancel();
    if (r.status >= 500) throw new YtErro("o YouTube não respondeu", true);
    if (r.status === 308) inicio = Number((r.headers.get("range") || "").split("-")[1] ?? -1) + 1;
    else delete et.yt_envio; // envio vencido: começa outro
  }

  const arq = await fetch(p.arquivo);
  if (!arq.ok) throw new YtErro("não consegui abrir o vídeo no armazenamento", true);
  const bytes = await arq.arrayBuffer();
  const tipo = "video/*";

  if (!et.yt_envio) {
    const r = await fetch(ENVIO, {
      method: "POST",
      headers: {
        ...auth, "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": tipo, "X-Upload-Content-Length": String(bytes.byteLength),
      },
      body: JSON.stringify({
        snippet: { title: p.titulo, description: p.descricao, categoryId: "28", defaultLanguage: "pt-BR" },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      }),
    });
    if (!r.ok) throw await erroDe(r, "o YouTube recusou o vídeo");
    await r.body?.cancel();
    et.yt_envio = r.headers.get("location");
    if (!et.yt_envio) throw new YtErro("o YouTube não abriu o envio", true);
    await guardar();
  }

  const up = await fetch(et.yt_envio, {
    method: "PUT", headers: { ...auth, "Content-Type": tipo, "Content-Range": `bytes ${inicio}-${bytes.byteLength - 1}/${bytes.byteLength}` },
    body: bytes.slice(inicio),
  });
  if (!up.ok) throw await erroDe(up, "o YouTube não recebeu o vídeo");
  return pronto(await up.json());
}

function pronto(v: any) {
  return { id: v.id as string, link: "https://www.youtube.com/shorts/" + v.id };
}
