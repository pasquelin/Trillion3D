// The view probes round the van's face as the run reads them (`vanProbes.ts`, #1598): the window
// of tiles about the face pixel, each probe's block of words decoded — its record, its rays' light
// and ends, its gathered radiance, its marches —, the uniform probes' then the adaptive ones' the
// window's tiles list, and the face pixel's texels; `vanProbesLines.ts` says them. Pure: what it
// decodes is held by its test.
import { fromHalf } from '../../../packages/math/src/float/half.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { clampLowWins } from '../../../packages/math/src/scalar/reals.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'

/** The marches from each probe: along its normal, then four about it at each of 30°, 60° and 85°. */
export const PROBE_DIRECTIONS = 13
export const DIRECTION_NAMES = [
  'N',
  ...[30, 60, 85].flatMap((d) => [0, 1, 2, 3].map((k) => `${d}°${k}`)),
]
/** A march that met something nearer than this, centimetres, met the probe's own surface. */
export const NEAR_CM = 30
export const NONE = 0xffffffff
/** The index word of an adaptive probe's slot whose number lies past the atlas (`vanProbes.ts`). */
export const BEYOND = 0xfffffffe

/** What the kernel reads: the tiles (first column, first row, columns, rows); the rays and gather texels
 *  a side of a probe, the samples of a tile an adaptive probe may stand on, the marches; the face pixel
 *  and its integration cell; the image's size and its cells'. */
export interface ProbeWindow {
  tiles: [number, number, number, number]
  sizes: [number, number, number, number]
  pixel: [number, number, number, number]
  bounds: [number, number, number, number]
}

/** The words of a probe's block: its record (4), normal word, pixel, moving share and index; its rays'
 *  light and ends; its gathered texels (4 words each); its marches (hit, instance, weight, fade). */
export const blockWords = ({ sizes: [T, G] }: Pick<ProbeWindow, 'sizes'>) =>
  8 + 2 * T * T + 4 * G * G + 4 * PROBE_DIRECTIONS

/** The pixel of an image of `image` pixels a pixel of a canvas of `canvas` pixels lies on. */
export const imagePixel = (
  at: readonly number[],
  canvas: readonly number[],
  image: readonly number[],
) => [0, 1].map((k) => Math.min(Math.floor(((at[k] + 0.5) * image[k]) / canvas[k]), image[k] - 1))

/** The image's probes as the window reads them (`ViewProbeGeometry`). */
type Geometry = { width: number; height: number; tile: number; tilesX: number; tilesY: number } & {
  samplesX: number
  samplesY: number
}

/** Five columns and three rows of tiles about the tile of `pixel`, held in the grid, for an image
 *  of `g` whose probes trace `tracing` rays and gather `gather` texels a side, integrated one
 *  texel every `integrate` pixels a side. */
export function probeWindow(
  g: Geometry,
  sides: { tracing: number; gather: number },
  pixel: readonly number[],
  integrate: number,
): ProbeWindow {
  const [x, y] = pixel
  const held = (at: number, size: number, count: number) => clampLowWins(at, 0, size - count)
  const w = Math.min(5, g.tilesX),
    h = Math.min(3, g.tilesY)
  const tx = held(Math.floor(x / g.tile) - 2, g.tilesX, w),
    ty = held(Math.floor(y / g.tile) - 1, g.tilesY, h)
  const cells = [ceilDiv(g.width, integrate), ceilDiv(g.height, integrate)]
  return {
    tiles: [tx, ty, w, h],
    sizes: [sides.tracing, sides.gather, g.samplesX * g.samplesY, PROBE_DIRECTIONS],
    pixel: [x, y, Math.floor(x / integrate), Math.floor(y / integrate)],
    bounds: [g.width, g.height, cells[0], cells[1]],
  }
}

const scratch = new Uint32Array(1)
const floats = new Float32Array(scratch.buffer)
/** The float of the bits `word`. */
export const f32 = (word: number) => ((scratch[0] = word), floats[0])
/** The text of a number with `digits` decimals where its caller names none, as it is where it is not finite. */
export const numberText =
  (digits: number) =>
  (v: number, places = digits) =>
    Number.isFinite(v) ? v.toFixed(places) : String(v)
/** `said` where `on`, `not` where not. */
export const yes = (on: boolean, said: string, not: string) => (on ? said : not)
export const luminance = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** The unit normal of a probe's word (`spProbeWord`): its two octahedral bytes unfolded. */
export function probeNormal(word: number) {
  const e = [word & 255, (word >>> 8) & 255].map((q) => q * (2 / 255) - 1)
  const z = 1 - Math.abs(e[0]) - Math.abs(e[1])
  const xy = z < 0 ? [0, 1].map((k) => (1 - Math.abs(e[1 - k])) * (e[k] >= 0 ? 1 : -1)) : e
  const length = length3(xy[0], xy[1], z)
  return [xy[0] / length, xy[1] / length, z / length]
}

/** The blocks the kernel writes: one a uniform probe of the window, then one for each rank of each of
 *  its tiles' adaptive probes. */
export const slotCount = ({ tiles: [, , w, h], sizes: [, , S] }: ProbeWindow) => w * h * (1 + S)

/** The block `p` (`slotCount`): its record, normal, speed, pixel and share of moving rays; the mean
 *  light of its rays, the share of them black and of them marked moving, the mean end they keep
 *  (metres); the mean of its gathered texels and of their nearest hits' codes; its marches. */
function blockAt(words: Uint32Array, window: ProbeWindow, p: number) {
  const [T, G] = window.sizes
  const o = p * blockWords(window)
  const at = (k: number) => words[o + k]
  const rays = Array.from({ length: T * T }, (_, t) => ({
    light: unpackLightWord(at(8 + t)),
    end: at(8 + T * T + t),
  }))
  const gathered = Array.from({ length: G * G }, (_, t) =>
    [0, 1, 2, 3].map((k) => f32(at(8 + 2 * T * T + 4 * t + k))),
  )
  const mean = (rows: readonly (readonly number[])[], k: number) =>
    rows.reduce((sum, row) => sum + row[k], 0) / Math.max(rows.length, 1)
  const marches = Array.from({ length: PROBE_DIRECTIONS }, (_, k) => {
    const m = 8 + 2 * T * T + 4 * G * G + 4 * k
    const [hit, light, fade] = [m, m + 2, m + 3].map((j) => f32(at(j)))
    return { hit, instance: at(m + 1), light, fade }
  })
  const share = (test: (ray: (typeof rays)[number]) => boolean) =>
    rays.filter(test).length / Math.max(rays.length, 1)
  const word = at(4)
  return {
    index: at(7),
    P: [0, 1, 2].map((k) => f32(at(k))),
    depth: f32(at(3)),
    N: probeNormal(word),
    speed: fromHalf((word >>> 16) & 0x7ffe),
    pixel: [at(5) & 0xffff, at(5) >>> 16],
    moving: f32(at(6)),
    rays: {
      light: [0, 1, 2].map((k) =>
        mean(
          rays.map((r) => r.light),
          k,
        ),
      ),
      black: share((r) => luminance(r.light) < 1e-5),
      moving: share((r) => (r.end & 1) === 1),
      end: mean(
        rays.map((r) => [f32(r.end & 0x7ffffffe)]),
        0,
      ),
    },
    gather: { light: [0, 1, 2].map((k) => mean(gathered, k)), code: mean(gathered, 3) },
    marches,
  }
}

/** The uniform probes' blocks, each with its tile. */
export function probeBlocks(words: Uint32Array, window: ProbeWindow) {
  const [tx, ty, w, h] = window.tiles
  return Array.from({ length: w * h }, (_, p) => ({
    tile: [tx + (p % w), ty + Math.floor(p / w)],
    ...blockAt(words, window, p),
  }))
}
export type ProbeBlock = ReturnType<typeof probeBlocks>[number]

/** The adaptive probes the window's tiles list, each with its tile and its rank there: a slot of no
 *  probe left out, one whose number lies past the atlas kept with that number alone (`beyond`). */
export function adaptiveBlocks(words: Uint32Array, window: ProbeWindow) {
  const [tx, ty, w, h] = window.tiles
  const S = window.sizes[2]
  return Array.from({ length: w * h * S }, (_, q) => {
    const t = Math.floor(q / S)
    const at = { tile: [tx + (t % w), ty + Math.floor(t / w)], rank: q % S }
    const block = blockAt(words, window, w * h + q)
    if (block.index === NONE) return []
    if (block.index === BEYOND)
      return [{ ...at, beyond: words[(w * h + q) * blockWords(window) + 5] }]
    return [{ ...at, ...block }]
  }).flat()
}
export type AdaptiveBlock = ReturnType<typeof adaptiveBlocks>[number]

/** The face pixel's texels, three by three about it, after the blocks: the integration's (its light,
 *  the share that moves, the four probes' noise — below zero an estimate —, its rough specular and
 *  back light) and the history's (irradiance, rough specular, back), then the parameters' words. */
export function faceTexels(words: Uint32Array, window: ProbeWindow, paramWords: number) {
  const tail = slotCount(window) * blockWords(window)
  const texel = (at: number) => Array.from(words.subarray(at, at + 4))
  const integrated = Array.from({ length: 9 }, (_, t) => {
    const [light, pair, rough, back] = texel(tail + 4 * t)
    return {
      light: unpackLightWord(light),
      moving: fromHalf(pair & 0xffff),
      noise: fromHalf(pair >>> 16),
      read: fromHalf(pair & 0xffff) > 0,
      rough: unpackLightWord(rough),
      back: unpackLightWord(back),
    }
  })
  const history = Array.from({ length: 9 }, (_, t) => {
    const [irradiance, rough, back] = texel(tail + 36 + 4 * t)
    return {
      irradiance: unpackLightWord(irradiance),
      rough: unpackLightWord(rough),
      back: unpackLightWord(back),
    }
  })
  return { integrated, history, params: words.slice(tail + 72, tail + 72 + paramWords) }
}

/** The face as (e) puts it: its point and the pixel's view depth, metres, its outward normal, and the
 *  pixel of the canvas it lies under. */
export interface Face {
  point: readonly number[]
  normal: readonly number[]
  depth: number
  canvas: readonly number[]
}
