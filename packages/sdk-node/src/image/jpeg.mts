import { QUARTER_PI } from '../../../math/src/constants.ts'
import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'
import { maxOf } from '../../../math/src/sequence/lists.ts'
import { compilerError } from '../messages/catalogue.mts'

/**
 * A baseline JPEG reader (ITU-T T.81, sequential DCT with Huffman coding, 8-bit samples): grey or
 * three components, any sampling factors (4:4:4, 4:2:2, 4:2:0…), interleaved or one scan per
 * component, restart markers. Written from the specification alone: the inverse DCT of its A.3.3,
 * the Huffman decoding of its Annex F, YCbCr to RGB as JFIF writes it, the chroma brought back to
 * full size by linear interpolation between its sample centres. Progressive, lossless, arithmetic
 * and 12-bit files are refused rather than misread (`isBaselineJpeg` tells them apart first).
 */

/** The natural (row-major) index of each coefficient in zig-zag order (T.81 figure A.6). */
const ZIGZAG = Uint8Array.from([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
])

/** `COSINES[x * 8 + u]`: C(u) cos((2x + 1) u π / 16) / 2, C(0) = 1/√2 and 1 otherwise — the 1-D
 *  inverse DCT's weights, whose product over rows and columns is the 2-D one's ¼ C(u) C(v). */
const COSINES = Float64Array.from({ length: 64 }, (_, i) => {
  const [x, u] = [i >> 3, i & 7]
  return ((u ? 1 : Math.SQRT1_2) * Math.cos(((2 * x + 1) * u * QUARTER_PI) / 4)) / 2
})

/** `value` rounded to a byte, held in 0 to 255. */
const byte = (value: number) => (value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value))

const refuse = (detail: string) => compilerError('JPEG_UNSUPPORTED', detail)

const latin1 = new TextDecoder('latin1')
/** Whether an application segment's `body` opens with `tag` (its identifier, JFIF's or Adobe's). */
const tagged = (body: Uint8Array, tag: string) =>
  latin1.decode(body.subarray(0, tag.length)) === tag

/** One component of the frame: its id, sampling factors, quantisation table, and the plane its
 *  blocks are written to, a whole number of MCUs wide and high. */
interface Component {
  id: number
  h: number
  v: number
  tq: number
  plane: Uint8Array
  stride: number
  dc: number
}

interface Frame {
  width: number
  height: number
  hMax: number
  vMax: number
  mcusX: number
  mcusY: number
  components: Component[]
}

/** The segment at `at` (its marker's first byte): its marker and where its body starts and ends. */
function segmentAt(data: Uint8Array, at: number) {
  const marker = data[at + 1]
  const length = (data[at + 2] << 8) | data[at + 3]
  if (at + 2 + length > data.length || length < 2) throw refuse('a JPEG segment runs past the file')
  return { marker, body: data.subarray(at + 4, at + 2 + length), next: at + 2 + length }
}

/** Whether `bytes` is a JPEG whose frame `decodeJpeg` reads: baseline (SOF0), 8-bit, one or three
 *  components. A progressive or other frame answers false, as a file that is no JPEG does. */
export function isBaselineJpeg(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false
  let at = 2
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]
    if (marker === 0xff) {
      at++
      continue
    }
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    if (marker === 0xc0) return bytes[at + 4] === 8 && (bytes[at + 9] === 1 || bytes[at + 9] === 3)
    if (isFrameMarker(marker) || marker === 0xda) return false
    at += 2 + length
  }
  return false
}

/** SOF0 to SOF15, DHT (C4), JPG (C8) and DAC (CC) left out. */
const isFrameMarker = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

/** A Huffman table (DHT) as a lookup of the next 16 bits: (code length << 8) | symbol, 0 for no
 *  code. Codes are assigned in canonical order, as T.81 annex C builds them. */
function huffmanTable(counts: Uint8Array, symbols: Uint8Array) {
  const lookup = new Uint16Array(1 << 16)
  let [code, k] = [0, 0]
  for (let length = 1; length <= 16; length++) {
    const span = 1 << (16 - length)
    for (let i = 0; i < counts[length - 1]; i++, code++) {
      if ((code + 1) * span > lookup.length || k >= symbols.length)
        throw refuse('a JPEG Huffman table holds more codes than its lengths allow')
      lookup.fill((length << 8) | symbols[k++], code * span, (code + 1) * span)
    }
    code <<= 1
  }
  return lookup
}

/** The entropy-coded data of a scan read bit by bit: a stuffed 0xFF 0x00 is 0xFF, and a marker
 *  ends the data, the bits past it read as zeros. */
class BitReader {
  #data: Uint8Array
  pos: number
  #bits = 0
  #count = 0
  constructor(data: Uint8Array, pos: number) {
    this.#data = data
    this.pos = pos
  }
  #fill() {
    const data = this.#data
    while (this.#count <= 24) {
      let byte = 0
      if (this.pos < data.length) {
        byte = data[this.pos]
        if (byte !== 0xff) this.pos++
        else if (data[this.pos + 1] === 0) this.pos += 2
        else byte = 0
      }
      this.#bits = (this.#bits << 8) | byte
      this.#count += 8
    }
  }
  /** The next `n` bits (0 to 16) as an unsigned number. */
  bits(n: number) {
    this.#fill()
    this.#count -= n
    return (this.#bits >>> this.#count) & ((1 << n) - 1)
  }
  /** The next symbol of Huffman `table`. */
  decode(table: Uint16Array) {
    this.#fill()
    const entry = table[(this.#bits >>> (this.#count - 16)) & 0xffff]
    if (!entry) throw refuse('a JPEG scan holds a code its Huffman table does not')
    this.#count -= entry >> 8
    return entry & 0xff
  }
  /** `s` bits read as the signed value they code (T.81 F.2.2.1, EXTEND). */
  receive(s: number) {
    if (!s) return 0
    const value = this.bits(s)
    return value < 1 << (s - 1) ? value - (1 << s) + 1 : value
  }
  /** Past the next restart marker, the bits held dropped. */
  restart() {
    const data = this.#data
    this.#bits = this.#count = 0
    while (
      this.pos + 1 < data.length &&
      !(data[this.pos] === 0xff && data[this.pos + 1] >= 0xd0 && data[this.pos + 1] <= 0xd7)
    )
      this.pos++
    if (this.pos + 1 >= data.length) throw refuse('a JPEG scan misses a restart marker')
    this.pos += 2
  }
}

/** The 8×8 block of `coefficients` (natural order, dequantised) brought back to samples by the
 *  inverse DCT, level-shifted by 128, rounded and clamped, written at (`x`, `y`) of `component`. */
function writeBlock(
  coefficients: Float64Array,
  rows: Float64Array,
  component: Component,
  x: number,
  y: number,
) {
  for (let v = 0; v < 8; v++) {
    // Most rows of a quantised block are zero: their transform is too.
    let zero = true
    for (let u = 0; u < 8 && zero; u++) zero = !coefficients[v * 8 + u]
    for (let px = 0; px < 8; px++) {
      let sum = 0
      if (!zero) for (let u = 0; u < 8; u++) sum += COSINES[px * 8 + u] * coefficients[v * 8 + u]
      rows[v * 8 + px] = sum
    }
  }
  const { plane, stride } = component
  for (let py = 0; py < 8; py++) {
    const line = (y + py) * stride + x
    for (let px = 0; px < 8; px++) {
      let sum = 128
      for (let v = 0; v < 8; v++) sum += COSINES[py * 8 + v] * rows[v * 8 + px]
      plane[line + px] = byte(sum)
    }
  }
}

/** The tables a scan reads, as the segments before it set them. */
interface Tables {
  quant: Float64Array[]
  dc: Uint16Array[]
  ac: Uint16Array[]
}

/** A component a scan reads, with its two Huffman tables. */
interface Scanned {
  component: Component
  dc: Uint16Array
  ac: Uint16Array
}

/** The next block of `scanned`'s component read from `reader` (its DC difference, then its run
 *  and sizes of AC coefficients) into `coefficients`, dequantised by `quant`, and written at block
 *  (`x`, `y`) of the component through `rows`. */
function readBlock(
  reader: BitReader,
  { component, dc, ac }: Scanned,
  quant: Float64Array,
  coefficients: Float64Array,
  rows: Float64Array,
  x: number,
  y: number,
) {
  coefficients.fill(0)
  component.dc += reader.receive(reader.decode(dc))
  coefficients[0] = component.dc * quant[0]
  for (let k = 1; k < 64;) {
    const rs = reader.decode(ac)
    const [run, size] = [rs >> 4, rs & 15]
    if (!size) {
      if (run !== 15) break
      k += 16
      continue
    }
    k += run
    if (k > 63) throw refuse('a JPEG block runs past its 64 coefficients')
    coefficients[ZIGZAG[k]] = reader.receive(size) * quant[k]
    k++
  }
  writeBlock(coefficients, rows, component, x * 8, y * 8)
}

/** The quantisation table of each of `scanned`'s components, refused where one is never defined. */
const quantsOf = (scanned: Scanned[], tables: Tables) =>
  scanned.map(({ component }) => {
    const quant = tables.quant[component.tq]
    if (!quant)
      throw refuse(`a JPEG component uses quantisation table ${component.tq}, never defined`)
    return quant
  })

/** Where the next marker after `end` lies: past any padding, a restart marker left over, or fill
 *  bytes. */
function nextMarker(data: Uint8Array, end: number) {
  while (
    end + 1 < data.length &&
    !(
      data[end] === 0xff &&
      data[end + 1] !== 0 &&
      data[end + 1] !== 0xff &&
      (data[end + 1] < 0xd0 || data[end + 1] > 0xd7)
    )
  )
    end++
  return end
}

/** The scan of `scanned` components whose entropy-coded data starts at `at`; where it ends. */
function decodeScan(
  data: Uint8Array,
  at: number,
  frame: Frame,
  scanned: Scanned[],
  tables: Tables,
  interval: number,
) {
  const reader = new BitReader(data, at)
  const [coefficients, rows] = [new Float64Array(64), new Float64Array(64)]
  const quants = quantsOf(scanned, tables)
  for (const { component } of scanned) component.dc = 0
  // One component: its blocks in raster order, as many as cover its own size. Several: MCUs of
  // each one's h × v blocks.
  const single = scanned.length === 1 ? scanned[0] : null
  const blocksX = single
    ? ceilDiv(ceilDiv(frame.width * single.component.h, frame.hMax), 8)
    : frame.mcusX
  const blocksY = single
    ? ceilDiv(ceilDiv(frame.height * single.component.v, frame.vMax), 8)
    : frame.mcusY
  for (let n = 0; n < blocksX * blocksY; n++) {
    if (interval && n && n % interval === 0) {
      reader.restart()
      for (const { component } of scanned) component.dc = 0
    }
    const [mx, my] = [n % blocksX, Math.floor(n / blocksX)]
    if (single) readBlock(reader, single, quants[0], coefficients, rows, mx, my)
    else
      scanned.forEach((each, i) => {
        const { h, v } = each.component
        for (let by = 0; by < v; by++)
          for (let bx = 0; bx < h; bx++)
            readBlock(reader, each, quants[i], coefficients, rows, mx * h + bx, my * v + by)
      })
  }
  return nextMarker(data, reader.pos)
}

/** The frame of a SOF0 segment's `body`, its planes allocated. */
function readFrame(body: Uint8Array): Frame {
  const [precision, height, width, count] = [
    body[0],
    (body[1] << 8) | body[2],
    (body[3] << 8) | body[4],
    body[5],
  ]
  if (
    precision !== 8 ||
    (count !== 1 && count !== 3) ||
    !width ||
    !height ||
    body.length < 6 + 3 * count
  )
    throw refuse(
      `decodeJpeg reads 8-bit baseline JPEG of 1 or 3 components and a height in its frame: precision ${precision}, ${count} components, ${width}×${height}`,
    )
  const factors = Array.from({ length: count }, (_, i) => body.subarray(6 + 3 * i, 9 + 3 * i))
  const hMax = maxOf(factors.map((f) => f[1] >> 4))
  const vMax = maxOf(factors.map((f) => f[1] & 15))
  const [mcusX, mcusY] = [ceilDiv(width, 8 * hMax), ceilDiv(height, 8 * vMax)]
  const components = factors.map(([id, hv, tq]) => {
    const [h, v] = [hv >> 4, hv & 15]
    if (h < 1 || h > 4 || v < 1 || v > 4) throw refuse(`a JPEG component samples ${h}×${v}`)
    const stride = mcusX * h * 8
    return { id, h, v, tq, plane: new Uint8Array(stride * mcusY * v * 8), stride, dc: 0 }
  })
  return { width, height, hMax, vMax, mcusX, mcusY, components }
}

/** `component`'s samples at the frame's full size: as they are when sampled at full rate, else
 *  interpolated linearly between the centres of its samples, the edges held. */
function fullSize(component: Component, frame: Frame) {
  const { width, height, hMax, vMax } = frame
  const { plane, stride, h, v } = component
  const out = new Float32Array(width * height)
  if (h === hMax && v === vMax) {
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) out[y * width + x] = plane[y * stride + x]
    return out
  }
  const [ownWidth, ownHeight] = [ceilDiv(width * h, hMax), ceilDiv(height * v, vMax)]
  /** Each output coordinate's two neighbouring samples and the weight of the second. */
  const taps = (size: number, own: number, ratio: number) =>
    Array.from({ length: size }, (_, i) => {
      const at = clamp((i + 0.5) * ratio - 0.5, 0, own - 1)
      const first = Math.floor(at)
      return [first, Math.min(first + 1, own - 1), at - first]
    })
  const across = taps(width, ownWidth, h / hMax)
  const down = taps(height, ownHeight, v / vMax)
  for (let y = 0; y < height; y++) {
    const [top, bottom, wy] = down[y]
    for (let x = 0; x < width; x++) {
      const [left, right, wx] = across[x]
      const upper = plane[top * stride + left] * (1 - wx) + plane[top * stride + right] * wx
      const lower = plane[bottom * stride + left] * (1 - wx) + plane[bottom * stride + right] * wx
      out[y * width + x] = upper * (1 - wy) + lower * wy
    }
  }
  return out
}

/** The frame's components as RGBA8 rows: grey copied to the three colours, YCbCr turned to RGB by
 *  JFIF's equations, or RGB as it is where the file says it holds RGB (`decodeJpeg`). */
function toRgba(frame: Frame, rgb: boolean) {
  const { width, height, components } = frame
  const rgba = new Uint8Array(width * height * 4)
  const [first, second, third] = components.map((component) => fullSize(component, frame))
  for (let i = 0; i < width * height; i++) {
    const y = first[i]
    if (!second || !third) rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = byte(y)
    else if (rgb)
      [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]] = [byte(y), byte(second[i]), byte(third[i])]
    else {
      const [cb, cr] = [second[i] - 128, third[i] - 128]
      rgba[i * 4] = byte(y + 1.402 * cr)
      rgba[i * 4 + 1] = byte(y - 0.344136 * cb - 0.714136 * cr)
      rgba[i * 4 + 2] = byte(y + 1.772 * cb)
    }
    rgba[i * 4 + 3] = 255
  }
  return rgba
}

/** What the segments read so far set: the tables, the frame, the restart interval, the scans
 *  read, and what says the colour space (`holdsRgb`). */
interface Reading {
  tables: Tables
  frame: Frame | null
  interval: number
  scans: number
  jfif: boolean
  adobe: number | undefined
}

/** The quantisation tables of a DQT segment's `body` kept in `tables`. */
function readQuantTables(body: Uint8Array, tables: Tables) {
  for (let i = 0; i < body.length;) {
    const [wide, id] = [body[i] >> 4, body[i] & 15]
    const quant = new Float64Array(64)
    for (let k = 0; k < 64; k++)
      quant[k] = wide ? (body[i + 1 + 2 * k] << 8) | body[i + 2 + 2 * k] : body[i + 1 + k]
    tables.quant[id] = quant
    i += 1 + 64 * (wide ? 2 : 1)
  }
}

/** The Huffman tables of a DHT segment's `body` kept in `tables`. */
function readHuffmanTables(body: Uint8Array, tables: Tables) {
  for (let i = 0; i < body.length;) {
    const [kind, id] = [body[i] >> 4, body[i] & 15]
    const counts = body.subarray(i + 1, i + 17)
    const total = counts.reduce((sum, count) => sum + count, 0)
    ;(kind ? tables.ac : tables.dc)[id] = huffmanTable(
      counts,
      body.subarray(i + 17, i + 17 + total),
    )
    i += 17 + total
  }
}

/** The components an SOS segment's `body` names in `frame`, each with its Huffman tables. */
function scannedOf(body: Uint8Array, frame: Frame, tables: Tables): Scanned[] {
  return Array.from({ length: body[0] }, (_, i) => {
    const [id, selectors] = [body[1 + 2 * i], body[2 + 2 * i]]
    const component = frame.components.find((each) => each.id === id)
    const [dc, ac] = [tables.dc[selectors >> 4], tables.ac[selectors & 15]]
    if (!component || !dc || !ac)
      throw refuse(`a JPEG scan names component ${id} or a Huffman table never defined`)
    return { component, dc, ac }
  })
}

/** The segment of marker `marker` and body `body` read into `reading`, `next` where the next one
 *  starts; a scan's data read past, from there: where the next segment starts. */
function readSegment(
  jpeg: Uint8Array,
  marker: number,
  body: Uint8Array,
  next: number,
  reading: Reading,
) {
  const { tables } = reading
  if (marker === 0xc0) reading.frame = readFrame(body)
  else if (isFrameMarker(marker))
    throw refuse(`decodeJpeg reads baseline JPEG only (SOF0): this frame is SOF${marker - 0xc0}`)
  else if (marker === 0xdb) readQuantTables(body, tables)
  else if (marker === 0xc4) readHuffmanTables(body, tables)
  else if (marker === 0xdd) reading.interval = (body[0] << 8) | body[1]
  else if (marker === 0xe0 && tagged(body, 'JFIF\0')) reading.jfif = true
  else if (marker === 0xee && tagged(body, 'Adobe')) reading.adobe = body[11]
  else if (marker === 0xda) {
    const frame = reading.frame
    if (!frame) throw refuse('a JPEG scan comes before its frame')
    const scanned = scannedOf(body, frame, tables)
    reading.scans++
    return decodeScan(jpeg, next, frame, scanned, tables, reading.interval)
  }
  return next
}

/** Whether `frame`'s three components hold RGB, read as libjpeg reads the colour space: a JFIF
 *  segment says YCbCr, else an Adobe one by its transform, else components named R, G and B say
 *  RGB, else YCbCr. */
const holdsRgb = (frame: Frame, { jfif, adobe }: Reading) =>
  frame.components.length === 3 &&
  !jfif &&
  (adobe === undefined ? frame.components.map(({ id }) => id).join() === '82,71,66' : adobe === 0)

/** A baseline JPEG decoded to RGBA8 rows, top row first, as `decodePng` gives a PNG. Any frame
 *  but 8-bit baseline of one or three components is refused (`JPEG_UNSUPPORTED`). */
export function decodeJpeg(jpeg: Uint8Array) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8)
    throw refuse('decodeJpeg reads a JPEG only: no SOI marker')
  const reading: Reading = {
    tables: { quant: [], dc: [], ac: [] },
    ...{ frame: null, interval: 0, scans: 0 },
    ...{ jfif: false, adobe: undefined },
  }
  let at = 2
  while (at + 1 < jpeg.length) {
    if (jpeg[at] !== 0xff) throw refuse('a JPEG segment does not start with a marker')
    const marker = jpeg[at + 1]
    if (marker === 0xff || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += marker === 0xff ? 1 : 2
      continue
    }
    if (marker === 0xd9) break
    const { body, next } = segmentAt(jpeg, at)
    at = readSegment(jpeg, marker, body, next, reading)
  }
  const { frame } = reading
  if (!frame || !reading.scans)
    throw refuse('decodeJpeg reads a whole JPEG only: its frame and a scan')
  return { width: frame.width, height: frame.height, rgba: toRgba(frame, holdsRgb(frame, reading)) }
}
