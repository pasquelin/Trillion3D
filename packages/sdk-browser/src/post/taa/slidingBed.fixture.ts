// Stones on a bed that slides across the image while the view stands (#1774), run image after image through the shipped texts of the
// temporal pass, a display twice the render's side: the flicker measure and the shading rejection over a band of its tile (`TILE`
// render texels across, alike down), the analysis's words, then the history update (`runImages`) along the vector given. The guide
// and the flicker history are carried along the same vector, as the reprojection carries them. What each image shows is read in the
// display's levels, beside what the scene is there.
import { bilinearRead } from '../../materials/texture/bilinear.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { flickerCountRate } from './flickerRates.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import {
  alikeDown,
  BAND_LANES,
  bandReads,
  HOLD_REGION,
  regionOf,
  SIXTEEN,
} from './rejectionBand.fixture.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'
import { LANE_ROWS_GUARANTEED as ROWS } from './rejectionNetworkWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { SAMPLE_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { type HistoryFrame, runImages } from './stillView.fixture.ts'

const RATIO = 2
/** The light of the stones, of what lies between them, and of an image no history tells. */
const DARK = 0.045
const PALE = 0.3
const UNTOLD = 0.1
/** The stones' stride and width, render texels. */
const STRIDE = 7
const STONE = 3.3
/** The share of the image a whole history takes it at (`TaaView.rates`). */
const GUIDE_RATE = 1 / 65
/** The render texels at each side whose reads reach past the band, left out of what is read. */
const MARGIN = 4

const shader = rejectShadingShader('rgb10a2unorm', true)
const SOURCE = wgslSource(shader)
/** The rejection's program with its flicker measure and its measure of the history one function. */
const PROGRAM = `${SOURCE}
struct Slid{blend:array<f16,${ROWS}>,lift:array<f16,${ROWS}>}
fn slidMeasured(pixel:array<vec2i,${ROWS}>,opaque:array<vec3f,${ROWS}>,layers:array<vec4f,${ROWS}>,writes:array<bool,${ROWS}>,exposedInput:PxW3,exposedHistory:PxW3)->Slid{
 var none:array<u32,${ROWS}>;var back:array<vec2f,${ROWS}>;var relax:array<f16,${ROWS}>;var settled:array<bool,${ROWS}>;
 let relaxing=false;
 let cellError=measureFlicker(pixel,pixel,writes,none,opaque,opaque,layers,back,relax,false,1.0).error;
${regionOf(SOURCE, HOLD_REGION)}
 return Slid(measured.blend,measured.clampBlend);
}`
type Slid = { blend: number[]; lift: number[] }
type SlidRun = { slidMeasured: (...args: unknown[]) => Slid }

const { linearToMeasure } = shaderRun<{ linearToMeasure: (c: number[]) => number[] }>(
  shader,
  ['linearToMeasure'],
  {},
)
const measureOf = (v: number) => linearToMeasure([v, v, v])[0]!
const each = <T>(v: T) => Array<T>(ROWS).fill(v)
const grey = (v: number) => [v, v, v]
const cellOf = (x: number) => Math.min(Math.max(x, 0), TILE - 1)
const levelOf = (v: number) => 255 * Math.max(v, 0) ** (1 / 2.2)
const stones = (x: number) => (((x % STRIDE) + STRIDE) % STRIDE < STONE ? DARK : PALE)

/** An image of the bed: how far it lies to the right of where it was at the start, and the vector its history follows, render texels. */
export interface BedImage {
  readonly slid: number
  readonly vector: number
}

/** How a render texel reads the bed that lies at `x`, `bed` the light of each place: what it shows, and how far right of `x` it was
 *  read where it says so (`samplePlaceWgsl.ts`). */
export interface BedRead {
  readonly seen: (bed: (x: number) => number, x: number) => number
  readonly place?: number
}
/** The levels each image shows of the band's row, and those of the scene there. */
export interface BedShown {
  readonly shown: number[]
  readonly scene: number[]
}

/** The rejection's words at each column, from the image `input`, the history `past` it is held to and the flicker history `flicker`
 *  read `back` texels away; and the flicker history of the image. */
function wordsOf(input: number[], past: number[], flicker: number[][], back: number) {
  const next = flicker.map((texel) => [...texel])
  const rate = flickerCountRate(null)
  const view = {
    params: [0, 0, 0, 0],
    quality: [1, 0, 0, 0],
    preExposure: [1, 1, rate, rate],
    rates: [0, GUIDE_RATE, 0, 0],
  }
  const reads = {
    ...bandReads(SIXTEEN, view),
    quadMeasuredLuma: ([x]: number[]) => Math.sqrt(measureOf(input[cellOf(x!)]!)),
    quadMoving: () => 0,
    flickerAt: (_uv: number[], [x]: number[]) =>
      [0, 1, 2, 3].map((k) =>
        bilinearRead((i) => flicker[i]![k]!, TILE, 1, cellOf(x!) + 0.5 - back, 0.5),
      ),
    flickerOut: {},
    textureStore: (_to: unknown, [x]: number[], value: number[]) => void (next[x!] = [...value]),
  }
  const measure = (run: SlidRun, x: number) => {
    const found = run.slidMeasured(
      each(0).map((_, r) => [x, r]),
      each(grey(input[x]!)),
      each([0, 0, 0, 1]),
      each(true),
      each(grey(measureOf(input[x]!))),
      each(grey(measureOf(past[x]!))),
    )
    alikeDown(x, [found.blend, found.lift])
    return { blend: found.blend[0]!, lift: found.lift[0]! }
  }
  const columns = inLockstep<SlidRun, { blend: number; lift: number }>(
    PROGRAM,
    ['slidMeasured'],
    reads,
    measure,
    BAND_LANES,
  )
  return { columns, next }
}

const { withPlace } = shaderRun<{ withPlace: (N: number[], place: number[]) => number[] }>(
  wgslProgram('', [SAMPLE_PLACE_WGSL]),
  ['withPlace'],
  {},
)
const PLACED = taaResolveShader(false, undefined, { placed: true })

/** The bed's `images` in turn, each read as `read` says: at the texel's own place unless told. What each shows and what it shows it of. */
export function slidingBed(
  images: readonly BedImage[],
  { seen, place }: BedRead = { seen: (bed, x) => bed(x) },
): BedShown[] {
  const told = place === undefined ? undefined : withPlace([0, 1, 0], [place, 0])
  const jitter = new Float64Array(2)
  const phases = upscalePhases(TILE, RATIO * TILE)
  const pixels = Array.from({ length: RATIO * TILE }, (_, x) => [x, 3] as const)
  const read = <T>(row: T[]) => row.slice(RATIO * MARGIN, RATIO * (TILE - MARGIN))
  let from: HistoryFrame | undefined
  let guide: number[] = [],
    flicker: number[][] = []
  return images.map(({ slid, vector }, n) => {
    taaJitter(n, jitter, phases)
    const scene = (x: number) => stones(x - slid)
    const input = Array.from({ length: TILE }, (_, t) => seen(scene, t + 0.5 - jitter[0]!))
    if (!n) {
      guide = input
      flicker = input.map((v) => [Math.sqrt(measureOf(v)), 127 / 255, 0, 0])
    }
    const past = input.map((_, t) => bilinearRead((i) => guide[i]!, TILE, 1, t + 0.5 - vector, 0.5))
    const { columns, next } = wordsOf(input, past, flicker, vector)
    flicker = next
    guide = past.map((v, t) => v + (input[t]! - v) * Math.max(GUIDE_RATE, 1 - columns[t]!.blend))
    const ran = runImages(
      {
        history: [RATIO * TILE, 8],
        render: [TILE, 4],
        scene: (x) => [...grey(seen(scene, x)), 1],
        stubs: { place: { load: () => [...(told ?? [0, 1, 0]), 0] } },
        words: ([x]) => {
          const { blend, lift } = columns[cellOf(x!)]!
          return [blend, lift, 1 - lift, 0]
        },
        vector: [(vector * 2) / TILE, 0],
        colour: [...grey(UNTOLD), 1],
        validity: 0.06,
        fresh: !n,
        from,
        first: n,
        images: 1,
        pixels,
      },
      told && PLACED,
    )
    from = ran.last
    return {
      shown: read(ran.colours[0]!.map((c) => levelOf(c[0]!))),
      scene: read(pixels.map(([x]) => levelOf(scene((x + 0.5) / RATIO)))),
    }
  })
}

/** The most levels three pixels in turn may alternate by and be no dots. */
const DOT_LEVELS = 6

/** How many places of `images` alternate from one display pixel to the next, by more than `DOT_LEVELS` at each of three in turn. */
export function dotsOf(images: readonly BedShown[]) {
  const alternates = (row: number[], i: number) => {
    const bent = [0, 1, 2].map(
      (k) => (row[i + k]! - (row[i + k - 1]! + row[i + k + 1]!) / 2) * (k % 2 ? -1 : 1),
    )
    return bent.every((v) => v > DOT_LEVELS) || bent.every((v) => v < -DOT_LEVELS)
  }
  return images.reduce(
    (sum, { shown }) =>
      sum + shown.filter((_, i) => i > 0 && i + 3 < shown.length && alternates(shown, i)).length,
    0,
  )
}

/** How far `images` lie from the scene they show, levels, a pixel's mean. */
export const strayOf = (images: readonly BedShown[]) =>
  images.reduce(
    (sum, { shown, scene }) =>
      sum + shown.reduce((s, v, i) => s + Math.abs(v - scene[i]!), 0) / shown.length,
    0,
  ) / images.length
