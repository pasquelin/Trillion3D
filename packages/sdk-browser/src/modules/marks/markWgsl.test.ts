// The tyre marks' program: its text — the flags it reads, the targets it writes, the normal never —,
// and its helpers run in JavaScript: a segment covers the points between its two planes, within its
// half width and its thickness, its sides and caps softened by the pixel, the plane two segments
// share laying a point once; a travel along the normal no side of its own; the tread's pattern, its
// mean where a pixel spans a pitch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { NO_MARKS_SURFACE_FLAG } from '../../materials/surface/surfaceModel.ts'
import { markTargets } from './markGpu.ts'
import { markWgsl } from './markWgsl.ts'

type Cover = (s: object, p: number[], pix: number) => number[]

/** The helpers of the program, run with a thickness of 0.15 m. */
const run = () =>
  shaderRun<{
    markCover: Cover
    markTread(phase: number, across: number, step: number, links: boolean): number
    markTravel(from: number[], to: number[]): number[]
    markAxis(n: number[], travel: number[]): number[]
  }>(markWgsl(), ['markCover', 'markTread', 'markTravel', 'markAxis'], {
    markView: { shape: [0.15, 0.5, 0, 0] },
  })

/** The segment from `a` along +x for `length` metres, 0.1 m half wide, after a node behind it
 *  (`capA` −1) or a strip's first (its cap the half width), ending at a node (`capB` −1) or a head. */
const segment = (a: number[], length: number, capA = -1, capB = -1) => ({
  a: [...a, length],
  b: [a[0] + length, a[1], a[2], capA],
  axis: [1, 0, 0, capB],
  start: [1, 0, 0, 0.1],
  side: [0, 0, -1, 0.1],
  up: [0, 1, 0, 1],
})

test('a segment covers the points between its planes, within its half width and its thickness', () => {
  const { markCover } = run()
  const s = segment([0, 0, 0], 1)
  assert.deepEqual(markCover(s, [0.5, 0, 0], 0.01), [1, 0.5], 'its middle, halfway along')
  assert.deepEqual(markCover(s, [0.5, 0.2, 0], 0.01), [0, 0], 'above its thickness')
  assert.deepEqual(markCover(s, [-0.01, 0, 0], 0.01), [0, 0], 'behind its first plane')
  assert.ok(Math.abs(markCover(s, [0.5, 0, 0.1], 0.01)[0] - 0.5) < 1e-6, 'its side softened')
  assert.equal(markCover(s, [0.5, 0, 0.2], 0.01)[0], 0, 'past its side')
})

test('two segments that meet share one plane: a point on it is laid once', () => {
  const { markCover } = run()
  const before = segment([0, 0, 0], 1),
    after = segment([1, 0, 0], 1)
  for (const x of [0.999, 1, 1.001]) {
    const laid = [before, after].filter((s) => markCover(s, [x, 0, 0.05], 0.01)[0] > 0)
    assert.equal(laid.length, 1, `at ${x}: one of them`)
  }
})

test('a strip’s first node and a head reach their cap, softened', () => {
  const { markCover } = run()
  const first = segment([0, 0, 0], 1, 0.1, -1),
    head = segment([0, 0, 0], 0, -1, 0.1)
  assert.ok(Math.abs(markCover(first, [-0.1, 0, 0], 0.01)[0] - 0.5) < 1e-6, 'the cap’s edge')
  assert.equal(markCover(first, [-0.05, 0, 0], 0.01)[0], 1, 'within the cap')
  assert.equal(markCover(head, [0.05, 0, 0], 0.01)[0], 1, 'a head of no length, its patch')
  assert.deepEqual(run().markTravel([1, 2, 3], [1, 2, 3]), [0, 0, 0], 'no travel between one point')
})

test('a travel of no length, or along the normal, gives a segment no side: its axis lies across the normal, finite', () => {
  const { markAxis } = run()
  const up = [0, 1, 0]
  assert.deepEqual(markAxis(up, [1, 0, 0]), [1, 0, 0, 1], 'a travel over the ground, its own')
  for (const travel of [
    [0, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0.0001, 1, 0],
  ]) {
    const [x, y, z, sided] = markAxis(up, travel)
    assert.equal(sided, 0, `${travel}: no side of its own`)
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6 && Math.abs(y) < 1e-6, `${travel}: across`)
  }
})

test('the tread presses its blocks and less its grooves, its mean where a pixel spans a pitch', () => {
  const { markTread } = run()
  const tyre = [0, 0.1, 0.25, 0.5].map((phase) => markTread(phase, 0, 0.001, false))
  assert.ok(
    tyre.every((v) => v >= 0.45 - 1e-6 && v <= 1 + 1e-6),
    `${tyre}`,
  )
  assert.ok(tyre.includes(1) && tyre.some((v) => v < 0.5), 'blocks and grooves')
  assert.ok(Math.abs(markTread(0.3, 0, 10, false) - 0.78) < 1e-6, 'a tyre’s mean, far away')
  assert.ok(Math.abs(markTread(0.3, 0, 10, true) - 0.85) < 1e-6, 'a track’s mean, far away')
  assert.notEqual(markTread(0.1, 0.8, 0.001, false), markTread(0.1, 0, 0.001, false), 'chevrons')
  assert.equal(markTread(0.1, 0.8, 0.001, true), markTread(0.1, 0, 0.001, true), 'links straight')
})

test('the program reads the surfaces’ flags, lays the rubber by blend constants and never the normal', () => {
  const text = markWgsl()
  assert.match(text, /@vertex fn markVs\(/)
  assert.match(text, /@fragment fn markLay\(/)
  assert.ok(text.includes(`${NO_MARKS_SURFACE_FLAG}u`), 'a surface that takes no mark is left bare')
  assert.match(text, /texture_2d<u32>/, 'the flags read as words')
  const [base, rough] = markTargets()
  assert.equal(base.writeMask, 15, 'base colour and metalness')
  assert.equal(rough.writeMask, 8, 'the roughness alone, the normal kept')
  assert.equal(base.blend!.color.srcFactor, 'constant', 'the rubber’s colour, the blend constant')
  assert.equal(rough.blend!.alpha.srcFactor, 'constant', 'its roughness too')
  assert.equal(base.blend!.color.dstFactor, 'one-minus-src-alpha')
})
