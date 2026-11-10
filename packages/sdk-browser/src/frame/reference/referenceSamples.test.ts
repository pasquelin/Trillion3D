import test from 'node:test'
import assert from 'node:assert/strict'
import { fromUnorm8, srgbToLinear } from '../../../../math/src/color/color.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { createLinearMean, sampleOffsets } from './referenceSamples.ts'
import type { SampleOffset } from './referenceStand.ts'

/** The pixel's place of an offset, the pixel being [0, 1]². */
const placed = ({ x, y }: SampleOffset) => [x + 0.5, y + 0.5] as const

test('the offsets are a (0, m, 2)-net in base 2: every elementary interval of area 1/N holds one sample', () => {
  for (const factor of [1, 2, 4, 8, 16]) {
    const offsets = sampleOffsets(factor),
      samples = factor * factor,
      m = Math.log2(samples)
    assert.equal(offsets.length, samples)
    for (let j = 0; j <= m; j++) {
      // Intervals 2^-j wide and 2^-(m−j) high: columns, rows, the grid's cells, and all between.
      const [columns, rows] = [2 ** j, 2 ** (m - j)]
      const held = new Set(
        offsets.map((offset) => {
          const [x, y] = placed(offset)
          return `${Math.floor(x * columns)},${Math.floor(y * rows)}`
        }),
      )
      assert.equal(held.size, samples, `${factor}: ${columns} × ${rows}, one sample each`)
    }
    const sum = offsets.reduce((s, o) => [s[0] + o.x, s[1] + o.y], [0, 0])
    assert.ok(Math.abs(sum[0]) < 1e-12 && Math.abs(sum[1]) < 1e-12, 'centred on the pixel')
  }
  assert.deepEqual(sampleOffsets(1), [{ x: 0, y: 0 }])
})

/** The area of the pixel [0, 1]² on the lit side `n · p ≥ d` of an edge: the square clipped by the
 *  half-plane, its polygon's area. */
function coverage(nx: number, ny: number, d: number) {
  const square = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  const kept: number[][] = []
  for (let i = 0; i < 4; i++) {
    const [a, b] = [square[i]!, square[(i + 1) % 4]!]
    const [fa, fb] = [nx * a[0]! + ny * a[1]! - d, nx * b[0]! + ny * b[1]! - d]
    if (fa >= 0) kept.push(a)
    if (fa >= 0 !== fb >= 0) {
      const t = fa / (fa - fb)
      kept.push([a[0]! + t * (b[0]! - a[0]!), a[1]! + t * (b[1]! - a[1]!)])
    }
  }
  let twice = 0
  for (let i = 0; i < kept.length; i++) {
    const [a, b] = [kept[i]!, kept[(i + 1) % kept.length]!]
    twice += a[0]! * b[1]! - b[0]! * a[1]!
  }
  return Math.abs(twice) / 2
}

/** Half the widest step of an 8-bit sRGB byte in linear light: what re-encoding a mean can move it by. */
const ROUNDING = maxOf(
  Array.from(
    { length: 255 },
    (_, b) => (srgbToLinear(fromUnorm8(b + 1)) - srgbToLinear(fromUnorm8(b))) / 2,
  ),
)

/**
 * The worst error, over edges at `angles` degrees and positions across the pixel, between the light
 * a pixel is drawn with — each sample of `offsets` lit or dark as the pixel's place it looks at
 * falls, the mean taken by the reference's own (`createLinearMean`), read back in linear light — and
 * the share of the pixel the edge's lit side covers.
 */
function worstError(offsets: SampleOffset[], angles: number[]) {
  let worst = 0
  for (const degrees of angles) {
    const [nx, ny] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
    for (let k = 0; k <= 160; k++) {
      const d = nx * 0.5 + ny * 0.5 + (k / 160 - 0.5) * 1.5
      const mean = createLinearMean(1)
      for (const offset of offsets) {
        const [x, y] = placed(offset)
        const lit = nx * x + ny * y >= d ? 255 : 0
        mean.add(new Uint8Array([lit, lit, lit, 255]))
      }
      const light = srgbToLinear(fromUnorm8(mean.result()[0]!))
      worst = Math.max(worst, Math.abs(light - coverage(nx, ny, d)))
    }
  }
  return worst
}

/** The regular grid, a sample at each cell's centre: what the offsets were before the net. */
const grid = (factor: number) =>
  Array.from({ length: factor * factor }, (_, i) => ({
    x: ((i % factor) + 0.5) / factor - 0.5,
    y: (Math.floor(i / factor) + 0.5) / factor - 0.5,
  }))

const AXES = [0, 90, 180, 270]
const EVERY_ANGLE = Array.from({ length: 72 }, (_, i) => i * 5 + 2.5)

test('an edge parallel to a pixel side is drawn at its coverage within 1/N; the regular grid is not', () => {
  for (const factor of [4, 8, 16]) {
    const samples = factor * factor
    const bound = 1 / samples + ROUNDING
    const drawn = worstError(sampleOffsets(factor), AXES)
    assert.ok(drawn <= bound, `${factor}: ${drawn} within ${bound}`)
    // The mutant: a grid gives `factor` levels to such an edge, 1 / (2·factor) off at worst.
    const regular = worstError(grid(factor), AXES)
    assert.ok(regular > bound, `${factor}: the grid's ${regular} passes ${bound}`)
  }
})

test('an edge at any angle is drawn at its coverage within 1/factor', () => {
  for (const factor of [2, 4, 8]) {
    const drawn = worstError(sampleOffsets(factor), EVERY_ANGLE)
    assert.ok(drawn <= 1 / factor + ROUNDING, `${factor}: ${drawn}`)
  }
})

test('the mean is taken in linear light, the alpha as is, and is the same on every run', () => {
  const mean = createLinearMean(2)
  mean.add(new Uint8Array([0, 0, 0, 255, 128, 128, 128, 200]))
  mean.add(new Uint8Array([255, 255, 255, 255, 128, 128, 128, 100]))
  const once = mean.result()
  // Half the light of white re-encoded is 188, not the 128 of a mean of the bytes.
  assert.deepEqual([...once], [188, 188, 188, 255, 128, 128, 128, 150])
  assert.deepEqual(mean.result(), once)
})
