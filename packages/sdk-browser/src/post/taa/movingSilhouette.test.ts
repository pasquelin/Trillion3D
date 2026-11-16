// A moving silhouette's history update keeps the edge's coverage and holds a far surface's colour
// carried past it to what a straight edge allows (#1598, `boxedTowardCentre`, `resolveWgsl.ts`). An
// edge dark on light and light on dark at once (red, green), its mover on the left, upright, a
// quarter of a render pixel aslant a row and one each way, at a history twice the render's side under
// the 37 phases of the jitter, a phase moving it 1, 5 or 25 render pixels an image toward its far
// surface or away in turn, the kernel moving its far neighbour or not; the words as the velocity stage
// writes them (a far texel beside a mover's marked: the mover's motion, its edge none), the vectors
// exact. The update runs in JavaScript from the shipped text, its history's clamp recorded
// (`heldToBox`). On every pixel whose kernel centre samples the mover and some sample not:
// - a history of the edge's coverage (the area of the pixel past where the edge stood the image
//   before, brought along the motion) lies in its box: none is clipped;
// - the share of the far surface the box lets a history keep is no less than the most a straight
//   edge between the mover's and the marked samples leaves the pixel (the edge turned a 1440th of a
//   turn at a time), none where no such edge reaches it — a far colour carried there clipped at once
//   —, and no more but beside a corner and a far sample of the mover's (`diagonalBound`).
// Mutants in `resolveWgsl.ts`, each red here: `boxedTowardCentre` returning `labels` (the rule as it
// was): coverage clipped; `if(any(labels>vec4f(0.0)))` as `if(false)` (the plain five), the far share
// `0.5-toward` as `0.5+toward`, the corner's share as `max(alone.x,alone.y)`, the diagonal's bound
// skipped (`if(cornerX||cornerY)` as `if(false)`): a far colour kept past the most an edge allows;
// `near` as `alone` (both near samples' triangle dropped): a slanted edge's coverage clipped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendAll, maxOf } from '../../../../math/src/sequence/lists.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { REPROJECT_BITS } from './reprojectWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { reprojectionWord, type Texel } from './stillView.fixture.ts'

type Vec = readonly number[]

/** The render grid, the history twice its side, the history pixels a render pixel, the phases. */
const RENDER = [64, 4] as const,
  HISTORY = [128, 8] as const
const RATIO = HISTORY[0] / RENDER[0]
const PHASES = upscalePhases(RENDER[0], HISTORY[0])
const LAWS = historySampleLaws(1)
/** The mover's colour and the far surface's: the mover darker in red, lighter in green. */
const NEAR = [0.1, 0.7, 0.3, 1],
  FAR = [0.7, 0.1, 0.3, 1]
/** Render pixels an image, and render pixels the edge moves right a render row down. */
const SPEEDS = [1, 5, 25],
  SLANTS = [0, 0.25, 1, -1]
/** Where the edge crosses the grid's middle row, in render pixels: the mover lies left of it. */
const EDGE = [32.3, 2] as const
/** The render rows the kernel centres of the pixels looked at lie in: their samples in the grid. */
const ROWS = [1, 2]

type Update = { resolve: (wg: number[], lane: number) => void; lanePixel: (t: number) => number[] }
/** A history read by its filter (`sample`) and at a texel (`load`, a still pixel's own, `historyAt`). */
type Sampled = { sample: (uv: Vec) => number[]; load: (p: Vec) => number[] }

const SHIPPED = wgslSource(taaResolveShader())
const CLAMP = 'let clamped=clamp(past.color,lo,hi);'
/** The update, its history's clamp recorded (`heldToBox`), the same values. */
const PROBED = SHIPPED.replace(CLAMP, 'let clamped=heldToBox(past.color,lo,hi);')
const { lanePixel } = shaderRun<Update>(SHIPPED, ['lanePixel'], {})
/** The lane of each place of a workgroup's tile of 8 × 8. */
const LANES: number[] = []
for (let t = 0; t < 64; t++) {
  const [x, y] = lanePixel(t)
  LANES[y * 8 + x] = t
}

/** The share of a square `side` wide centred at `p` past the line `n·x = c` (`n` of unit length):
 *  the chance the sum of two uniforms, `|n.x|·side/2` and `|n.y|·side/2` either way, passes
 *  `c − n·p` — the integral of a saturated ramp, `ramp` its primitive. */
function areaBeyond(p: Vec, side: number, n: Vec, c: number) {
  const half = [Math.abs(n[0]), Math.abs(n[1])].map((v) => (v * side) / 2)
  const wide = Math.max(half[0], half[1]),
    narrow = Math.min(half[0], half[1])
  const past = n[0] * p[0] + n[1] * p[1] - c
  if (narrow < 1e-12) return saturate((wide + past) / (2 * wide))
  const ramp = (t: number) => (t <= 0 ? 0 : t <= 1 ? (t * t) / 2 : t - 0.5)
  const at = (s: number) => ramp((wide + past + s) / (2 * wide))
  return (wide / narrow) * (at(narrow) - at(-narrow))
}

/** The most of a pixel — a square a history pixel wide, its centre `p` render pixels off the kernel's
 *  centre sample — a straight edge leaves the far surface, the samples at `mover` (the centre among
 *  them) showing the mover and those at `far` the far surface: the edge turned a 1440th of a turn at
 *  a time, pushed against the mover's samples; and how far past it the pixel's farthest corner lies
 *  at most, below zero where no such edge reaches the pixel. */
function mostReach(p: Vec, mover: Vec[], far: Vec[]) {
  const side = 1 / RATIO
  let most = 0,
    reach = -Infinity
  for (let t = 0; t < 1440; t++) {
    const n = [Math.cos((t * Math.PI) / 720), Math.sin((t * Math.PI) / 720)]
    const along = (d: Vec) => n[0] * d[0] + n[1] * d[1]
    const c = maxOf(mover.map(along))
    if (far.some((d) => along(d) <= c)) continue
    reach = Math.max(reach, along(p) + ((Math.abs(n[0]) + Math.abs(n[1])) * side) / 2 - c)
    most = Math.max(most, areaBeyond(p, side, n, c))
  }
  return { most, reach }
}

/** A sample of a pixel's kernel: its offset from the centre texel, and what it shows — the mover,
 *  the far surface marked as beside it (its motion the mover's), or the far surface unmarked. */
type Tap = { d: Vec; shows: 'mover' | 'marked' | 'unmarked' }
/** A pixel the update runs: its place off its centre sample, its kernel as `kernelText` places it
 *  (`cornerX`, `cornerY` where a corner stands for an axis' far sample), and where it is. */
type Ran = { ko: Vec; taps: Tap[]; cornerX: boolean; cornerY: boolean; where: string }
/** And the history it read and the box it held it to. */
type Held = Ran & { past: Texel; lo: Texel; hi: Texel }

/** The pass's uniform of image `n` (its jitter `jx`, `jy`), the kernel moving its far neighbour or
 *  not, surfaces moving apart; every other field none. */
const viewOf = (n: number, jx: number, jy: number, movesFar: boolean) =>
  new Proxy<Record<string, number[]>>(
    {
      viewport: [HISTORY[0], HISTORY[1], 1 / HISTORY[0], 1 / HISTORY[1]],
      render: [RENDER[0], RENDER[1], 1 / RENDER[0], 1 / RENDER[1]],
      jitter: [jx, jy, n, n % 8],
      draws: [n, 0, 0, 0],
      history: [LAWS.samples, LAWS.hysteresis, LAWS.rejectedDrop, LAWS.movingDrop],
      fraction: [LAWS.speedInverse, 1, 0, 0],
      shadingStep: [1, 1, RENDER[0], RENDER[1]],
      preExposure: [1, 1, 0, 0],
      quality: [0, 0, movesFar ? 1 : 0, 0],
      layers: [0, 0, 1, 0],
    },
    { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
  )

/** The history read at `uv` from its pixels `pixel`, bilinear as the sampler reads a tap. */
function bilinear(uv: Vec, pixel: (i: number, j: number) => number[]) {
  const [x, y] = [uv[0] * HISTORY[0] - 0.5, uv[1] * HISTORY[1] - 0.5]
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [fx, fy] = [x - i, y - j]
  const at = (a: number, b: number) =>
    pixel(Math.min(Math.max(a, 0), HISTORY[0] - 1), Math.min(Math.max(b, 0), HISTORY[1] - 1))
  const across = (l: number[], r: number[]) => l.map((v, k) => v * (1 - fx) + r[k] * fx)
  const [top, bottom] = [across(at(i, j), at(i + 1, j)), across(at(i, j + 1), at(i + 1, j + 1))]
  return top.map((v, k) => v * (1 - fy) + bottom[k] * fy)
}

/** Image `n` of the edge at `slant`, the kernel moving its far neighbour or not, from the history
 *  of its coverage the image before: each pixel the update ran, with the box it held its history to. */
function image(n: number, slant: number, movesFar: boolean): Held[] {
  const speed = SPEEDS[n % SPEEDS.length],
    toward = n % 2 ? -1 : 1
  const [jx, jy] = taaJitter(n, new Float64Array(2), PHASES)
  const inGrid = (c: Vec) => c.map((v, a) => Math.min(Math.max(v, 0), RENDER[a] - 1))
  /** Whether texel `c` samples the mover, the edge `shift` render pixels right of where it stands. */
  const mover = (c: Vec, shift = 0) => {
    const [x, y] = inGrid(c)
    return x + 0.5 - jx < EDGE[0] + shift + slant * (y + 0.5 + jy - EDGE[1])
  }
  // A far texel beside a mover's on an axis takes its motion (`nearestSurface`).
  const marked = (c: Vec) =>
    !mover(c) && [-1, 1].some((s) => mover([c[0] + s, c[1]]) || mover([c[0], c[1] + s]))
  const shows = (c: Vec) => (mover(c) ? 'mover' : marked(c) ? 'marked' : 'unmarked')
  const uncovered = (c: Vec) => (mover(c, -toward * speed) ? REPROJECT_BITS.disoccluded : 0)
  const word = (c: Vec) =>
    mover(c)
      ? reprojectionWord(1)
      : marked(c)
        ? reprojectionWord(0, REPROJECT_BITS.nearer)
        : reprojectionWord(1, uncovered(c))
  // The mover's vector, in device units; a still texel's none.
  const moving = [(2 * toward * speed) / RENDER[0], 0]
  // The history: each pixel the area of it past where the edge stood the image before.
  const line = Math.hypot(1, slant)
  const stood = (EDGE[0] - toward * speed - slant * EDGE[1]) / line
  const pastPixel = (i: number, j: number) => {
    const p = [(i + 0.5) / RATIO, (j + 0.5) / RATIO]
    const share = areaBeyond(p, 1 / RATIO, [1 / line, -slant / line], stood)
    return NEAR.map((v, c) => v + share * (FAR[c] - v))
  }
  const history: Sampled = {
    sample: (uv) => bilinear(uv, pastPixel),
    load: ([i, j]) => pastPixel(i, j),
  }
  const whole: Sampled = { sample: () => [1, 0, 0, 0], load: () => [1, 0, 0, 0] }
  const out = { size: [...HISTORY] }
  const held: Held[] = []
  let ran: Ran
  const { resolve } = shaderRun<Update>(PROBED, ['resolve'], {
    view: viewOf(n, jx, jy, movesFar),
    history,
    validityHistory: whole,
    historyResurrected: history,
    validityResurrected: whole,
    historySampler: {},
    historyOut: out,
    validityOut: out,
    viewOut: out,
    sceneWordAt: word,
    sceneColorAt: (c: Vec) => [...(mover(c) ? NEAR : FAR)],
    vectors: { load: (c: Vec) => [mover(c) || marked(c) ? 1 : 0, 0, 0, 0] },
    decodeVector: (w: number) => (w ? [...moving] : [0, 0]),
    analysisAt: () => [1, 0, 0, 0],
    heldToBox: (past: Texel, lo: Texel, hi: Texel) => {
      held.push({ ...ran, past: [...past], lo: [...lo], hi: [...hi] })
      return past.map((v, c) => Math.min(Math.max(v, lo[c]), hi[c]))
    },
    textureSampleLevel: (t: Sampled, _sampler: unknown, uv: Vec) => t.sample(uv),
    textureStore: () => {},
  })
  // Each pixel whose kernel centre, in the rows looked at, samples the mover and some sample not.
  for (let j = 0; j < HISTORY[1]; j++) {
    const middle = EDGE[0] + slant * ((j + 0.5) / RATIO - EDGE[1])
    for (let i = Math.floor((middle - 3) * RATIO); i <= (middle + 3) * RATIO; i++) {
      // The pixel in the jittered grid as the update places it (`updateHeadText`).
      const ppco = [
        (i + 0.5) * (1 / HISTORY[0]) * RENDER[0] + jx,
        (j + 0.5) * (1 / HISTORY[1]) * RENDER[1] + -jy,
      ]
      const k = ppco.map(Math.floor)
      const ko = ppco.map((v, a) => v - (k[a] + 0.5))
      const [sx, sy] = ko.map((o) => (o < 0 ? -1 : 1))
      const [cornerX, cornerY] = ko.map((o) => movesFar && Math.abs(o) >= 0.25)
      const farOnes = [cornerX ? [sx, sy] : [-sx, 0], cornerY ? [sx, sy] : [0, -sy]]
      const taps = [[0, 0], [sx, 0], [0, sy], ...farOnes].map((o) => {
        const texel = inGrid([k[0] + o[0], k[1] + o[1]])
        return { d: [texel[0] - k[0], texel[1] - k[1]], shows: shows(texel) } satisfies Tap
      })
      if (!ROWS.includes(k[1]) || !mover(k) || taps.every((t) => t.shows === 'mover')) continue
      const where = `slant ${slant}, ${movesFar ? 'corners' : 'plus'}, phase ${n}, pixel ${i},${j}`
      ran = { ko, taps, cornerX, cornerY, where }
      resolve([i >> 3, j >> 3, 0], LANES[(j & 7) * 8 + (i & 7)])
    }
  }
  return held
}

/** Every pixel the update ran, over the slants, both kernels and the phases, worked out once. */
let ranAll: Held[] | undefined
function allHeld() {
  if (ranAll) return ranAll
  ranAll = []
  for (const slant of SLANTS)
    for (const movesFar of [true, false])
      for (let n = 0; n < PHASES; n++) appendAll(ranAll, image(n, slant, movesFar))
  return ranAll
}

test("a moving silhouette's coverage, brought along its motion, is never clipped", () => {
  assert.notEqual(PROBED, SHIPPED, 'the clamp recorded is the shipped text')
  const all = allHeld()
  assert.ok(all.length > 1000, `${all.length} pixels`)
  for (const { past, lo, hi, where } of all)
    for (const c of [0, 1, 2])
      assert.ok(
        lo[c] - 1e-12 <= past[c] && past[c] <= hi[c] + 1e-12,
        `${where}, channel ${c}: ${past[c]} out of ${lo[c]} to ${hi[c]}`,
      )
})

/** The share of the far surface a pixel's box lets its history keep: its bound toward the far
 *  colour, in red where the mover is darker and in green where it is lighter, which agree. */
function reachOf({ lo, hi, where }: Held) {
  const red = (hi[0] - NEAR[0]) / (FAR[0] - NEAR[0]),
    green = (lo[1] - NEAR[1]) / (FAR[1] - NEAR[1])
  assert.ok(Math.abs(red - green) < 1e-9, `${where}: red ${red}, green ${green}`)
  return red
}

/** Whether the derivation bounds the pixel by the diagonal through its centre and corner samples
 *  rather than by the edge through its corner and far samples: a near sample alone showing the far
 *  surface beside a corner and a far sample of the mover's. */
function diagonalBound({ taps, cornerX, cornerY }: Held) {
  const [, x, y, third, fourth] = taps.map((t) => t.shows !== 'mover')
  const alone = !third && !fourth
  return alone && ((cornerX && !cornerY && x && !y) || (cornerY && !cornerX && y && !x))
}

test('a far colour carried into the mover is held to what a straight edge allows, at once where none reaches', () => {
  // Where no edge reaches the pixel: its kernel with a corner (the corner alone the far surface's),
  // and without (a far neighbour alone, half a history pixel or more past the centre sample).
  const none = [0, 0]
  let partly = 0
  for (const held of allHeld()) {
    if (held.taps.some((t) => t.shows === 'unmarked')) continue
    const of = (shows: Tap['shows']) => held.taps.filter((t) => t.shows === shows).map((t) => t.d)
    const reach = reachOf(held),
      edge = mostReach(held.ko, of('mover'), of('marked'))
    assert.ok(reach >= edge.most - 1e-6, `${held.where}: ${reach} under ${edge.most}`)
    if (edge.reach < -0.01) {
      assert.ok(reach < 1e-9, `${held.where}: ${reach} where no edge reaches`)
      none[held.cornerX || held.cornerY ? 0 : 1]++
    }
    if (!diagonalBound(held))
      assert.ok(reach <= edge.most + 0.015, `${held.where}: ${reach} over ${edge.most}`)
    if (edge.most > 0.05 && edge.most < 0.95) partly++
  }
  assert.ok(none.every((count) => count > 0) && partly > 0, `none ${none}, partly ${partly}`)
})
