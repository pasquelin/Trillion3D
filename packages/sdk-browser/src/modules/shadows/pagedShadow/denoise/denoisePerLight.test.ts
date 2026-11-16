// The per-light layer's filter (`denoiseWgsl.ts`, `rooted`): the layer holds the roots of its shares, which the
// filter reads back as shares and writes as roots, so it filters as a sun's mask filters the shares themselves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowDenoiseWgsl } from './denoiseWgsl.ts'
import { SIZE, filterOf } from './denoise.fixture.ts'

test('a per-light layer, holding the roots of its shares, is filtered as the shares are', () => {
  // A grain of quarter and whole shares, stored as a sun's (the shares) and as a per-light layer (their roots, a half and one).
  const share = (x: number, y: number) => ((x + y) & 1 ? 1 : 0.25)
  const sun = filterOf(share)
  const light = filterOf((x, y) => Math.sqrt(share(x, y)), undefined, undefined, 'light')
  for (const p of [
    [5, 5],
    [5, 6],
    [6, 6],
  ]) {
    const want = sun.dnSmooth(p, 0)[0]
    const got = light.dnSmooth(p, 0)[2]
    assert.ok(want > 0.25 && want < 1, `${p}: filtered`)
    assert.ok(Math.abs(got - want) < 1e-6, `${p}: the layer's share ${got}, the shares' ${want}`)
  }
})

test('a per-light layer is read as the shares its roots hold, from the mask itself where its tile is not listed, and written as their roots', () => {
  const written: number[][] = []
  const run = shaderRun<{
    dnLoad: (p: number[], layer: number) => number[]
    dnStore: (p: number[], layer: number, v: number[]) => void
  }>(pagedShadowDenoiseWgsl('light'), ['dnLoad', 'dnStore'], {
    // Past the first pass (`phase.z`), no tile listed: every texel is read from the mask.
    dn: { rect: [0, 0, SIZE, SIZE], phase: [1, 0, 1, 0] },
    dnFlags: Array(16).fill(0),
    dnSrc: { load: () => [9, 9, 9, 9] },
    dnOrig: { load: () => [0.5, 0.5, 0.5, 0.5] },
    dnDst: { store: (_p: number[], value: number[]) => void written.push(value) },
  })
  assert.deepEqual(run.dnLoad([5, 5], 0), [0.25, 0.25, 0.25, 0.25])
  run.dnStore([5, 5], 0, [0.25, 0.25, 0.25, 0.25])
  assert.deepEqual(written, [[0.5, 0.5, 0.5, 0.5]])
})
