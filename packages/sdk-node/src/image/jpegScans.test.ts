// The baseline JPEG reader's scans (`jpeg.mts`) on files of the test's own encoder (`jpeg.fixture.ts`):
// partial MCUs at every chroma sampling, restart markers and one scan per component, stuffed 0xFF
// bytes; a progressive, 12-bit or broken file refused and told apart first.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeJpeg, isBaselineJpeg } from './jpeg.mts'
import { encode, colourPlanes, worstColour } from './jpeg.fixture.ts'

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
