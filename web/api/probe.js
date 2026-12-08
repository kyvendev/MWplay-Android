// Same-origin relay for reading the audio track list of a video file (its first bytes) when the
// file host does not allow the site to read it directly (CORS). Only POST from the site itself,
// only public http(s) addresses, at most 2 MB per request: the bytes are the file header the
// player inspects, never a way to watch or download the video. The URL travels in the POST body,
// so it does not end up in request logs.
const MAX_LENGTH = 2 * 1024 * 1024;
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1\]?|\[?f[cd][0-9a-f]{2}:.*|\[?fe80:.*)$/i;

function bad(message, status = 400) {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return bad('Origem não permitida.', 403);
  let body;
  try {
    body = await request.json();
  } catch {
    return bad('Corpo inválido.');
  }
  const start = Number(body?.start);
  const length = Number(body?.length);
  let target;
  try {
    target = new URL(String(body?.url ?? ''));
  } catch {
    return bad('Endereço inválido.');
  }
  if (!/^https?:$/.test(target.protocol) || PRIVATE_HOST.test(target.hostname)) return bad('Endereço não permitido.');
  if (!Number.isInteger(start) || start < 0 || !Number.isInteger(length) || length <= 0 || length > MAX_LENGTH) return bad('Intervalo inválido.');

  try {
    const upstream = await fetch(target, {
      headers: { Range: `bytes=${start}-${start + length - 1}`, 'User-Agent': 'MW Play (web)' },
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
    });
    if (PRIVATE_HOST.test(new URL(upstream.url).hostname)) return bad('Endereço não permitido.');
    if (upstream.status !== 206 && !(upstream.status === 200 && start === 0)) {
      upstream.body?.cancel();
      return bad('O servidor do arquivo não respondeu ao intervalo.', 502);
    }
    // Never more than the asked bytes, even when the host ignored the range.
    const reader = upstream.body.getReader();
    const chunks = [];
    let total = 0;
    while (total < length) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    reader.cancel().catch(() => {});
    const bytes = new Uint8Array(Math.min(total, length));
    let offset = 0;
    for (const chunk of chunks) {
      const part = chunk.subarray(0, bytes.length - offset);
      bytes.set(part, offset);
      offset += part.length;
      if (offset >= bytes.length) break;
    }
    return new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } });
  } catch {
    return bad('Servidor do arquivo indisponível.', 502);
  }
}
