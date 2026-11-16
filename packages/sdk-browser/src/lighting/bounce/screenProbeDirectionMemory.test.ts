// The memory of the screen probes' light, by direction (#1598, `probeFilterWgsl.ts` run in JavaScript by `shaderRun`): a still probe's
// direction a mover met this image shows this image's light alone, the direction a mover left shows its still light again the next image,
// and a direction no mover touches averages as many images as a pixel's history did, whatever passes elsewhere. The column's code is the
// wall's, as a marched ray's end is its reach: the mark alone tells it. A still wall whose rays land anew each image, their nearest hits
// ranging from image to image, keeps every direction's history to the longest, and its read settles under the law's bound.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'

const GATHER = 8
/** The images a still direction accumulates (`screenProbeMaxFramesAccumulated`, `sp.counts.x`). */
const LONGEST = 10
const program = probeFilterShader(GATHER, [4, 2])
/** The code of the wall's and of the column's hits alike, the history's word of it, and the column's light. */
const CODE = 40
const HIT = (CODE / 2) * 16
const COLUMN = [0.1, 0.1, 0.6]
/** The wall's still light along texel `t`. */
const still = (t: number[]) => [0.5 + 0.01 * t[0]!, 0.4, 0.3 + 0.01 * t[1]!]
/** The parameters of an image whose history is read, the light kept unrounded. */
const PARAMS = {
  grid: [1, 1, 1, 0],
  mode: [0, 0, F.temporal | F.exactLight, 0],
  counts: [LONGEST, 1, 0, 0],
}

type Texel = number[]
type Texels = Map<string, Texel>

/** How an image of the filter is drawn: the probe's surface's speed (none: still), where its point stood in the last image (in tiles
 *  from its own: there unless named), the longest history and the grid of the last image's probes (the probe's own alone unless named:
 *  the others hold no history). */
type Draw = { speed?: number; at?: number[]; longest?: number; grid?: number[] }

/** One image of the temporal filter of the probes over every texel of a wall probe drawn as `draw` says, `fresh` the composite's texel
 *  at each and `history` the last image's words of the probe: what it writes. */
function image(fresh: (t: number[]) => Texel, history: Texels, draw: Draw = {}) {
  const { speed = 0, at = [0, 0], longest = LONGEST, grid = PARAMS.grid } = draw
  const composite = {},
    historyRadiance = {},
    historyInfo = {},
    filtered = {},
    historyOut = {}
  const probe = { P: [0, 0, 0.5], depth: 1, N: [0, 0, 1], speed, foliage: false, hair: false }
  const out = { filtered: new Map() as Texels, history: new Map() as Texels }
  const { probeFilter } = shaderRun<{ probeFilter: (id: number[]) => void }>(
    program,
    ['probeFilter'],
    {
      sp: { ...PARAMS, grid, counts: [longest, 1, 0, 0] },
      probePixels: [0],
      composite,
      historyRadiance,
      historyInfo,
      filtered,
      historyOut,
      spProbeOrDead: () => probe,
      spHistoryTile: () => [...at, 1],
      spTargetDither: () => 0.5,
      textureLoad: (texture: object, at: number[]) => {
        if (texture === composite) return fresh(at)
        if (texture === historyInfo) return [0, 0, 0.5, 1]
        return history.get(String(at)) ?? [0, 0, 0, 0]
      },
      textureStore: (texture: object, at: number[], value: Texel) =>
        void (texture === filtered ? out.filtered : out.history).set(String(at), value),
    },
  )
  for (let y = 0; y < GATHER; y++) {
    for (let x = 0; x < GATHER; x++) probeFilter([x, y, 0])
  }
  return out
}

/** A draw of [0, 1) a call, the same for the same seed (`Math.imul`: no double past 2^53). */
function draws(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** Whether the column covers texel `t` at image `k`: the rows under four, the columns whose middle lies in its two texels' width, its
 *  left edge `step` texels further each image from two texels left of the probe's first. */
const covers = (t: number[], k: number, step: number) =>
  t[1]! < 4 && t[0]! + 0.5 >= -2 + k * step && t[0]! + 0.5 < k * step

/** The wall probe over the column's crossing at `step` texels an image (none where `step` is none) for `images` images, each ray of the
 *  wall drawn with a deviation of `deviation` a channel: what the filter showed at each image. */
function crossing(step: number, images: number, deviation = 0) {
  const draw = draws(7)
  let history: Texels = new Map()
  const shown: Texels[] = []
  for (let k = 0; k < images; k++) {
    const fresh: Texels = new Map()
    for (let y = 0; y < GATHER; y++) {
      for (let x = 0; x < GATHER; x++) {
        const t = [x, y]
        const noise = still(t).map((c) => c + deviation * Math.sqrt(12) * (draw() - 0.5))
        fresh.set(String(t), step && covers(t, k, step) ? [...COLUMN, -CODE] : [...noise, CODE])
      }
    }
    const written = image((t) => fresh.get(String(t))!, history)
    history = written.history
    shown.push(written.filtered)
  }
  return shown
}

/** What the crossing at `step` texels an image showed of the directions the column covered and of those it had just left. */
function coveredAndLeft(step: number) {
  const images = Math.ceil(12 / step)
  const shown = crossing(step, images)
  const covered: string[] = [],
    left: string[] = []
  for (let k = 1; k < images; k++) {
    for (let y = 0; y < GATHER; y++) {
      for (let x = 0; x < GATHER; x++) {
        const t = [x, y]
        const light = shown[k]!.get(String(t))!.slice(0, 3)
        const at = `image ${k}, texel ${t}`
        if (covers(t, k, step)) covered.push(`${at}: ${light}`, `${at}: ${COLUMN}`)
        else if (covers(t, k - 1, step)) left.push(`${at}: ${light}`, `${at}: ${still(t)}`)
      }
    }
  }
  return { covered, left }
}

for (const [speed, step] of [
  ['3 cm', 0.15],
  ['18 cm', 0.9],
] as const)
  test(`a column sliding ${speed} an image: a direction it covers shows its light alone, one it left the still light the next image`, () => {
    const { covered, left } = coveredAndLeft(step)
    assert.ok(covered.length > 40 && left.length > 20, `${covered.length / 2}, ${left.length / 2}`)
    for (let at = 0; at < covered.length; at += 2)
      assert.equal(covered[at], covered[at + 1], 'the column’s light, none kept')
    for (let at = 0; at < left.length; at += 2)
      assert.equal(left[at], left[at + 1], 'the still light again')
  })

test('a direction no mover touches averages as many images as a pixel’s history did, the column passing elsewhere changing none of it', () => {
  const deviation = 0.02
  const images = 400
  const crossed = crossing(0.15, images, deviation)
  const alone = crossing(0, images, deviation)
  const deviations: number[] = []
  for (let k = 3 * LONGEST; k < images; k++) {
    for (let y = 4; y < GATHER; y++) {
      for (let x = 0; x < GATHER; x++) {
        const key = String([x, y])
        const filtered = crossed[k]!.get(key)!
        assert.deepEqual(filtered, alone[k]!.get(key), `image ${k}, texel ${key}: bit for bit`)
        deviations.push(filtered[1]! - 0.4)
      }
    }
  }
  const mean = deviations.reduce((a, b) => a + b, 0) / deviations.length
  const variance = deviations.reduce((a, b) => a + (b - mean) ** 2, 0) / deviations.length
  // The engine's law over `LONGEST` images, a share a of the new: a / (2 − a) of one ray's variance.
  const share = 1 / LONGEST
  const expected = (deviation * deviation * share) / (2 - share)
  assert.ok(Math.abs(mean) < 0.003, `the still light's mean (${mean})`)
  assert.ok(variance > 0.8 * expected && variance < 1.25 * expected, `${variance} for ${expected}`)
})

test('a probe on a mover keeps no mark: its directions follow their hits alone, seven images at most', () => {
  const held = (images: number): Texels => new Map([['0,0', [0, 0, 0, HIT + images]]])
  const moving = (images: number) =>
    image(() => [1, 1, 1, -CODE], held(images), { speed: 0.03 }).history.get('0,0')!
  const word = moving(6)
  assert.ok(word[3]! > 0, 'no mark')
  assert.equal(word[3]! & 15, 7, 'seven images')
  assert.ok(Math.abs(word[0]! - 1 / 7) < 1e-12, 'the new light at a seventh')
  assert.equal(moving(7)[3]! & 15, 7, 'held to seven')
})

test('a texel no ray fell in keeps its history’s hit and mixes its none in; with no history it knows nothing', () => {
  const none = (history: Texels) => image(() => [0, 0, 0, 0], history)
  const kept = none(new Map([['0,0', [0.6, 0.6, 0.6, HIT + 3]]]))
  const [r, g, b, code] = kept.filtered.get('0,0')!
  assert.ok(
    [r, g, b].every((c) => Math.abs(c! - 0.45) < 1e-12) && code === CODE,
    `a quarter of none, the hit kept: ${[r, g, b, code]}`,
  )
  assert.equal(kept.history.get('0,0')![3], HIT + 4)
  const empty = none(new Map())
  assert.deepEqual(empty.filtered.get('0,0'), [0, 0, 0, 0], 'no code: the spatial filter fills it')
  assert.equal(empty.history.get('0,0')![3], 0, 'no image')
})

/** A hit's code on a byte, the farther the higher, as `spHitCode` orders them. */
const codeOf = (distance: number) => Math.round(Math.sqrt(distance / 655.04) * 254 + 1)

/** A still wall probe seen `images` images under a longest history of `longest`, each image's composite drawn as the engine's: of the
 *  four rays round a texel each lands in it at a quarter (`spCompositeRay`'s noise), their light summed, the nearest of their hits on a
 *  wall seen aslant, 2 to 6 m, its code; none where none landed. `at(k)` is where the probe stood the image before, in tiles, among
 *  the last image's probes `grid` (the others holding none). What each image's history holds of every direction (its images' code)
 *  and the green of every direction's read. */
function stillWall(
  images: number,
  longest: number,
  at: (k: number) => number[] = () => [0, 0],
  grid = PARAMS.grid,
) {
  const draw = draws(11)
  let history: Texels = new Map()
  const held: number[][] = []
  const read: number[][] = []
  for (let k = 0; k < images; k++) {
    const fresh: Texels = new Map()
    for (let t = 0; t < GATHER * GATHER; t++) {
      let landed = 0,
        nearest = Infinity
      for (let ray = 0; ray < 4; ray++) {
        const distance = 2 + 4 * draw()
        if (draw() >= 0.25) continue
        landed++
        nearest = Math.min(nearest, distance)
      }
      const light = [0.5 * landed, 0.4 * landed, 0.3 * landed, landed ? codeOf(nearest) : 0]
      fresh.set(String([t % GATHER, Math.floor(t / GATHER)]), light)
    }
    const written = image((t) => fresh.get(String(t))!, history, { at: at(k), longest, grid })
    history = written.history
    held.push([...history.values()].map((word) => word[3]! & 15))
    read.push([...written.filtered.values()].map((texel) => texel[1]!))
  }
  return { held, read }
}

/** The relative deviation about `mean` of every direction's read from image `from` on. */
const deviationOf = (read: readonly number[][], from: number, mean: number) => {
  const values = read.slice(from).flat()
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) / mean
}

/** One image's texel deviates by 0.87 of its light (four rays at a quarter); a history of the longest's images by the root of
 *  a / (2 − a) of that, a its share: the bound, a quarter over it. */
const settledBound = (longest: number) => 1.25 * 0.87 * Math.sqrt(1 / longest / (2 - 1 / longest))

for (const longest of [10, 40])
  test(`a still probe over a still wall, its rays drawn anew each image: every direction climbs to the longest (${longest}), its read settles`, () => {
    const { held, read } = stillWall(4 * longest + 40, longest)
    // From fifteen images past the longest's on, every direction holds the longest: the last code.
    for (let k = Math.min(longest, 15) + 15; k < held.length; k++)
      assert.ok(
        held[k]!.every((code) => code === 15),
        `image ${k}: ${minOf(held[k]!)} to ${maxOf(held[k]!)}`,
      )
    const deviation = deviationOf(read, 3 * longest, 0.4)
    assert.ok(deviation < settledBound(longest), `${deviation} over ${settledBound(longest)}`)
  })

// The jitter is taken out of where a still probe stood (`spHistoryTile`); were it not, the place falls a sub-pixel off the probe's
// own each image, sharing its weight with the neighbours of a grid of two by two that hold none.
test('the same probe under the smoothing’s jitter, its place a sub-pixel off its own each image: the same memory, the same read', () => {
  /** The Halton point of base `base` the smoothing's jitter takes at image `k`. */
  const halton = (k: number, base: number) => {
    let f = 1,
      r = 0
    for (let i = k + 1; i > 0; i = Math.floor(i / base)) {
      f /= base
      r += f * (i % base)
    }
    return r
  }
  // Less a half, in tiles of 16 pixels.
  const jitter = (k: number) => [(halton(k, 2) - 0.5) / 16, (halton(k, 3) - 0.5) / 16]
  const jittered = stillWall(80, LONGEST, jitter, [2, 2, 1, 0])
  const still = stillWall(80, LONGEST)
  for (let k = 25; k < 80; k++) assert.deepEqual(jittered.held[k], still.held[k], `image ${k}`)
  const deviation = deviationOf(jittered.read, 3 * LONGEST, 0.4)
  assert.ok(deviation < settledBound(LONGEST), `${deviation}`)
})

// The light and the images a direction's history holds are those of the last image's probes that hold one there, weighed among
// them alone (`spDirectionHistory`): where the others round its point hold none — off its plane, or no ray of theirs ever fell in
// that direction —, their shares left out sum under one, and the history is still the mean of those that hold it, not its share.
test('a direction amid four of the last image’s probes, one or two of them holding its history, climbs as on a probe that holds it', () => {
  const fresh = () => [0.2, 0.2, 0.2, CODE]
  /** The history the filter writes of texel (0, 0), the probe's point standing at `at` among the last image's two by two probes,
   *  those of `held` holding one there. */
  const written = (held: Texels, at: number[]) =>
    image(fresh, held, { at, grid: [2, 2, 1, 0] }).history.get('0,0')!
  const six: Texels = new Map([['0,0', [0.6, 0.6, 0.6, HIT + 6]]])
  const on = written(six, [0, 0])
  assert.equal(on[3]! & 15, 7, 'six images and this one')
  assert.ok(Math.abs(on[1]! - (0.6 + (0.2 - 0.6) / 7)) < 1e-12, 'the new light at a seventh')
  // Amid the four, the probe that holds it weighs a quarter, the three others hold none at that texel.
  assert.deepEqual(written(six, [0.5, 0.5]), on, 'one of four, holding six')
  // Two of the four, (0, 0) and (1, 1), holding four and eight images of the same light: their mean.
  const two: Texels = new Map([
    ['0,0', [0.6, 0.6, 0.6, HIT + 4]],
    ['8,8', [0.6, 0.6, 0.6, HIT + 8]],
  ])
  assert.deepEqual(written(two, [0.5, 0.5]), on, 'two of four, holding four and eight')
})
