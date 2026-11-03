/**
 * A zip of files stored as they are (no compression: a PNG is compressed already, and the JSON
 * beside it is small), the one download of a snap or a series (`snap.ts`): local headers, the
 * files, then the central directory and its end, as APPNOTE 4.3 lays them out, CRC-32 each.
 */

/** The CRC-32 of each byte (the IEEE polynomial, reflected), made once. */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

/** @internal The CRC-32 of `bytes`. */
export function crc32(bytes: Uint8Array) {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** A file of the zip: its name (UTF-8) and its bytes. */
export interface ZipFile {
  readonly name: string
  readonly bytes: Uint8Array
}

/** A little-endian record of `fields`, each `[bytes wide, value]`. */
function record(fields: readonly (readonly [2 | 4, number])[]) {
  const out = new Uint8Array(fields.reduce((sum, [width]) => sum + width, 0))
  const view = new DataView(out.buffer)
  let at = 0
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += width
  }
  return out
}

/** The fields a local header and a central entry share from the version needed on: stored (0),
 *  no date (0), the CRC and sizes, the name's length, no extra field; bit 11 says the name is
 *  UTF-8. */
const common = (crc: number, size: number, nameLength: number) =>
  [
    [2, 20],
    [2, 0x0800],
    [2, 0],
    [2, 0],
    [2, 0x21],
    [4, crc],
    [4, size],
    [4, size],
    [2, nameLength],
    [2, 0],
  ] as const

/** The zip of `files`, in their order. */
export function zip(files: readonly ZipFile[]): Blob {
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = [],
    central: Uint8Array[] = []
  let offset = 0
  for (const { name, bytes } of files) {
    const nameBytes = encoder.encode(name),
      crc = crc32(bytes)
    const local = record([[4, 0x04034b50], ...common(crc, bytes.length, nameBytes.length)])
    central.push(
      record([
        [4, 0x02014b50],
        [2, 20],
        ...common(crc, bytes.length, nameBytes.length),
        [2, 0],
        [2, 0],
        [2, 0],
        [4, 0],
        [4, offset],
      ]),
      nameBytes,
    )
    parts.push(local, nameBytes, bytes)
    offset += local.length + nameBytes.length + bytes.length
  }
  const size = central.reduce((sum, part) => sum + part.length, 0)
  const end = record([
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, files.length],
    [2, files.length],
    [4, size],
    [4, offset],
    [2, 0],
  ])
  return new Blob([...parts, ...central, end] as BlobPart[], { type: 'application/zip' })
}
