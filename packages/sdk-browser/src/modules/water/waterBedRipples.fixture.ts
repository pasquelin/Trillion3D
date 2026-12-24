// What `waterBedRipples.test.ts` draws: stones on a bed, bent aside by ripples that run, read by the water's shipped text and kept by a
// history at twice the image's side.
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'

export interface BedRipples {
  /** The ripples' height, a share of the proof's. */
  readonly height: number
  /** The bed read as the shading does, at the nearest texel whatever the ripples, or between four texels. */
  readonly read: 'shipped' | 'nearest' | 'four'
}

const [WIDTH, HEIGHT] = [96, 96]
/** The images drawn, and the last of them counted. */
const [IMAGES, COUNTED] = [36, 8]
/** The kernel's narrowness, the most images the history weighs, and the levels a dot stands off its neighbours by. */
const [NARROW, MOST, DOT_LEVELS] = [2.3, 8, 8]
const [PALE, DARK] = [148, 60]
/** The bent offset's waves: how far, along which way and how fast each runs, a phase an image. */
const WAVES = [
  [0.95, 0.12, 0.07, 0.05],
  [0.75, -0.09, 0.19, 0.11],
  [0.4, 0.33, 0.21, 0.2],
  [0.3, -0.27, 0.41, 0.26],
  [0.13, 0.75, -0.6, 0.33],
  [0.1, -0.55, -0.95, 0.4],
] as const

const halton = (index: number, base: number) => {
  let [share, sum] = [1, 0]
  for (let i = index; i > 0; i = Math.floor(i / base)) sum += (share /= base) * (i % base)
  return sum
}
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/** The bed's level at a place: a dark stone in each cell of 7 texels, turned its own way. */
function bedAt(x: number, y: number) {
  const [i, j] = [Math.floor(x / 7), Math.floor(y / 7)]
  const turn = (i * 12.9898 + j * 78.233) % 3.1
  const [u, v] = [x - (i + 0.5) * 7, y - (j + 0.5) * 7]
  const along = u * Math.cos(turn) + v * Math.sin(turn)
  const across = v * Math.cos(turn) - u * Math.sin(turn)
  return Math.abs(along) < 2.6 && Math.abs(across) < 1.7 ? DARK : PALE
}

/** How far ripples bend the ray at `x`, `y` of the image `n` aside, texels. */
function rippledAt(x: number, y: number, n: number, height: number) {
  let [right, down] = [0, 0]
  for (const [reach, across, along, pace] of WAVES) {
    const phase = across * x + along * y + pace * n
    right += height * reach * Math.sin(phase)
    down += height * reach * Math.cos(1.3 * phase)
  }
  return [right, down] as const
}
/** How much farther than its neighbour level water bends a texel, as in the proof's view: it draws the bed nearer. */
const LEVEL_SPREAD = -0.086

type Read = { color: number[]; place: number[] }
type Behind = { depth: number; weights: number[]; mask: number[] }
type Told = { uv: number[]; place: number[]; share: number }
/** An image's texel: its light, how far off it was read, and where it was the image before. */
interface Texel {
  readonly light: number
  readonly place: readonly number[]
  readonly motion: readonly number[]
}

/** The water's shipped reads over the scene's copy of the image whose jitter is `jitter()`. */
function shippedReads(jitter: () => readonly number[]) {
  const light = (x: number, y: number) => bedAt(x + 0.5 - jitter()[0]!, y + 0.5 - jitter()[1]!)
  return shaderRun<{
    waterBedColor: (uv: number[], behind: Behind, texel: Told, sole: number) => Read
    waterSole: (spread: number) => number
  }>(wgslProgram('', [WATER_COMMON_WGSL]), ['waterBedColor', 'waterSole'], {
    // A copy whose texel is its unit, so a place is its own.
    water: { scene: [1, 1, 1, 1] },
    waterColor: 'colour',
    waterPoint: null,
    textureLoad: (_: unknown, [x, y]: number[]) => [light(x!, y!), 0, 0, 1],
    textureGather: (channel: number, _: unknown, __: unknown, at: number[]) => {
      if (channel) return [0, 0, 0, 0]
      const [x, y] = at.map((v) => Math.floor(v - 0.5)) as [number, number]
      return [light(x, y + 1), light(x + 1, y + 1), light(x + 1, y), light(x, y)]
    },
  })
}

/** The image `n` of the water, read as `run` says. */
function drawnImage(
  run: BedRipples,
  n: number,
  jitter: readonly number[],
  reads: ReturnType<typeof shippedReads>,
) {
  const ripple = (i: number, j: number, at = n) =>
    rippledAt(i + 0.5 - jitter[0]!, j + 0.5 - jitter[1]!, at, run.height)
  return Array.from({ length: WIDTH * HEIGHT }, (_, t): Texel => {
    const [i, j] = [t % WIDTH, Math.floor(t / WIDTH)]
    const [right, down] = ripple(i, j)
    // The quad's derivatives, as the device takes them of the normal the ripples turn.
    const [beside, under] = [ripple(i ^ 1, j), ripple(i, j ^ 1)]
    const spread = Math.max(
      Math.hypot(beside[0] - right, beside[1] - down),
      Math.hypot(under[0] - right, under[1] - down),
    )
    const sole = { shipped: reads.waterSole(spread), nearest: 1, four: 0 }[run.read]
    const level = [i + 0.5 - jitter[0]!, j + 0.5 - jitter[1]!].map((v) => v * LEVEL_SPREAD)
    const uv = [i + 0.5 + level[0]! + right, j + 0.5 + level[1]! + down]
    const past = uv.map((v) => v - 0.5 - Math.floor(v - 0.5)) as [number, number]
    const ends = uv.map((v) => Math.floor(v) + 0.5)
    const weights = [
      (1 - past[0]) * past[1],
      past[0] * past[1],
      past[0] * (1 - past[1]),
      (1 - past[0]) * (1 - past[1]),
    ]
    const { color, place } = reads.waterBedColor(
      uv,
      { depth: 1, weights, mask: [1, 1, 1, 1] },
      // On a level bed the texel the ray ends in is as far off as its centre is.
      { uv: ends, place: ends.map((v, axis) => v - uv[axis]!), share: 1 },
      sole,
    )
    const before = ripple(i, j, n - 1)
    return { light: color[0]!, place, motion: [before[0] - right, before[1] - down] }
  })
}

/** The history: its levels and how many images each weighs. */
interface History {
  readonly light: Float64Array
  readonly weight: Float64Array
}

const [ACROSS, DOWN] = [2 * WIDTH, 2 * HEIGHT]
/** The share of each of four texels the Catmull-Rom curve weighs `t` past the second. */
const curve = (t: number) => [
  -0.5 * t + t * t - 0.5 * t ** 3,
  1 - 2.5 * t * t + 1.5 * t ** 3,
  0.5 * t + 2 * t * t - 1.5 * t ** 3,
  -0.5 * t * t + 0.5 * t ** 3,
]
/** The history `held` read at the display place `x`, `y`, a pixel's centre whole. */
function pastAt(held: History, x: number, y: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [across, down] = [curve(x - i), curve(y - j)]
  let light = 0
  for (let b = 0; b < 4; b++)
    for (let a = 0; a < 4; a++)
      light +=
        across[a]! *
        down[b]! *
        held.light[clamp(j + b - 1, 0, DOWN - 1) * ACROSS + clamp(i + a - 1, 0, ACROSS - 1)]!
  const near = clamp(Math.round(y), 0, DOWN - 1) * ACROSS + clamp(Math.round(x), 0, ACROSS - 1)
  return { light, weight: Math.min(held.weight[near]!, MOST) }
}

/** The history `held` with the image `image` in it, each sample where it was read, the past held to the colours about it. */
function kept(
  held: History | undefined,
  image: readonly Texel[],
  jitter: readonly number[],
): History {
  const next = { light: new Float64Array(ACROSS * DOWN), weight: new Float64Array(ACROSS * DOWN) }
  const texel = (i: number, j: number) =>
    image[clamp(j, 0, HEIGHT - 1) * WIDTH + clamp(i, 0, WIDTH - 1)]!
  for (let p = 0; p < ACROSS * DOWN; p++) {
    const [x, y] = [p % ACROSS, Math.floor(p / ACROSS)]
    const [px, py] = [(x + 0.5) / 2 + jitter[0]!, (y + 0.5) / 2 + jitter[1]!]
    const { place, motion } = texel(Math.floor(px), Math.floor(py))
    const [qx, qy] = [px - place[0]!, py - place[1]!]
    const [i, j] = [Math.floor(qx), Math.floor(qy)]
    const now = texel(i, j).light
    const weight = Math.exp(-4 * NARROW * ((qx - i - 0.5) ** 2 + (qy - j - 0.5) ** 2)) + 1e-3
    if (!held) {
      next.light[p] = now
      next.weight[p] = weight
      continue
    }
    let [least, most] = [now, now]
    for (let k = 0; k < 9; k++) {
      const { light } = texel(i + (k % 3) - 1, j + Math.floor(k / 3) - 1)
      least = Math.min(least, light)
      most = Math.max(most, light)
    }
    const past = pastAt(held, x - 2 * motion[0]!, y - 2 * motion[1]!)
    next.weight[p] = past.weight + weight
    next.light[p] = (clamp(past.light, least, most) * past.weight + now * weight) / next.weight[p]!
  }
  return next
}

/** The places of `light` that alternate at each of three pixels in turn, along either axis. */
function dotsIn(light: Float64Array) {
  let count = 0
  for (const step of [1, ACROSS])
    for (let y = 8; y < DOWN - 8; y++)
      for (let x = 8; x < ACROSS - 8; x++) {
        const at = y * ACROSS + x
        const [a, b, c] = [0, 1, 2].map((k) => {
          const q = at + k * step
          return (light[q]! - (light[q - step]! + light[q + step]!) / 2) * (k % 2 ? -1 : 1)
        }) as [number, number, number]
        if (Math.min(a, b, c) >= DOT_LEVELS || Math.max(a, b, c) <= -DOT_LEVELS) count++
      }
  return count
}

/** The dots an image of the bed shows, the mean of the last `COUNTED`. */
export function rippledBedDots(run: BedRipples) {
  let jitter: readonly number[] = [0, 0]
  const reads = shippedReads(() => jitter)
  let held: History | undefined
  let dots = 0
  for (let n = 0; n < IMAGES; n++) {
    jitter = [halton((n % 32) + 1, 2) - 0.5, halton((n % 32) + 1, 3) - 0.5]
    held = kept(held, drawnImage(run, n, jitter, reads), jitter)
    if (n >= IMAGES - COUNTED) dots += dotsIn(held.light) / COUNTED
  }
  return dots
}
