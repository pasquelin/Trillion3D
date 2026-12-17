import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { appendAll, maxOf } from '../../../math/src/sequence/lists.ts'
import { decodeJpeg, isBaselineJpeg } from './jpeg.mts'

// The files are written here by a small baseline encoder of the test's own: the forward DCT of
// T.81 A.3.3, one quantiser for every coefficient, and Huffman tables that give every symbol a
// code of one length (4 bits for DC sizes, 8 for AC run/sizes). Its zig-zag order is walked here
// rather than read from the decoder, so that a wrong order on one side cannot hide on the other.

/** The natural index of each zig-zag position, walked along the anti-diagonals. */
const ZIGZAG = (() => {
  const order: number[] = []
  for (let sum = 0; sum < 15; sum++) {
    const cells: number[] = []
    for (let row = 0; row < 8; row++)
      if (sum - row >= 0 && sum - row < 8) cells.push(row * 8 + sum - row)
    // Even diagonals go up and right (row falling), odd ones down and left.
    appendAll(order, sum % 2 ? cells : cells.reverse())
  }
  return order
})()

/** A plane of samples, `width` × `height`, its sampling factors in the frame. */
interface Plane {
  width: number
  height: number
  h: number
  v: number
  samples: (x: number, y: number) => number
}

/** Bits written MSB first, a 0xFF byte stuffed with 0x00, the last byte padded with ones. */
class BitWriter {
  bytes: number[] = []
  #bits = 0
  #count = 0
  write(value: number, length: number) {
    for (let i = length - 1; i >= 0; i--) {
      this.#bits = (this.#bits << 1) | ((value >> i) & 1)
      if (++this.#count === 8) this.#flush()
    }
  }
  #flush() {
    this.bytes.push(this.#bits)
    if (this.#bits === 0xff) this.bytes.push(0)
    this.#bits = this.#count = 0
  }
  pad() {
    while (this.#count) this.write(1, 1)
  }
}

/** The AC symbols the encoder codes, each its index on 8 bits: every run of 0–15 zeros before a
 *  size of 1–10, then sixteen zeros and the end of block, last so that its code starts with a 1. */
const AC_SYMBOLS: number[] = []
for (let run = 0; run < 16; run++)
  for (let size = 1; size <= 10; size++) AC_SYMBOLS.push((run << 4) | size)
AC_SYMBOLS.push(0xf0, 0x00)

const sizeOf = (value: number) => (value ? Math.floor(Math.log2(Math.abs(value))) + 1 : 0)
const bitsOf = (value: number, size: number) => (value < 0 ? value + (1 << size) - 1 : value)

/** The quantised coefficients of the 8×8 block at (`bx`, `by`) of `plane`, in zig-zag order, its
 *  edges repeating the last sample. */
function forwardBlock(plane: Plane, bx: number, by: number, q: number) {
  const out: number[] = []
  for (const natural of ZIGZAG) {
    const [v, u] = [natural >> 3, natural & 7]
    let sum = 0
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const sample = plane.samples(
          Math.min(bx * 8 + x, plane.width - 1),
          Math.min(by * 8 + y, plane.height - 1),
        )
        sum +=
          (sample - 128) *
          Math.cos(((2 * x + 1) * u * Math.PI) / 16) *
          Math.cos(((2 * y + 1) * v * Math.PI) / 16)
      }
    sum *= ((u ? 1 : Math.SQRT1_2) * (v ? 1 : Math.SQRT1_2)) / 4
    out.push(Math.round(sum / q))
  }
  return out
}

interface Options {
  q?: number
  restart?: number
  /** One scan per component instead of one interleaved scan. */
  separate?: boolean
  /** Raw coefficients for every block, in zig-zag order, instead of the planes'. */
  coefficients?: number[]
  /** The components' identifiers, 1, 2, 3 when left out. */
  ids?: number[]
  /** Segments written before the frame: an APP0 or an APP14 and its body. */
  segments?: [number, number[]][]
}

/** A baseline JPEG of `width` × `height` from `planes` (one or three). */
function encode(width: number, height: number, planes: Plane[], options: Options = {}) {
  const { q = 1, restart = 0, separate = false } = options
  const hMax = maxOf(planes.map((p) => p.h))
  const vMax = maxOf(planes.map((p) => p.v))
  const [mcusX, mcusY] = [ceilDiv(width, 8 * hMax), ceilDiv(height, 8 * vMax)]
  const out: number[] = [0xff, 0xd8]
  const segment = (marker: number, body: number[]) =>
    appendAll(out, [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body])
  for (const [marker, body] of options.segments ?? []) segment(marker, body)
  segment(0xdb, [0, ...new Array(64).fill(q)])
  segment(0xc0, [
    8,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    planes.length,
    ...planes.flatMap((p, i) => [options.ids?.[i] ?? i + 1, (p.h << 4) | p.v, 0]),
  ])
  const counts = (length: number, total: number) =>
    Array.from({ length: 16 }, (_, i) => (i === length - 1 ? total : 0))
  segment(0xc4, [0x00, ...counts(4, 12), ...Array.from({ length: 12 }, (_, i) => i)])
  segment(0xc4, [0x10, ...counts(8, AC_SYMBOLS.length), ...AC_SYMBOLS])
  if (restart) segment(0xdd, [restart >> 8, restart & 255])
  const scan = (indices: number[]) => {
    segment(0xda, [
      indices.length,
      ...indices.flatMap((i) => [options.ids?.[i] ?? i + 1, 0x00]),
      0,
      63,
      0,
    ])
    const writer = new BitWriter()
    const predictions = indices.map(() => 0)
    const block = (slot: number, bx: number, by: number) => {
      const zz = options.coefficients ?? forwardBlock(planes[indices[slot]], bx, by, q)
      const dc = zz[0] - predictions[slot]
      predictions[slot] = zz[0]
      writer.write(sizeOf(dc), 4)
      writer.write(bitsOf(dc, sizeOf(dc)), sizeOf(dc))
      let run = 0
      for (let k = 1; k < 64; k++) {
        if (!zz[k]) {
          run++
          continue
        }
        for (; run > 15; run -= 16) writer.write(AC_SYMBOLS.indexOf(0xf0), 8)
        const size = sizeOf(zz[k])
        writer.write(AC_SYMBOLS.indexOf((run << 4) | size), 8)
        writer.write(bitsOf(zz[k], size), size)
        run = 0
      }
      if (run) writer.write(AC_SYMBOLS.indexOf(0x00), 8)
    }
    const one = indices.length === 1 ? planes[indices[0]] : null
    const blocksX = one ? ceilDiv(ceilDiv(width * one.h, hMax), 8) : mcusX
    const blocksY = one ? ceilDiv(ceilDiv(height * one.v, vMax), 8) : mcusY
    for (let n = 0, marker = 0; n < blocksX * blocksY; n++) {
      if (restart && n && n % restart === 0) {
        writer.pad()
        writer.bytes.push(0xff, 0xd0 + (marker++ & 7))
        predictions.fill(0)
      }
      const [mx, my] = [n % blocksX, Math.floor(n / blocksX)]
      if (one) block(0, mx, my)
      else
        indices.forEach((index, slot) => {
          const { h, v } = planes[index]
          for (let y = 0; y < v; y++)
            for (let x = 0; x < h; x++) block(slot, mx * h + x, my * v + y)
        })
    }
    writer.pad()
    appendAll(out, writer.bytes)
  }
  if (separate) planes.forEach((_, i) => scan([i]))
  else scan(planes.map((_, i) => i))
  out.push(0xff, 0xd9)
  return Uint8Array.from(out)
}

/** Smooth test colours: RGB of a pixel, and their YCbCr by JFIF's forward equations. */
const rgbAt = (x: number, y: number) => [40 + 3 * x, 200 - 3 * y, 90 + 2 * x + y]
const ycbcrAt = (x: number, y: number) => {
  const [r, g, b] = rgbAt(x, y)
  return [
    0.299 * r + 0.587 * g + 0.114 * b,
    128 - 0.168736 * r - 0.331264 * g + 0.5 * b,
    128 + 0.5 * r - 0.418688 * g - 0.081312 * b,
  ]
}

/** The three planes of `rgbAt` at sampling `h` × `v` for the chroma (the luma at full rate),
 *  each chroma sample the mean of the pixels it covers. */
function colourPlanes(width: number, height: number, ch: number, cv: number): Plane[] {
  const [h, v] = [ch === 1 ? 1 : 2, cv === 1 ? 1 : 2]
  const chroma = (channel: number): Plane => ({
    width: ceilDiv(width, h),
    height: ceilDiv(height, v),
    h: 1,
    v: 1,
    samples: (x, y) => {
      let [sum, n] = [0, 0]
      for (let dy = 0; dy < v; dy++)
        for (let dx = 0; dx < h; dx++) {
          sum += ycbcrAt(Math.min(x * h + dx, width - 1), Math.min(y * v + dy, height - 1))[channel]
          n++
        }
      return sum / n
    },
  })
  return [{ width, height, h, v, samples: (x, y) => ycbcrAt(x, y)[0] }, chroma(1), chroma(2)]
}

/** The largest difference between the decoded `rgba` and `rgbAt`. */
function worstColour(width: number, height: number, rgba: Uint8Array) {
  let worst = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const expected = rgbAt(x, y)
      for (let c = 0; c < 3; c++)
        worst = Math.max(worst, Math.abs(rgba[(y * width + x) * 4 + c] - expected[c]))
      assert.equal(rgba[(y * width + x) * 4 + 3], 255)
    }
  return worst
}

test('a grey JPEG of a size no block divides reads back its samples', () => {
  const [width, height] = [13, 9]
  const grey = (x: number, y: number) => 30 + 12 * x + 7 * y
  const file = encode(width, height, [{ width, height, h: 1, v: 1, samples: grey }])
  assert.ok(isBaselineJpeg(file))
  const image = decodeJpeg(file)
  assert.deepEqual([image.width, image.height], [width, height])
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      assert.ok(Math.abs(image.rgba[at] - grey(x, y)) <= 1, `(${x}, ${y})`)
      assert.deepEqual(
        [image.rgba[at + 1], image.rgba[at + 2], image.rgba[at + 3]],
        [image.rgba[at], image.rgba[at], 255],
      )
    }
})

test('a flat colour reads as JFIF turns its YCbCr to RGB', () => {
  // Y 100, Cb 150, Cr 90: R = 100 + 1.402 × −38, G = 100 − 0.344136 × 22 − 0.714136 × −38,
  // B = 100 + 1.772 × 22.
  const flat = (value: number): Plane => ({ width: 8, height: 8, h: 1, v: 1, samples: () => value })
  const { rgba } = decodeJpeg(encode(8, 8, [flat(100), flat(150), flat(90)]))
  assert.deepEqual([...rgba.subarray(0, 4)], [47, 120, 139, 255])
  assert.deepEqual([...rgba.subarray(60 * 4, 61 * 4)], [47, 120, 139, 255])
})

test('three components read as RGB or YCbCr as libjpeg tells them apart', () => {
  const flat = (value: number): Plane => ({ width: 8, height: 8, h: 1, v: 1, samples: () => value })
  const planes = [flat(100), flat(150), flat(90)]
  const [ycbcr, rgb] = [
    [47, 120, 139, 255],
    [100, 150, 90, 255],
  ]
  const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
  const jfif: [number, number[]] = [0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]]
  const adobe = (transform: number): [number, number[]] => [
    0xee,
    [...ascii('Adobe'), 0, 100, 0, 0, 0, 0, transform],
  ]
  const read = (options: Options) => [
    ...decodeJpeg(encode(8, 8, planes, options)).rgba.subarray(0, 4),
  ]
  const RGB_IDS = [82, 71, 66]
  assert.deepEqual(read({}), ycbcr)
  assert.deepEqual(read({ ids: RGB_IDS }), rgb, 'components named R, G and B')
  assert.deepEqual(read({ segments: [adobe(0)] }), rgb, 'an Adobe segment without transform')
  assert.deepEqual(read({ ids: RGB_IDS, segments: [adobe(1)] }), ycbcr, 'Adobe over the names')
  assert.deepEqual(read({ segments: [jfif, adobe(0)] }), ycbcr, 'JFIF over Adobe')
  assert.deepEqual(read({ ids: RGB_IDS, segments: [jfif] }), ycbcr, 'JFIF over the names')
})

test('the first AC coefficient varies along a row and the second down a column', () => {
  const coefficient = (k: number) => {
    const zz = new Array(64).fill(0)
    zz[k] = 400
    const { rgba } = decodeJpeg(
      encode(8, 8, [{ width: 8, height: 8, h: 1, v: 1, samples: () => 0 }], { coefficients: zz }),
    )
    return (x: number, y: number) => rgba[(y * 8 + x) * 4]
  }
  const across = coefficient(1)
  const down = coefficient(2)
  for (let i = 0; i < 8; i++) {
    assert.equal(across(i, 0), across(i, 7), 'a horizontal frequency is constant down a column')
    assert.equal(down(0, i), down(7, i), 'a vertical frequency is constant along a row')
  }
  assert.ok(across(0, 0) > across(7, 0) + 50)
  assert.ok(down(0, 0) > down(0, 7) + 50)
})

for (const [name, h, v] of [
  ['4:4:4', 1, 1],
  ['4:2:2', 2, 1],
  ['4:2:0', 2, 2],
] as const)
  test(`a ${name} colour JPEG of partial MCUs reads back its colours`, () => {
    const [width, height] = [21, 19]
    const file = encode(width, height, colourPlanes(width, height, h, v))
    const image = decodeJpeg(file)
    assert.deepEqual([image.width, image.height], [width, height])
    // Linear colours: the chroma's means interpolated between their centres give them back.
    assert.ok(worstColour(width, height, image.rgba) <= 2, name)
  })

test('restart markers and one scan per component decode as one interleaved scan does', () => {
  const [width, height] = [37, 29]
  const planes = colourPlanes(width, height, 2, 2)
  const reference = decodeJpeg(encode(width, height, planes)).rgba
  for (const options of [
    { restart: 1 },
    { restart: 3 },
    { separate: true },
    { separate: true, restart: 2 },
  ]) {
    const file = encode(width, height, planes, options)
    assert.deepEqual(decodeJpeg(file).rgba, reference, JSON.stringify(options))
  }
})

test('a scan holding 0xFF bytes reads them through their stuffing', () => {
  // A DC of 2047 codes as size 11 (1011) and eleven ones, and the end of block's code starts with
  // a 1: the scan's second byte is 0xFF, stuffed.
  const zz = new Array(64).fill(0)
  zz[0] = 2047
  const file = encode(16, 8, [{ width: 16, height: 8, h: 1, v: 1, samples: () => 0 }], {
    coefficients: zz,
  })
  const scan = file.findIndex((byte, i) => byte === 0xff && file[i + 1] === 0xda)
  const data = scan + 2 + ((file[scan + 2] << 8) | file[scan + 3])
  assert.deepEqual([...file.subarray(data + 1, data + 3)], [0xff, 0x00])
  assert.ok(decodeJpeg(file).rgba.every((value) => value === 255))
})

test('a progressive, 12-bit or broken JPEG is refused, and told apart first', () => {
  const file = encode(8, 8, [{ width: 8, height: 8, h: 1, v: 1, samples: () => 128 }])
  const sof = file.findIndex((byte, i) => byte === 0xff && file[i + 1] === 0xc0)
  const progressive = Uint8Array.from(file)
  progressive[sof + 1] = 0xc2
  const twelve = Uint8Array.from(file)
  twelve[sof + 4] = 12
  for (const refused of [progressive, twelve]) {
    assert.equal(isBaselineJpeg(refused), false)
    assert.throws(() => decodeJpeg(refused), { code: 'JPEG_UNSUPPORTED' })
  }
  assert.equal(isBaselineJpeg(Uint8Array.from([137, 80, 78, 71])), false)
  assert.throws(() => decodeJpeg(Uint8Array.from([137, 80, 78, 71])), { code: 'JPEG_UNSUPPORTED' })
  assert.throws(() => decodeJpeg(file.subarray(0, sof + 6)), { code: 'JPEG_UNSUPPORTED' })
})
