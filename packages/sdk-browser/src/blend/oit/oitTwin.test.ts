// The fragment twins of the sorted translucency: the merge, the hidden test, the light held for the packing and the insertion.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { OIT_PACK_WGSL } from './oitWgsl.ts'
import { OIT_INSERT_WGSL } from '../../modules/sortedTranslucency/oitCombineWgsl.ts'
import type { Frag } from './oit.fixture.ts'

interface Twin {
  oitMerge: (last: Frag, behind: Frag) => Frag
  oitHidden: (last: Frag, depth: number, threshold: number) => boolean
  oitClean: (c: number[]) => number[]
}
const twin = shaderRun<Twin>(wgslModule(OIT_PACK_WGSL), ['oitMerge', 'oitHidden', 'oitClean'], {})

test('the merge chains the last layer with the ones behind it, as the reference does', () => {
  const near: Frag = { colour: [0.2, 0.1, 0], depth: 1, trans: [0.5, 0.5, 0.5] }
  const mid: Frag = { colour: [0.1, 0.1, 0.1], depth: 2, trans: [0.5, 0.25, 0.5] }
  const far: Frag = { colour: [0, 0, 0.4], depth: 3, trans: [0.5, 0.5, 0.5] }
  const chained = twin.oitMerge(twin.oitMerge(near, mid), far)
  // Merging the two farther ones first gives the same light and transmittance: the product is associative.
  const behind = twin.oitMerge(mid, far)
  const grouped = twin.oitMerge(near, behind)
  chained.colour.forEach((v, c) => assert.ok(Math.abs(v - grouped.colour[c]!) < 1e-6))
  assert.deepEqual(
    chained.colour.map((v) => Math.fround(v)),
    [0.2 + 0.5 * 0.1 + 0.25 * 0, 0.1 + 0.5 * 0.1 + 0.125 * 0, 0 + 0.5 * 0.1 + 0.25 * 0.4].map((v) =>
      Math.fround(v),
    ),
  )
  assert.deepEqual(chained.trans, [0.125, 0.0625, 0.125])
  assert.equal(chained.depth, 1)
})

test('a fragment is dropped behind the last stored one only when its merged transmittance is under the threshold in every channel', () => {
  const last: Frag = { colour: [1, 1, 1], depth: 2, trans: [0.04, 0.01, 0.049] }
  assert.ok(twin.oitHidden(last, 3, 0.05))
  assert.ok(!twin.oitHidden(last, 1, 0.05))
  assert.ok(!twin.oitHidden({ ...last, trans: [0.04, 0.06, 0.01] }, 3, 0.05))
  // The merged transmittance counts: a layer that lets 0.2 through, with 0.2 merged behind it, hides what is farther.
  const merged = twin.oitMerge(
    { ...last, trans: [0.2, 0.2, 0.2] },
    { ...last, trans: [0.2, 0.2, 0.2] },
  )
  assert.ok(twin.oitHidden(merged, 5, 0.05))
})

test('the light is held once for the packing: no NaN, from 0 to a kept sample range, not under it', () => {
  assert.deepEqual(twin.oitClean([NaN, -1, 5000]), [0, 0, 5000])
  assert.deepEqual(twin.oitClean([1e9, 65504, 4097]), [65504, 65504, 4097])
})
test('the insertion keeps the nearest fragments sorted, merges the ones it pushes out into the last, and drops what lies behind a last that lets nothing through', () => {
  const kept: unknown[] = []
  const w = shaderRun<{
    feed: (depth: number, c: number, t: number, samples: number, threshold: number) => void
    keptAt: (i: number) => Frag
    keptCount: () => number
  }>(
    `${wgslModule(OIT_INSERT_WGSL)}
fn feed(depth:f32,c:f32,t:f32,samples:u32,threshold:f32){var f:OitFrag;f.depth=depth;f.colour=vec3f(c);f.trans=vec3f(t);oitInsert(f,samples,threshold);}
fn keptAt(i:u32)->OitFrag{return oitKept[i];}
fn keptCount()->u32{return oitCount;}
`,
    ['feed', 'keptAt', 'keptCount'],
    { oitKept: kept },
  )
  w.feed(3, 1, 0.5, 2, 0.05)
  w.feed(1, 0.5, 0.5, 2, 0.05)
  assert.deepEqual([w.keptAt(0).depth, w.keptAt(1).depth, w.keptCount()], [1, 3, 2])
  // A nearer third pushes the farthest out, which is merged into the last (itself).
  w.feed(2, 0.25, 0.5, 2, 0.05)
  assert.deepEqual([w.keptAt(0).depth, w.keptAt(1).depth], [1, 2])
  assert.equal(w.keptAt(1).colour[0], 0.25 + 0.5 * 1)
  assert.equal(w.keptAt(1).trans[0], 0.25)
  assert.equal(w.keptCount(), 2)
})
