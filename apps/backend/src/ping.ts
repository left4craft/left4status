import { createConnection } from 'node:net';

// Java Edition server-list handshake, next state 1. No player login is performed.
function varint(n: number): Buffer {
  const bytes: number[] = [];
  do {
    const b = n & 127;
    n >>>= 7;
    bytes.push(n ? b | 128 : b);
  } while (n);
  return Buffer.from(bytes);
}
function read(data: Buffer, offset: number) {
  let n = 0;
  for (let i = 0; i < 5; i++) {
    if (offset === data.length) return;
    const b = data[offset++];
    n |= (b & 127) << (7 * i);
    if (!(b & 128)) return { n, offset };
  }
  throw new Error('Invalid length');
}
export function statusReply(data: Buffer) {
  const frame = read(data, 0);
  if (!frame || data.length < frame.offset + frame.n) return undefined;
  if (frame.n < 3 || data[frame.offset] !== 0) return false;
  const size = read(data, frame.offset + 1);
  if (!size || size.n <= 0 || size.offset + size.n !== frame.offset + frame.n) return false;
  const json = JSON.parse(data.toString('utf8', size.offset, size.offset + size.n));
  return typeof json?.version?.name === 'string' && json.description != null;
}
export function ping(host: string, port: number) {
  return new Promise<boolean>((resolve) => {
    const socket = createConnection({ host, port });
    const done = (ok = false) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(ok);
    };
    const timer = setTimeout(() => done(), 5000);
    socket.once('error', () => done()).once('close', () => done());
    socket.once('connect', () => {
      const name = Buffer.from(host);
      const packet = Buffer.concat([
        Buffer.from([0]),
        varint(-1),
        varint(name.length),
        name,
        Buffer.from([port >> 8, port & 255, 1]),
      ]);
      socket.write(Buffer.concat([varint(packet.length), packet, Buffer.from([1, 0])]));
    });
    let data: Buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      data = Buffer.concat([data, chunk]);
      if (data.length > 131072) return done();
      try {
        const result = statusReply(data);
        if (result !== undefined) done(result);
      } catch {
        done();
      }
    });
  });
}
export async function website(url: string) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}
