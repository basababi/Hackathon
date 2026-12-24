// A small ZIP writer and reader, for handing over photos together with a table. Photos are already
// compressed, so files are stored as they are. The reader opens only archives made here.
const encoder = new TextEncoder();
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
export function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = table[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function record(size, fields) {
  const view = new DataView(new ArrayBuffer(size));
  let at = 0;
  for (const [bytes, value] of fields) {
    if (bytes === 4) view.setUint32(at, value, true); else view.setUint16(at, value, true);
    at += bytes;
  }
  return new Uint8Array(view.buffer);
}

/** `files` is [[name, text or bytes], ...]. Resolves in one step to the parts of a Blob. */
export function zip(files, now = new Date()) {
  const time = [now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1,
    Math.max(0, now.getFullYear() - 1980) << 9 | now.getMonth() + 1 << 5 | now.getDate()];
  const parts = [], directory = [];
  let offset = 0;
  for (const [name, content] of files) {
    const title = encoder.encode(name);
    const bytes = typeof content === 'string' ? encoder.encode(content) : new Uint8Array(content);
    // Version 2.0, names in UTF-8, stored without compression.
    const common = [[2, 20], [2, 0x800], [2, 0], [2, time[0]], [2, time[1]], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, title.length], [2, 0]];
    parts.push(record(30, [[4, 0x04034b50], ...common]), title, bytes);
    directory.push(record(46, [[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), title);
    offset += 30 + title.length + bytes.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  return new Blob([...parts, ...directory, record(22, [[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]])], { type: 'application/zip' });
}

/** Resolves to a Map from name to bytes. Throws if the archive is damaged or was made by another program. */
export function unzip(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map(), decoder = new TextDecoder('utf-8', { fatal: true });
  const end = bytes.length - 22;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error('Not an archive of this app');
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50 || view.getUint16(at + 10, true) !== 0) throw new Error('Unknown archive');
    const size = view.getUint32(at + 20, true), length = view.getUint16(at + 28, true), start = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + length));
    const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
    const content = bytes.slice(from, from + size);
    if (content.length !== size || crc32(content) !== view.getUint32(at + 16, true)) throw new Error('Damaged file: ' + name);
    files.set(name, content);
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}
