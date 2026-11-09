/**
 * A zip of files stored as they are (no compression: a PNG or a video is compressed already, and
 * the JSON beside it is small), the one download of a capture (`capture.ts`): local headers, the
 * files, then the central directory and its end, as APPNOTE 4.3 lays them out, CRC-32 each, with
 * the 64-bit extension (4.5) where a size or an offset passes 32 bits. Each file is a blob: its
 * CRC is read through its stream, chunk by chunk, and the zip refers to the blob itself — no file
 * is copied into the page's memory whole.
 */

/** The CRC-32 tables (the IEEE polynomial, reflected), made once: table k (`T[k * 256 + byte]`)
 *  the register after `byte` then k zero bytes, so eight bytes are folded a step (slicing by 8). */
const T = (() => {
  const t = new Uint32Array(256 * 8)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  for (let n = 0; n < 256; n++)
    for (let k = 1; k < 8; k++)
      t[k * 256 + n] = (t[(k - 1) * 256 + n] >>> 8) ^ t[t[(k - 1) * 256 + n] & 0xff]
  return t
})()

/** The CRC-32 register after `bytes`, from `c` (`0xffffffff` at the start): eight bytes a step,
 *  then the last one by one. */
function crcOn(c: number, bytes: Uint8Array) {
  const whole = bytes.length & ~7
  let i = 0
  for (; i < whole; i += 8) {
    const low = c ^ (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24))
    c =
      T[7 * 256 + (low & 0xff)] ^
      T[6 * 256 + ((low >>> 8) & 0xff)] ^
      T[5 * 256 + ((low >>> 16) & 0xff)] ^
      T[4 * 256 + (low >>> 24)] ^
      T[3 * 256 + bytes[i + 4]] ^
      T[2 * 256 + bytes[i + 5]] ^
      T[256 + bytes[i + 6]] ^
      T[bytes[i + 7]]
  }
  for (; i < bytes.length; i++) c = T[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return c
}

/** The CRC-32 of `bytes`: a zip entry's, a PNG chunk's (`../../../session/saved/gltf/png.ts`). */
export const crc32 = (bytes: Uint8Array) => (crcOn(0xffffffff, bytes) ^ 0xffffffff) >>> 0

/** The CRC-32 of `blob`, read through its stream. */
async function crcOfBlob(blob: Blob) {
  let c = 0xffffffff
  const reader = blob.stream().getReader()
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
    c = crcOn(c, chunk.value)
  return (c ^ 0xffffffff) >>> 0
}

/** A file of the zip: its name (UTF-8) and the blob that holds its bytes. */
export interface ZipFile {
  readonly name: string
  readonly bytes: Blob
}

/** From this size or offset on, a file is written with the 64-bit extension (ZIP64): 32 bits hold
 *  no more, and `0xffffffff` itself says to look in the extension. */
const ZIP64_AT = 0xffffffff

/** A little-endian record of `fields`, each `[bytes wide, value]`. */
function record(fields: readonly (readonly [2 | 4 | 8, number])[]) {
  const out = new Uint8Array(fields.reduce((sum, [width]) => sum + width, 0))
  const view = new DataView(out.buffer)
  let at = 0
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true)
    else if (width === 4) view.setUint32(at, value, true)
    else view.setBigUint64(at, BigInt(value), true)
    at += width
  }
  return out
}

/** The fields a local header and a central entry share from the version needed on: ZIP 2.0, or
 *  4.5 with the extension (`wide`); stored (0), no date (0), the CRC and sizes (`0xffffffff` with
 *  the extension, which holds them), the name's length, the extra field's; bit 11 says the name is
 *  UTF-8. */
const common = (crc: number, size: number, nameLength: number, extra: number, wide: boolean) =>
  [
    [2, wide ? 45 : 20],
    [2, 0x0800],
    [2, 0],
    [2, 0],
    [2, 0x21],
    [4, crc],
    [4, wide ? 0xffffffff : size],
    [4, wide ? 0xffffffff : size],
    [2, nameLength],
    [2, extra],
  ] as const

/** The extension's extra field (tag 1): the size twice, then the local header's `offset` in a
 *  central entry. */
const zip64Extra = (size: number, offset?: number) =>
  offset === undefined
    ? record([
        [2, 1],
        [2, 16],
        [8, size],
        [8, size],
      ])
    : record([
        [2, 1],
        [2, 24],
        [8, size],
        [8, size],
        [8, offset],
      ])

/** The local header and the central entry of a file `name` of `size` bytes and `crc` at `offset`,
 *  the extension written when the size or the offset reaches `at`. */
function entries(
  nameBytes: Uint8Array<ArrayBuffer>,
  size: number,
  crc: number,
  offset: number,
  at: number,
) {
  const wide = size >= at || offset >= at
  const localExtra = wide ? zip64Extra(size) : new Uint8Array(),
    centralExtra = wide ? zip64Extra(size, offset) : new Uint8Array()
  const local = record([
    [4, 0x04034b50],
    ...common(crc, size, nameBytes.length, localExtra.length, wide),
  ])
  const central = record([
    [4, 0x02014b50],
    [2, wide ? 45 : 20],
    ...common(crc, size, nameBytes.length, centralExtra.length, wide),
    [2, 0],
    [2, 0],
    [2, 0],
    [4, 0],
    [4, wide ? 0xffffffff : offset],
  ])
  return {
    local: [local, nameBytes, localExtra],
    central: [central, nameBytes, centralExtra],
    wide,
  }
}

/** The end of a zip of `count` files whose directory of `size` bytes starts at `offset`: with the
 *  extension (`wide`), its own end record and their locator first, the classic end pointing at
 *  them. */
function ending(count: number, size: number, offset: number, wide: boolean) {
  const end = record([
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, count],
    [2, count],
    [4, wide ? 0xffffffff : size],
    [4, wide ? 0xffffffff : offset],
    [2, 0],
  ])
  if (!wide) return [end]
  const end64 = record([
    [4, 0x06064b50],
    [8, 44],
    [2, 45],
    [2, 45],
    [4, 0],
    [4, 0],
    [8, count],
    [8, count],
    [8, size],
    [8, offset],
  ])
  const locator = record([
    [4, 0x07064b50],
    [4, 0],
    [8, offset + size],
    [4, 1],
  ])
  return [end64, locator, end]
}

/** The zip of `files`, in their order, their CRCs read together; past 4 GiB, with the 64-bit
 *  extension (ZIP64) where a size or an offset needs it (`at`, lowered by a test alone). */
export async function zip(files: readonly ZipFile[], at = ZIP64_AT): Promise<Blob> {
  const encoder = new TextEncoder()
  const crcs = await Promise.all(files.map(({ bytes }) => crcOfBlob(bytes)))
  const parts: BlobPart[] = [],
    central: Uint8Array<ArrayBuffer>[] = []
  let offset = 0,
    wide = false
  files.forEach(({ name, bytes }, k) => {
    const made = entries(encoder.encode(name), bytes.size, crcs[k], offset, at)
    parts.push(...made.local, bytes)
    central.push(...made.central)
    offset += made.local.reduce((sum, part) => sum + part.length, 0) + bytes.size
    wide ||= made.wide
  })
  const size = central.reduce((sum, part) => sum + part.length, 0)
  wide ||= offset >= at
  return new Blob([...parts, ...central, ...ending(files.length, size, offset, wide)], {
    type: 'application/zip',
  })
}
