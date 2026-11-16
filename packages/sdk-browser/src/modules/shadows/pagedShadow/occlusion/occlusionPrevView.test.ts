// The occlusion's tests in the first cull's previous view: the previous pyramid, axes and shift of a candidate.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowRenderCandidatesWgsl } from '../render/renderCandidatesWgsl.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat, Mat3 } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { CULL, clipBox, occlusionScene } from './occlusionTest.fixture.ts'

// The first cull tests a caster as the map's previous view saw it, against the previous frame's
// pyramid: its box under that view, its sides untested, within its
// depth and short of its near plane; every marked page tested. A map with no previous view hides
// nothing.
test('the first cull holds back what the previous view’s pyramid hides, and nothing without one', () => {
  const run = shaderRun<{
    pagedShadowPrevViewHolds(pd: object, mip: number): boolean
    pagedShadowPrevBoxInView(
      pd: object,
      centre: number[],
      a0: number[],
      a1: number[],
      a2: number[],
      near: boolean,
    ): object
    pagedShadowHiddenBefore(
      pd: object,
      cull: object,
      mip: number,
      texels: number,
      staticLayer: boolean,
    ): boolean
  }>(CULL, ['pagedShadowPrevViewHolds', 'pagedShadowPrevBoxInView', 'pagedShadowHiddenBefore'], occlusionScene())
  // An orthographic previous view taking the box of half extent 1 at the origin to pixels 400..420 ×
  // 650..660 of mip 0, its nearest depth `depth`.
  const pdAt = (depth: number, prevMapId = 0, prevFinestMip = 0) => {
    const b = clipBox(400, 650, 420, 660, depth)
    const s = [0, 1, 2].map((k) => (b.clipHigh[k] - b.clipLow[k]) / 2),
      t = [0, 1, 2].map((k) => (b.clipHigh[k] + b.clipLow[k]) / 2)
    return {
      prevMapId,
      prevTableOrigin: 0,
      prevFinestMip,
      prevShiftedToClip: new Mat([
        s[0],
        0,
        0,
        0,
        0,
        s[1],
        0,
        0,
        0,
        0,
        s[2],
        0,
        t[0],
        t[1],
        t[2],
        1,
      ]),
      prevClipDepth: [0, 0, 1, 0],
    }
  }
  // The box projected once under the previous view, then tested (the cull's, the descent's two layers').
  const hidden = (pd: object) =>
    run.pagedShadowPrevViewHolds(pd, 0) &&
    run.pagedShadowHiddenBefore(
      pd,
      run.pagedShadowPrevBoxInView(pd, [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], false),
      0,
      16384,
      false,
    )
  assert.equal(hidden(pdAt(0.4)), true, 'behind the previous pyramid')
  assert.equal(hidden(pdAt(0.6)), false, 'in front of it')
  assert.equal(hidden(pdAt(0.4, 0xffffffff)), false, 'no previous view')
  assert.equal(hidden(pdAt(1.2)), false, 'past the near plane: drawn')
  // The map got finer since: its mip 0 had no level in the previous table, nothing hides there.
  assert.equal(hidden(pdAt(0.4, 0, 1)), false, 'a mip finer than the previous finest')
})

// The box the first cull tests is the one under the previous pose: its half axes are those of the
// box the placement's previous linear part makes (`pagedShadowRenderPrevAxes`), as the current ones are made
// by the current (`casterSphere`).
test('a candidate carries the half axes of its box under the previous pose', () => {
  const axesOf = (scale: number) => {
    const out = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]
    shaderRun<{
      pagedShadowRenderPrevAxes(
        w: number,
        lo: number[],
        hi: number[],
        reach: number,
        axes: { get(): number[][]; set(value: number[][]): void },
      ): void
    }>(pagedShadowRenderCandidatesWgsl(), ['pagedShadowRenderPrevAxes'], {
      previousLinear: () =>
        new Mat3([
          [scale, 0, 0],
          [0, scale, 0],
          [0, 0, scale],
        ]),
    }).pagedShadowRenderPrevAxes(0, [-1, -1, -1], [1, 1, 1], 0, {
      get: () => out,
      set: (value) => value.forEach((axis, k) => (out[k] = axis)),
    })
    return out
  }
  const near = (a: number[], b: number[]) => a.every((x, k) => Math.abs(x - b[k]!) < 1e-4)
  const [x, y, z] = axesOf(2)
  assert.ok(near(x!, [2, 0, 0]) && near(y!, [0, 2, 0]) && near(z!, [0, 0, 2]), 'twice as large')
  assert.ok(near(axesOf(0.5)[0]!, [0.5, 0, 0]), 'half as large')
})

// The first cull tests a caster where the previous image drew it (its
// previous local-to-world): each candidate carries how far its centre moved since, the previous pose's
// linear part on the box centre beside its exact translation less the sphere's centre, in double —
// nothing for a placement that stood still —, and the cull adds it to the centre it tests.
test('a candidate carries how far it moved since the previous image, which the first cull tests it at', () => {
  /** A double's words as the shaders hold one: high word, low word. */
  const words = (x: number) => {
    const u = new Uint32Array(new Float64Array([x]).buffer)
    return [u[1], u[0]]
  }
  const origin = (t: number[]) => (k: number) =>
    k === 0 ? [...words(t[0]), ...words(t[1])] : [...words(t[2]), 0, 0]
  const shiftOf = (linear: number[][], translation: number[], high: number[], low: number[]) =>
    shaderRun<{ pagedShadowRenderPrevShift(w: number, c: number[], h: number[], l: number[]): number[] }>(
      pagedShadowRenderCandidatesWgsl(),
      ['pagedShadowRenderPrevShift'],
      {
        previousLinear: () => new Mat3(linear),
        previousOrigin: (_w: number, k: number) => origin(translation)(k),
      },
    ).pagedShadowRenderPrevShift(0, [0.25, 0.5, -1], high, low)
  const identity = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  assert.deepEqual(shiftOf(identity, [11, 18, 30.5], [10, 20, 30], [0, 0, 0]), [1.25, -1.5, -0.5])
  assert.deepEqual(shiftOf(identity, [9.75, 19.5, 31], [10, 20, 30], [0, 0, 0]), [0, 0, 0], 'still')
  // Far from the origin the translation is a double: the shift keeps the bits a single loses.
  const far = 2 ** 25 + 0.5
  assert.deepEqual(
    shiftOf(
      identity,
      [far, 0, 0],
      [Math.fround(far + 0.25), 0.5, -1],
      [far + 0.25 - Math.fround(far + 0.25), 0, 0],
    ),
    [0, 0, 0],
  )
})
