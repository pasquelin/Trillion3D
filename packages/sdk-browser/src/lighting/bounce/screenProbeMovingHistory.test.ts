// The moving probes' history (`probeFilterWgsl.ts`, `spMovingHistory`, `spHitsAgree`; #1598): a probe some of whose rays meet what moves
// keeps a history of its texels of its own, each read only where its nearest hit lay as far as this image's — the rejection by direction,
// not by probe. Round a moving car the fast update cut the history of every pixel such a probe stands for to a few images, and the
// probe's few rays of each image showed as a grain over the road that followed the car. A direction where the car came or went takes
// this image's rays whole; a probe no ray of which meets a mover, a texel no ray fell in and one with no history are written as the
// composite left them, bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'

const program = probeFilterShader(8, [4, 2])
type History = { radiance: number[]; found: number; held: number }

/** The filter of the texel (0, 0) of a probe holding the share `moving` of moving rays, over a fresh radiance of one whose nearest hit's code
 *  is `code`, its history `kept` (`spMovingHistory`), under the flags `flags`: what it writes for the spatial filter and for the next
 *  image, and the codes it asked the history at. */
function filtered(
  moving: number,
  code: number,
  kept: History,
  flags = F.movingHistory | F.exactLight,
) {
  const stores = new Map<object, number[]>()
  const asked: number[] = []
  const out = {},
    historyOut = {}
  const { probeFilter } = shaderRun<{ probeFilter: (id: number[]) => void }>(
    program,
    ['probeFilter'],
    {
      sp: { grid: [4, 4, 4, 0], mode: [0, 0, flags, 0], screen: [0, 10, 0, 0] },
      filtered: out,
      historyOut,
      composite: {},
      probePixels: [0],
      probeMoving: [moving],
      spProbeOrDead: () => ({ P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }),
      spMovingHistory: (_probe: object, _pixel: number[], _t: number[], at: number) => {
        asked.push(at)
        return kept
      },
      // The setting's history of every probe, read the same.
      spHistoryRadiance: () => kept,
      spTargetDither: () => 0.5,
      textureLoad: () => [1, 1, 1, code],
      textureStore: (texture: object, _at: number[], value: number[]) =>
        void stores.set(texture, value),
    },
  )
  probeFilter([0, 0, 0])
  return { filtered: stores.get(out)!, history: stores.get(historyOut)!, asked }
}

const HELD: History = { radiance: [0, 0, 0], found: 4, held: 2 }

test('a moving probe’s texel takes the mean of its history and this image, each image weighing as much, up to seven, the code kept beside', () => {
  const young = filtered(0.2, 100, HELD)
  assert.deepEqual(
    young.filtered,
    [1 / 3, 1 / 3, 1 / 3, 100],
    'two images held: a third of this one',
  )
  assert.deepEqual(
    young.history,
    [1 / 3, 1 / 3, 1 / 3, 100 * 8 + 3],
    'three images, beside the code of its nearest hit',
  )
  assert.deepEqual(young.asked, [100], 'the history asked at this image’s hit')
  const settled = filtered(0.2, 100, { ...HELD, held: 7 })
  assert.ok(Math.abs(settled.filtered[0]! - 1 / 7) < 1e-9, 'held to seven images')
  assert.equal(settled.history[3], 100 * 8 + 7)
})

test('a still probe, a texel no ray fell in, one with no history or an image with none are written as the composite left them', () => {
  const still = filtered(0, 100, HELD)
  assert.deepEqual(still.filtered, [1, 1, 1, 100], 'no ray meets a mover: as before')
  assert.deepEqual(
    still.history,
    [1, 1, 1, 100 * 8 + 1],
    'a history of this image, for the image it moves',
  )
  assert.deepEqual(still.asked, [], 'no history asked')
  const empty = filtered(0.2, 0, HELD)
  assert.deepEqual(empty.filtered, [1, 1, 1, 0], 'no ray fell in it')
  assert.deepEqual(empty.asked, [])
  const none = filtered(0.2, 100, { radiance: [0, 0, 0], found: 0, held: 0 })
  assert.deepEqual(none.filtered, [1, 1, 1, 100], 'no history stood on its plane, or its hit moved')
  assert.equal(none.history[3], 100 * 8 + 1)
  const cut = filtered(0.2, 100, HELD, F.exactLight)
  assert.deepEqual(cut.filtered, [1, 1, 1, 100], 'an image with no history')
  assert.deepEqual(cut.asked, [])
})

test('the setting’s history of every probe is kept as it was: its images alone in the history', () => {
  const { history } = filtered(0.2, 7, HELD, F.probeTemporal | F.movingHistory | F.exactLight)
  assert.equal(history[3], 3, 'the setting’s count, not the moving probes’ word')
})

test('two hits lie as far a step of the code apart, or a quarter of the farther’s distance', () => {
  const { spHitsAgree, spHitCode } = shaderRun<{
    spHitsAgree: (was: number, now: number) => boolean
    spHitCode: (distance: number) => number
  }>(program, ['spHitsAgree', 'spHitCode'], { sp: { mode: [0, 0, 0, 0] } })
  assert.equal(spHitsAgree(100, 100), true)
  assert.equal(spHitsAgree(100, 101), true, 'a step of the code')
  assert.equal(
    spHitsAgree(spHitCode(10), spHitCode(11)),
    true,
    'a tenth: a probe a tile from the last image’s',
  )
  assert.equal(spHitsAgree(spHitCode(10), spHitCode(14)), false, 'four tenths')
  assert.equal(
    spHitsAgree(spHitCode(20), spHitCode(5)),
    false,
    'a car come into the direction, or gone',
  )
  assert.equal(spHitsAgree(0, 50), false, 'no ray then')
  assert.equal(spHitsAgree(50, 0), false, 'no ray now')
  assert.equal(
    spHitsAgree(0, 1),
    false,
    'no ray then, the nearest hit now: a step of the code, but no hit',
  )
  assert.equal(spHitsAgree(0, 0), true)
})

test('the history of a moving texel is the mean of the probes on its plane whose hit lay as far, as young as the youngest of them', () => {
  // The probes (1, 1) to (2, 2) round the point: (2, 2) off its plane, (2, 1) its hit at another distance, (1, 2) no history of it.
  const words: Record<string, number[]> = {
    '1,1': [100, 5],
    '2,1': [140, 3],
    '1,2': [100, 0],
    '2,2': [100, 2],
  }
  const historyInfo = {},
    historyRadiance = {}
  const { spMovingHistory } = shaderRun<{
    spMovingHistory: (probe: object, pixel: number[], t: number[], code: number) => History
  }>(program, ['spMovingHistory'], {
    sp: { grid: [4, 4, 4, 0], mode: [0, 0, 0, 0], size: [64, 64, 16, 0], screen: [0, 10, 0, 0] },
    reflectionView: {
      radianceViewProj: builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
      radiance: [64, 64, 0, 0],
    },
    historyInfo,
    historyRadiance,
    spMotionOf: () => ({ ndc: [0, 0], speed: 0 }),
    stillPast: () => [0, 0],
    spTileJitter: () => [0, 0],
    textureLoad: (texture: object, at: number[]) => {
      if (texture === historyInfo) return [0, 0, at[0] === 2 && at[1] === 2 ? 0.6 : 0.5, 1]
      const probe = at.map((x) => Math.floor(x / 8))
      const [code, images] = words[String(probe)]!
      return [probe[0], probe[1], 0, code! * 8 + images!]
    },
  })
  const kept = spMovingHistory({ P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }, [0, 0], [0, 0], 100)
  assert.equal(kept.found, 1, 'the one on its plane whose hit lay as far, with a history')
  assert.equal(kept.held, 5)
  assert.deepEqual(kept.radiance, [1, 1, 0])
  // Its hit at the other one's distance: that one alone.
  const other = spMovingHistory({ P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }, [0, 0], [0, 0], 140)
  assert.deepEqual([other.found, other.held, ...other.radiance], [1, 3, 2, 1, 0])
})

test('a probe whose point stood off the last image, or behind its eye, reads no history: the setting’s or the moving probes’', () => {
  /** Both readers of a point the last image's motion puts at `ndc`, its projection's `w` sign `w`: every probe round it on its plane, with a
   *  history whose hit agrees. */
  const read = (ndc: number[], w = 1) => {
    const historyInfo = {}
    const run = shaderRun<{
      spHistoryRadiance: (probe: object, pixel: number[], t: number[]) => History
      spMovingHistory: (probe: object, pixel: number[], t: number[], code: number) => History
    }>(program, ['spHistoryRadiance', 'spMovingHistory'], {
      sp: { grid: [4, 4, 4, 0], mode: [0, 0, 0, 0], size: [64, 64, 16, 0], screen: [0, 10, 0, 0] },
      reflectionView: {
        radianceViewProj: builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, w),
        radiance: [64, 64, 0, 0],
      },
      historyInfo,
      historyRadiance: {},
      spMotionOf: () => ({ ndc, speed: 0 }),
      stillPast: () => [0, 0],
      spTileJitter: () => [0, 0],
      textureLoad: (texture: object) =>
        texture === historyInfo ? [0, 0, 0.5, 1] : [1, 1, 1, 100 * 8 + 3],
    })
    const probe = { P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }
    return [
      run.spHistoryRadiance(probe, [0, 0], [0, 0]).found,
      run.spMovingHistory(probe, [0, 0], [0, 0], 100).found,
    ]
  }
  assert.deepEqual(read([0, 0]), [4, 4], 'on the image: the four round it')
  assert.deepEqual(read([2, 0]), [0, 0], 'past its right edge')
  assert.deepEqual(read([-2, 0]), [0, 0], 'past its left edge')
  assert.deepEqual(read([0, 0], -1), [0, 0], 'behind its eye')
})
