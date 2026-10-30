// The combination's walk of a pixel's fragments against the reference's multi-layer insertion, whatever order they arrived in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import {
  collected,
  mlab,
  randomFragments,
  spillTwin,
  spilled,
  walkProgram,
  type Frag,
  type KeyedFrag,
  type Walk,
} from './oit.fixture.ts'

test("the combination inserts a pixel's fragments in key order, whatever order they arrived in, as the reference does", () => {
  const kept: unknown[] = []
  const params = { pitch: 1, samples: 0, threshold: 0.05, pixels: 1, nodes: 0, cursor: 0, low: 0 }
  const view = {
    oit: new Uint32Array(0),
    oitB: new Uint32Array(0),
    oitParams: params,
    oitKept: kept,
    oitRun: [],
  }
  // The scope's buffers are replaced per run: the program reads them by name, so each run gets its own program closure.
  const run = (
    buffers: { head: Uint32Array; pool: Uint32Array },
    samples: number,
    low: number,
    nodes: number,
    arrived: number,
  ) => {
    kept.length = 0
    const w = shaderRun<Walk>(
      walkProgram,
      ['oitWalk', 'oitHeaderAt', 'packWord', 'keptAt', 'keptCount', 'reset'],
      {
        ...view,
        oit: buffers.head,
        oitB: buffers.pool,
        oitParams: { ...params, samples, nodes, low },
      },
    )
    w.reset()
    w.oitWalk(w.oitHeaderAt(0), arrived, samples)
    return Array.from({ length: w.keptCount() }, (_, i) => w.keptAt(i))
  }
  const pack = shaderRun<Walk>(walkProgram, ['packWord'], { ...view }).packWord
  let seed = 12345
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const shuffled = (list: readonly KeyedFrag[]) => {
    const arrival = list.slice()
    for (let i = arrival.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[arrival[i], arrival[j]] = [arrival[j]!, arrival[i]!]
    }
    return arrival
  }
  const same = (got: Frag[], expected: Frag[], label: string, tolerance = 1e-5) => {
    assert.equal(got.length, expected.length, label)
    got.forEach((f, i) => {
      const e = expected[i]!
      f.colour.forEach((c, k) =>
        assert.ok(Math.abs(c - e.colour[k]!) < tolerance, `${label} colour ${i}`),
      )
      f.trans.forEach((t, k) =>
        assert.ok(Math.abs(t - e.trans[k]!) < tolerance, `${label} trans ${i}`),
      )
    })
  }
  for (const samples of [1, 2, 4, 9, 16])
    for (const count of [1, 3, 4, 5, 9, 17, 32, 33, 40, 70, 256]) {
      const painted = randomFragments(count, random)
      const expected = mlab(painted, samples, 0.05)
      for (const low of new Set([0, Math.ceil(samples / 2), samples])) {
        const { head, pool, nodes } = collected(shuffled(painted), samples, low, pack)
        const got = run({ head, pool }, samples, low, nodes, count)
        same(got, expected, `${count} fragments, ${samples} samples, ${low} low`)
        got.forEach((f, i) => assert.equal(f.depth, expected[i]!.depth))
      }
    }
  // A pixel past the list's bound lists the first 256 fragments to ARRIVE (the order the GPU's atomic count gives, here a shuffle) and sums the others
  // into the spill, merged behind the last kept sample. What is guaranteed: the listed fragments are walked in key order, so the result is exactly the
  // reference's insertion of the listed ones followed by the merge of the spill, whatever order the listed ones lie in; and the spill is the sum of
  // the others, the same words whatever order those arrive in. Which fragments fall past the bound is the arrival order's: another order lists others.
  for (const samples of [4, 9])
    for (const over of [1, 44, 5000]) {
      // Every fragment past the bound: 256 listed and `over` spilled, not always the same dozen.
      const painted = randomFragments(256 + over, random)
      const keyOrder = (a: KeyedFrag, b: KeyedFrag) => a.key - b.key || (a.tri ?? 0) - (b.tri ?? 0)
      const arrival = shuffled(painted)
      const listed = arrival.slice(0, 256)
      const beyond = arrival.slice(256)
      assert.equal(beyond.length, over)
      const keyed = (list: readonly KeyedFrag[]) =>
        list.map((f) => ({ ...f, key: [f.key, f.tri ?? 0] }))
      const sums = spilled(keyed(beyond))
      // The spill does not depend on the order its fragments arrive in.
      assert.deepEqual(spilled(keyed(beyond).slice().reverse()), sums)
      assert.deepEqual(spilled(keyed(shuffled(beyond))), sums)
      // It is the exact float sums, to a hundredth and a step of the fixed point (the rounding is unbiased).
      const light = spillTwin.oitSpillLightOf(sums.light, sums.flags)
      const through = spillTwin.oitSpillTransOf(sums.trans, sums.flags)
      for (let k = 0; k < 3; k++) {
        const exactLight = beyond.reduce((sum, f) => sum + f.colour[k]!, 0)
        const exactLog = beyond.reduce((sum, f) => sum - Math.log2(f.trans[k]!), 0)
        assert.ok(Math.abs(light[k]! - exactLight) <= 0.01 * exactLight + 1 / 256, `light ${k}`)
        assert.ok(
          Math.abs(sums.trans[k]! / 256 - exactLog) <= 0.01 * exactLog + 1 / 256,
          `trans ${k}`,
        )
      }
      const expected = mlab(listed.slice().sort(keyOrder), samples, 0.05)
      const last = expected[expected.length - 1]!
      expected[expected.length - 1] = {
        ...last,
        colour: last.colour.map((c, k) => c + last.trans[k]! * light[k]!),
        trans: last.trans.map((t, k) => t * through[k]!),
      }
      // The listed fragments in their arrival order, and in another one: the same result.
      const results = [listed, shuffled(listed)].map((order) => {
        const { head, pool, nodes } = collected(order, samples, 1, pack, sums)
        return run({ head, pool }, samples, 1, nodes, 256 + over)
      })
      same(results[0]!, expected, `${samples} samples, ${over} over`, 2e-3)
      same(results[1]!, results[0]!, 'the same again', 1e-12)
    }
  // The pool ran out: a fragment with no node is summed into the spill and merged behind the last, none dropped.
  const two: KeyedFrag[] = [
    { key: 256, depth: -0.5, colour: [0.25, 0.25, 0.25], trans: [0.5, 0.5, 0.5] },
    { key: 512, depth: -0.25, colour: [0.5, 0.5, 0.5], trans: [0.5, 0.5, 0.5] },
  ]
  const { head, pool, nodes } = collected(
    two,
    2,
    2,
    pack,
    spilled([{ colour: [0.125, 0.125, 0.125], trans: [0.5, 0.5, 0.5], key: [9, 0] }]),
  )
  const merged = run({ head, pool }, 2, 2, nodes, 3)
  assert.equal(merged.length, 2)
  assert.ok(Math.abs(merged[1]!.colour[0]! - (0.5 + 0.5 * 0.125)) < 1e-3)
  assert.ok(Math.abs(merged[1]!.trans[0]! - 0.25) < 1e-3)
  assert.equal(merged[0]!.colour[0], 0.25)
  assert.equal(merged[1]!.depth, -0.25)
})
