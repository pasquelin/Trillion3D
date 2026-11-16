// What a probe's texels read alike the temporal filter of the probes makes once for each probe its workgroup's texels lie in
// (`spFillFilterProbes`, `probeFilterWgsl.ts`, the shipped program run in JavaScript by `shaderRun`, #1598): the record, the pixel, where
// the probe stood in the last image and the four last-image records round it with their plane tests — where each texel made them, nine of
// its fourteen loads. Each texel reads its own probe's, however many probes a workgroup's texels lie in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HIT_WORD, runProbeFilter, wallProbe } from './probeFilter.fixture.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'

/** The composite's grey at every texel, its code unmarked; the images every texel of the last image holds. */
const FRESH = [0.5, 0.5, 0.5, 40]
const HELD = 9

/**
 * The first workgroup of the filter over a 2 × 2 atlas of probes of `gather` texels a side: the probe at the place (x, y), of rank
 * `x + 2y`, on a wall at the depth of its rank plus one, the fourth dead; each stood in the last image on its own tile, whose texels hold
 * its rank's grey and `HELD` images. What it read, counted, and the light it wrote at each texel, by texel.
 */
function workgroup(gather: number) {
  const count = { records: 0, tiles: 0, info: 0, composite: 0, history: 0 }
  const composite = {},
    historyInfo = {},
    historyRadiance = {},
    filtered = {}
  const written = new Map<string, number[]>()
  const texels = Array.from({ length: 64 }, (_, i) => [i % 8, Math.floor(i / 8)])
  runProbeFilter(
    {
      sp: { grid: [2, 2, 2, 0], mode: [0, 0, F.temporal | F.exactLight, 0], counts: [10, 4, 0, 0] },
      probePixels: [0, 1, 1 << 16, 1 | (1 << 16)],
      composite,
      historyInfo,
      historyRadiance,
      filtered,
      historyOut: {},
      spProbeOrDead: (atlas: number[]) => {
        count.records++
        const rank = atlas[0]! + 2 * atlas[1]!
        return wallProbe(rank === 3 ? -1 : rank + 1)
      },
      spHistoryTile: (_: object, pixel: number[]) => {
        count.tiles++
        return [pixel[0], pixel[1], 1]
      },
      spTargetDither: () => 0.5,
      textureLoad: (texture: object, at: number[]) => {
        if (texture === composite) {
          count.composite++
          return FRESH
        }
        if (texture === historyInfo) {
          count.info++
          return [0, 0, 0.5, 1]
        }
        count.history++
        const rank = Math.floor(at[0]! / gather) + 2 * Math.floor(at[1]! / gather)
        return [rank, rank, rank, HIT_WORD + HELD]
      },
      textureStore: (texture: object, at: number[], value: number[]) =>
        void (texture === filtered && written.set(String(at), value)),
    },
    texels,
    probeFilterShader(gather, [4, 2]),
  )
  return { count, written }
}

/** The rank of the probe texel `at` of the atlas lies in, for probes of `gather` texels a side. */
const rankOf = (at: string, gather: number) => {
  const [x, y] = at.split(',').map(Number)
  return Math.floor(x! / gather) + 2 * Math.floor(y! / gather)
}

test('probes of eight texels a side: one probe a workgroup, its record, its place and the four records round it read once for its 64 texels', () => {
  const { count, written } = workgroup(8)
  assert.deepEqual(count, { records: 1, tiles: 1, info: 4, composite: 64, history: 256 })
  assert.equal(written.size, 64)
})

test('probes of four texels a side: four a workgroup, each made once, each texel taking its own probe’s history, the dead one’s none', () => {
  const { count, written } = workgroup(4)
  // Three live probes: a place and four plane tests each; sixteen texels each, four history texels a texel.
  assert.deepEqual(count, { records: 4, tiles: 3, info: 12, composite: 64, history: 192 })
  assert.equal(written.size, 64)
  // The share of the new light, from the probe whose history is black: its light is that share of the grey.
  const share = written.get('0,0')![0]! / 0.5
  assert.ok(share > 0 && share < 1, `${share}`)
  for (const [at, light] of written) {
    const rank = rankOf(at, 4)
    const expected = rank === 3 ? 0.5 : rank + (0.5 - rank) * share
    assert.ok(Math.abs(light[0]! - expected) < 1e-12, `texel ${at}, probe ${rank}: ${light[0]}`)
  }
})
