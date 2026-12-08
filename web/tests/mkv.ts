// Builds minimal Matroska headers (EBML header + Segment with SeekHead/Tracks + a Cluster) for
// tests of the audio track reader.

const concat = (...parts: (Uint8Array | number[])[]) => {
  const arrays = parts.map((part) => (part instanceof Uint8Array ? part : Uint8Array.from(part)));
  const out = new Uint8Array(arrays.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of arrays) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

function element(id: number, ...data: (Uint8Array | number[])[]): Uint8Array {
  const body = concat(...data);
  const idBytes: number[] = [];
  for (let value = id; value > 0; value = Math.floor(value / 256)) idBytes.unshift(value & 255);
  const size = body.length;
  return concat(idBytes, [0x01, 0, 0, 0, (size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255], body);
}

const text = (value: string) => new TextEncoder().encode(value);

export interface TestTrack {
  codec: string;
  language?: string;
  name?: string;
}

/** A Matroska file start with a video track and the given audio tracks, in order. */
export function matroska(audio: TestTrack[]): Uint8Array {
  const video = element(0xae, element(0x83, [1]), element(0x86, text('V_MPEG4/ISO/AVC')));
  const entries = audio.map((track) =>
    element(
      0xae,
      element(0x83, [2]),
      element(0x86, text(track.codec)),
      ...(track.language ? [element(0x22b59c, text(track.language))] : []),
      ...(track.name ? [element(0x536e, text(track.name))] : []),
    ),
  );
  return concat(
    element(0x1a45dfa3, element(0x4282, text('matroska'))),
    element(0x18538067, element(0x1549a966, element(0x2ad7b1, [0x0f, 0x42, 0x40])), element(0x1654ae6b, video, ...entries), element(0x1f43b675, new Uint8Array(32))),
  );
}

/** fetch() double serving the given file starts by URL; anything else fails like a CORS refusal. */
export function fakeFileHost(files: Record<string, Uint8Array>) {
  return async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const file = files[url];
    if (!file) throw new TypeError('Failed to fetch');
    return new Response(file, { status: 200 });
  };
}
