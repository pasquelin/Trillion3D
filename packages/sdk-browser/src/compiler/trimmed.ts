/** The files a compilation hands back to the page (`compilerHostWorker.ts`), cut to their size. */

/** The buffer's first `length` bytes in a buffer of their own: `ArrayBuffer.prototype.transfer`
 *  (ES2024, which the repository's library does not type yet), the buffer detached, copied at most
 *  once; a copy where the browser lacks it (Safari before 17.4). */
const transfer = (buffer: ArrayBuffer, length: number) => {
  const own = buffer as ArrayBuffer & { transfer?(length: number): ArrayBuffer }
  return own.transfer ? own.transfer(length) : buffer.slice(0, length)
}

/** `files` each in a buffer of its own length where it alone holds one: neither a file's room past
 *  its end nor the bytes before it are moved to the page. A buffer several files share is moved as
 *  it is. Every buffer is the host's own (`inputTree`). */
export function trimmed(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const holders = new Map<ArrayBufferLike, number>()
  for (const bytes of files.values())
    holders.set(bytes.buffer, (holders.get(bytes.buffer) ?? 0) + 1)
  const kept = (bytes: Uint8Array) => {
    if (holders.get(bytes.buffer) !== 1 || bytes.buffer.byteLength === bytes.length) return bytes
    if (bytes.byteOffset !== 0) return bytes.slice()
    return new Uint8Array(transfer(bytes.buffer as ArrayBuffer, bytes.length))
  }
  return new Map([...files].map(([path, bytes]) => [path, kept(bytes)]))
}
