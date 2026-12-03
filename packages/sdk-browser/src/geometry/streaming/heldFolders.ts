/**
 * THE FOLDERS SERVED FROM MEMORY: a compiled folder a page holds as bytes — `prepareInBrowser`'s
 * `files` — read as a server would serve it, under an address of its own (`held://<n>/`), by the
 * engine's one HTTP loader (`../cluster/checked.ts`) before any `fetch`: a file by its path from
 * the folder's root, a `Range` by those bytes alone, a file the folder lacks — or a folder let go —
 * by a 404, which the loader refuses as it refuses a server's (`RESOURCE_HTTP_ERROR`). The
 * folder's bytes are the page's own, never copied: held here until `release`, then this registry
 * keeps nothing of them. An address is never given twice. It shares the `held:` scheme with the
 * pages made at run time (`served.ts`), whose addresses (`held:<n>`) hold no path: a folder's
 * (`held://`) is never one of them. It imports nothing, so a worker loads the loader alone.
 */

/** The start of every folder's address. */
const FOLDER = 'held://'
/** The folders held, by their address. */
const folders = new Map<string, ReadonlyMap<string, Uint8Array>>()
let serial = 0

/** The content type a file is answered with, by its extension: what a server sends, and what the
 *  manifest's read asks of a JSON file. */
const TYPES: Readonly<Record<string, string>> = {
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ktx2: 'image/ktx2',
}

/** `bytes` of the file `path` answered whole, or the range `range` asks (`bytes=a-b`, `bytes=a-`):
 *  a 206 of those bytes alone, a 416 for a range past the file's end. */
function answer(path: string, bytes: Uint8Array, range: string | null) {
  const type = TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()]
  const headers: Record<string, string> = { 'content-type': type ?? 'application/octet-stream' }
  const size = bytes.byteLength
  const asked = range && /^bytes=(\d+)-(\d*)$/.exec(range.trim())
  if (!asked) {
    headers['content-length'] = String(size)
    return new Response(bytes as Uint8Array<ArrayBuffer>, { status: 200, headers })
  }
  const start = Number(asked[1]),
    end = Math.min(asked[2] ? Number(asked[2]) : size - 1, size - 1)
  if (start >= size || end < start)
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  headers['content-range'] = `bytes ${start}-${end}/${size}`
  headers['content-length'] = String(end - start + 1)
  const part = bytes.subarray(start, end + 1) as Uint8Array<ArrayBuffer>
  return new Response(part, { status: 206, headers })
}

/** `path` as an address writes it, decoded — a name the address had to escape, a space as `%20` —;
 *  none where it cannot be decoded (a `%` no escape follows), which names no file. */
function decoded(path: string) {
  try {
    return decodeURIComponent(path)
  } catch {
    return undefined
  }
}

/** The compiled folders a page holds in memory, read as a server's (`heldFolders.ts`). */
export const heldFolders = {
  /** Holds `files`, each by its path from the folder's root, at an address of its own, handed
   *  back with its closing slash. */
  hold(files: ReadonlyMap<string, Uint8Array>) {
    const base = `${FOLDER}${++serial}/`
    folders.set(base, files)
    return base
  },
  /** The folder at `base` let go: none of its files is answered again, and nothing of it is kept
   *  here. */
  release(base: string) {
    folders.delete(base)
  },
  /** How many folders are held: what a test of their release counts. */
  get size() {
    return folders.size
  },
  /** Whether `url` is under a folder's address, held or let go. */
  holds: (url: string) => url.startsWith(FOLDER),
  /** The answer to a read of `url` with `headers` (its `Range`), where it is under a folder's
   *  address — the file, its range, or a 404 for a file the folder lacks or a folder let go —; null
   *  for any other address, which goes to the network. A file is found by its path as the address
   *  writes it, else as it decodes it. */
  answer(url: string, headers?: HeadersInit): Response | null {
    if (!url.startsWith(FOLDER)) return null
    const cut = url.indexOf('/', FOLDER.length) + 1
    const files = cut > 0 ? folders.get(url.slice(0, cut)) : undefined
    const raw = url.slice(cut).split(/[?#]/)[0]!
    let path: string | undefined = raw
    let bytes = files?.get(raw)
    if (files && !bytes && (path = decoded(raw)) !== undefined) bytes = files.get(path)
    if (!bytes) return new Response(null, { status: 404 })
    return answer(path!, bytes, new Headers(headers).get('range'))
  },
}
