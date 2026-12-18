// The baseline JPEG reader (`jpeg.mts`) on files of the test's own encoder (`jpeg.fixture.ts`): grey
// samples of a size no block divides, colours as JFIF turns YCbCr to RGB or as libjpeg tells RGB apart,
// and the first AC coefficients along a row and down a column.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeJpeg, isBaselineJpeg } from './jpeg.mts'
import { type Plane, type Options, encode } from './jpeg.fixture.ts'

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
