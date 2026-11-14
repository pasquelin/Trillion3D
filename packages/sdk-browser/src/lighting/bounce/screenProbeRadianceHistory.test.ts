// The screen probes' radiance history (`screenProbeTemporalFilterProbes`, `probeFilterWgsl.ts` run in JavaScript by `shaderRun`): a texel
// takes the new radiance at the engine's accumulation share of the images its history holds, the fewest of the probes it reads, held to
// the images the setting's weight gives.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { probeHistoryMost } from './screen/params.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'

type History = { radiance: number[]; found: number; held: number }

/** The filter of the texel (0, 0) of a probe whose history `kept` holds, under a history of `most` images at most, over a fresh radiance of
 *  one whose nearest hit's code is seven: what it writes for the spatial filter and for the next image. */
function filtered(kept: History, most: number) {
  const stores = new Map<object, number[]>()
  const out = {},
    historyOut = {}
  const { probeFilter } = shaderRun<{ probeFilter: (id: number[]) => void }>(
    probeFilterShader(8, [4, 2]),
    ['probeFilter'],
    {
      sp: {
        grid: [4, 4, 4, 0],
        mode: [0, 0, F.probeTemporal | F.exactLight, 0],
        screen: [0, most, 0, 0],
      },
      filtered: out,
      historyOut,
      composite: {},
      probePixels: [0],
      spProbeOrDead: () => ({ P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }),
      spHistoryRadiance: () => kept,
      spTargetDither: () => 0.5,
      textureLoad: () => [1, 1, 1, 7],
      textureStore: (texture: object, _at: number[], value: number[]) =>
        void stores.set(texture, value),
    },
  )
  probeFilter([0, 0, 0])
  return { filtered: stores.get(out)!, history: stores.get(historyOut)! }
}

test('a matched probe texel takes the new radiance at one over the images its history holds plus one, up to the setting’s length, and counts one more', () => {
  // A weight of 0.9: ten images at most. A history of two takes a third (the fixed weight took a tenth).
  const young = filtered({ radiance: [0, 0, 0], found: 4, held: 2 }, 10)
  assert.deepEqual(young.filtered, [1 / 3, 1 / 3, 1 / 3, 7], 'the code of the nearest hit kept')
  assert.deepEqual(young.history, [1 / 3, 1 / 3, 1 / 3, 3], 'three images')
  const settled = filtered({ radiance: [0, 0, 0], found: 4, held: 10 }, 10)
  assert.ok(Math.abs(settled.filtered[0] - 0.1) < 1e-9, 'a settled history keeps nine tenths')
  assert.equal(settled.history[3], 10, 'and holds ten')
  // No probe of the last image stood there: the radiance as it is, a history of one image.
  const none = filtered({ radiance: [0, 0, 0], found: 0, held: 0 }, 10)
  assert.deepEqual(none.filtered, [1, 1, 1, 7])
  assert.equal(none.history[3], 1)
})

test('the history a texel reads is the mean of the probes on its plane, as young as the youngest of them', () => {
  const counts: Record<string, number> = { '1,1': 5, '2,1': 3, '1,2': 7, '2,2': 1 }
  const historyInfo = {},
    historyRadiance = {}
  const { spHistoryRadiance } = shaderRun<{
    spHistoryRadiance: (probe: object, pixel: number[], t: number[]) => History
  }>(probeFilterShader(8, [4, 2]), ['spHistoryRadiance'], {
    sp: { grid: [4, 4, 4, 0], mode: [0, 0, 0, 0], size: [64, 64, 16, 0], screen: [0, 10, 0, 0] },
    reflectionView: {
      radianceViewProj: builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
      radiance: [64, 64, 0, 0],
    },
    historyInfo,
    historyRadiance,
    // The point stands at the middle of the last image: the probes (1, 1) to (2, 2) round it, (2, 2) off its plane.
    spMotionOf: () => ({ ndc: [0, 0], speed: 0 }),
    stillPast: () => [0, 0],
    spTileJitter: () => [0, 0],
    textureLoad: (texture: object, at: number[]) => {
      if (texture === historyInfo) return [0, 0, at[0] === 2 && at[1] === 2 ? 0.6 : 0.5, 1]
      const probe = at.map((x) => Math.floor(x / 8))
      return [probe[0], probe[1], 0, counts[String(probe)]]
    },
  })
  const kept = spHistoryRadiance({ P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }, [0, 0], [0, 0])
  assert.equal(kept.found, 3, 'three on the plane')
  assert.equal(kept.held, 3, 'the youngest of them, the one off the plane left out')
  assert.deepEqual(kept.radiance, [4 / 3, 4 / 3, 0])
})

test('the setting’s weight is the share of its history a settled filter keeps: the images it holds at most are one over one minus it, a whole number a half float holds', () => {
  assert.deepEqual(
    [0, 0.5, 0.7, 0.9, 0.99, -1, 1, 2].map(probeHistoryMost),
    [1, 2, 3, 10, 100, 1, 2048, 2048],
  )
})
