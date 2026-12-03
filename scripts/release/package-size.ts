/**
 * The size a packed archive unpacks to, the one npm reports as `unpackedSize` and a CDN weighs:
 * jsDelivr refuses a package over 150 MB, so the release refuses an archive over
 * `PACKAGE_SIZE_LIMIT`, well under it, and names its largest folders.
 */
import { gunzipSync } from 'node:zlib'
import { alignUp } from '../../packages/math/src/scalar/integers.ts'

/** The most a released archive may unpack to, in bytes: 20 MB under jsDelivr's 150 MB. */
export const PACKAGE_SIZE_LIMIT = 130_000_000

const BLOCK = 512

/** A field of a tar header: its text up to the first NUL. */
const field = (block: Buffer, at: number, length: number) =>
  block.toString('utf8', at, at + length).replace(/\0.*$/s, '')

/** A header's size field: octal digits, or base 256 when its first byte has the high bit. */
function entrySize(block: Buffer) {
  if (block[124]! & 0x80) return Number(block.readBigUInt64BE(128))
  return parseInt(field(block, 124, 12).trim() || '0', 8)
}

/**
 * What the gzipped tar `archive` unpacks to: its regular files' bytes, in all and by folder (the
 * first two levels under the archive's root, a file at that depth its own entry), largest first.
 * A pax header names the next entry's path; it is no file.
 */
export function packageSize(archive: Buffer) {
  const tar = gunzipSync(archive)
  const folders = new Map<string, number>()
  let total = 0
  let paxPath: string | null = null
  for (let at = 0; at + BLOCK <= tar.length;) {
    const block = tar.subarray(at, at + BLOCK)
    const name = field(block, 0, 100)
    if (!name) break
    const size = entrySize(block)
    const type = String.fromCharCode(block[156]!)
    const data = tar.subarray(at + BLOCK, at + BLOCK + size)
    at += BLOCK + alignUp(size, BLOCK)
    if (type === 'x') {
      paxPath = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString('utf8'))?.[1] ?? null
      continue
    }
    const prefix = field(block, 345, 155)
    const path = paxPath ?? (prefix ? `${prefix}/${name}` : name)
    paxPath = null
    if (type !== '0' && type !== '\0') continue
    total += size
    const folder = path.split('/').slice(1, 3).join('/')
    folders.set(folder, (folders.get(folder) ?? 0) + size)
  }
  return { total, folders: [...folders].sort((a, b) => b[1] - a[1]) }
}

/** Why the archive of `name` may not be released — it unpacks to more than `limit` bytes, named
 *  with its five largest folders —, or `null`. */
export function tooLarge(name: string, archive: Buffer, limit = PACKAGE_SIZE_LIMIT) {
  const { total, folders } = packageSize(archive)
  if (total <= limit) return null
  const largest = folders
    .slice(0, 5)
    .map(([folder, bytes]) => `${folder} ${bytes} bytes`)
    .join(', ')
  return `${name} unpacks to ${total} bytes, over the limit of ${limit} bytes; largest: ${largest}`
}
