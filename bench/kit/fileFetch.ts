// `fetch` for the engine's own files in Node: its WebAssembly and workers sit beside its modules as
// `file:` addresses, which Node's `fetch` refuses, and a page asks relative ones, which it cannot
// read. Every other address goes to the real `fetch`. Each file read — this thread's or a
// worker's — is counted while it is in flight, on one counter the bench's threads share
// (`readCounter`): a frame then begins once the files the frames before it asked have landed
// (`answers.ts`), whatever this machine's disk takes, so the same frame sees the same files on
// every play.
import { open, readFile } from 'node:fs/promises'

/** Slots of the read counter: the reads in flight, and the reads ever begun. */
const IN_FLIGHT = 0,
  BEGUN = 1

/** The read counter this thread counts on: its own, or the one the thread that started it handed
 *  it (`countReadsOn`). */
let reads = new Int32Array(new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT))
/** The files this thread is reading now, by address, with how many reads of each: what a refusal
 *  names. */
const reading = new Map<string, number>()

/** The buffer of this thread's read counter, handed to a worker thread it starts
 *  (`countReadsOn`). */
export const readCounter = () => reads.buffer as SharedArrayBuffer

/** Counts this thread's reads on `buffer`, the counter of the thread that started it
 *  (`readCounter`). */
export function countReadsOn(buffer: SharedArrayBuffer) {
  reads = new Int32Array(buffer)
}

/** The reads in flight on every thread that shares this thread's counter. */
export const readsInFlight = () => Atomics.load(reads, IN_FLIGHT)
/** The reads ever begun on them. */
export const readsBegun = () => Atomics.load(reads, BEGUN)
/** The files this thread is reading now. */
export const filesReading = () => [...reading.keys()]

/** `read()` of the file at `href`, counted in flight from its start to its end, landed or
 *  failed. */
export async function countedRead<T>(href: string, read: () => Promise<T>) {
  Atomics.add(reads, BEGUN, 1)
  Atomics.add(reads, IN_FLIGHT, 1)
  reading.set(href, (reading.get(href) ?? 0) + 1)
  try {
    return await read()
  } finally {
    const left = reading.get(href)! - 1
    if (left > 0) reading.set(href, left)
    else reading.delete(href)
    Atomics.sub(reads, IN_FLIGHT, 1)
  }
}

const TYPES: Record<string, string> = {
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
}

const typeOf = (href: string) =>
  TYPES[href.slice(href.lastIndexOf('.')).replace(/[?#].*$/, '')] ?? 'application/octet-stream'

/** The bytes `bytes=first-last` of the file at `href`, as a server answers a range: 206 with the part and its `content-range`; the whole file when the range names none. */
export async function fileResponse(href: string, range: string | null) {
  const found = range && /^bytes=(\d+)-(\d*)$/.exec(range)
  if (!found) {
    const body = await readFile(new URL(href))
    return new Response(body, { status: 200, headers: { 'content-type': typeOf(href) } })
  }
  const handle = await open(new URL(href))
  try {
    const { size } = await handle.stat()
    const first = Number(found[1]),
      last = Math.min(found[2] === '' ? size - 1 : Number(found[2]), size - 1)
    if (first >= size) return new Response(null, { status: 416 })
    const part = Buffer.alloc(last - first + 1)
    await handle.read(part, 0, part.length, first)
    return new Response(part, {
      status: 206,
      headers: {
        'content-type': typeOf(href),
        'content-range': `bytes ${first}-${last}/${size}`,
      },
    })
  } finally {
    await handle.close()
  }
}

/** Installs the `file:`-aware `fetch` once on this thread's global. */
export function installFileFetch() {
  const real = globalThis.fetch
  if ((real as { fileAware?: boolean }).fileAware) return
  const fileFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const asked = typeof input === 'string' ? input : 'url' in input ? input.url : input.href
    // A relative address is the page's, as a browser reads it.
    const href = new URL(asked, globalThis.location?.href).href
    if (!href.startsWith('file:')) return real(typeof input === 'string' ? href : input, init)
    try {
      const range = new Headers(init?.headers).get('range')
      return await countedRead(href, () => fileResponse(href, range))
    } catch {
      return new Response(null, { status: 404, statusText: `not found: ${href}` })
    }
  }
  globalThis.fetch = Object.assign(fileFetch, { fileAware: true }) as typeof fetch
}
