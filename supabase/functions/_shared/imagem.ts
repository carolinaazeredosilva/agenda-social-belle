// Reconhece a mesma imagem depois que a Meta recomprime ou redimensiona: miniatura 24x24 em tons de cinza.
// A mesma conta existe no publicar.js (função assinar). Mudou aqui, mude lá.
import jpeg from "npm:jpeg-js@0.4.4";

const N = 24;

export function assinarPixels(px: Uint8Array | Uint8ClampedArray, w: number, h: number): string {
  const soma = new Float64Array(N * N), conta = new Uint32Array(N * N);
  for (let y = 0; y < h; y++) {
    const cy = Math.floor(y * N / h) * N;
    for (let x = 0; x < w; x++) {
      const c = cy + Math.floor(x * N / w), i = (y * w + x) * 4;
      soma[c] += px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
      conta[c]++;
    }
  }
  let s = "";
  for (let c = 0; c < N * N; c++) s += String.fromCharCode(conta[c] ? Math.round(soma[c] / conta[c]) : 0);
  return Math.round(w / h * 100) + ":" + btoa(s);
}

export async function assinarJpeg(url: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20e3) });
  if (!r.ok) throw new Error("imagem HTTP " + r.status);
  const im = jpeg.decode(new Uint8Array(await r.arrayBuffer()), { useTArray: true, maxMemoryUsageInMB: 160 });
  return assinarPixels(im.data, im.width, im.height);
}

/** Mesma arte? Recompressão mexe 1 ou 2 tons por quadrinho; trocar uma linha de texto mexe dezenas em algum deles. */
export function mesmaImagem(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const [pa, da] = a.split(":"), [pb, db] = b.split(":");
  if (Math.abs(Number(pa) - Number(pb)) > 3) return false;
  const x = atob(da), y = atob(db);
  if (x.length !== N * N || y.length !== N * N) return false;
  let soma = 0;
  for (let i = 0; i < x.length; i++) {
    const d = Math.abs(x.charCodeAt(i) - y.charCodeAt(i));
    if (d > 10) return false;
    soma += d;
  }
  return soma / x.length < 3;
}
