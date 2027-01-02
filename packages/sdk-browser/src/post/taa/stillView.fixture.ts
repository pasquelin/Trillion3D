// The history update of a view run in JavaScript image after image, from the shipped text
// (`taaResolveShader`): history pixels over a scene that is a function of the point each render
// texel samples, under the jitter the pass gives each image (`taaJitter`, `upscalePhases`), the
// analysis's words, a vector, the layers' word and the image's draw indices given — the history
// kept from one image to the next, as the frames take turns.
import { bilinearRead } from '../../materials/texture/bilinear.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { rand3dPcg16 } from '../../materials/graph/noiseHash.fixture.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { SAMPLE_PLACE_WGSL, TOLD_BIT, TOLD_MASK } from './samplePlaceWgsl.ts'

export type Texel = number[]

/** The bits a sampler holds a bilinear weight in, and whether a place rounds to a texel's centre by them. */
const WEIGHT_BITS = 8
const centred = (at: number) => Math.abs(at - Math.floor(at) - 0.5) < 2 ** -(WEIGHT_BITS + 1)

/** A texture of `width × height` texels, each `fill(x, y)` at first: a load and a store at a texel,
 *  held to the texture, and the sampler's read, a texel whole at its centre — where the history of a
 *  still view is read, the Catmull-Rom's other taps weighing none —, between four of them elsewhere. */
export function texture(width: number, height: number, fill: (x: number, y: number) => Texel) {
  const texels = Array.from({ length: width * height }, (_, i) => [
    ...fill(i % width, Math.floor(i / width)),
  ])
  const held = (v: number, size: number) => Math.min(Math.max(v, 0), size - 1)
  const at = (p: number[]) => texels[held(p[1], height) * width + held(p[0], width)]
  return {
    texels,
    size: [width, height],
    load: (p: number[]) => at(p),
    sample: (uv: number[]) => {
      const x = uv[0] * width,
        y = uv[1] * height
      if (centred(x) && centred(y)) return at([Math.floor(x), Math.floor(y)])
      return texels[0].map((_, k) =>
        bilinearRead((i, j) => at([i, j])[k], width, height, x, y, WEIGHT_BITS),
      )
    },
    /** The bilinear read at `uv`, the texels past the edge held to it, as the history's sampler. */
    bilinear: (uv: number[]) => {
      const sum = texels[0].map(() => 0)
      for (const [x, y, weight] of bilinearTexels([uv[0] * width, uv[1] * height]))
        at([x, y]).forEach((v, c) => (sum[c] += v * weight))
      return sum
    },
    store: (p: number[], value: Texel) => void (texels[p[1] * width + p[0]] = [...value]),
  }
}
type Texture = ReturnType<typeof texture>

/** The four texels a filtering sampler reads round a coordinate, in texels (a texel's centre at its
 *  index plus a half): each its column, its row and its weight. */
export function bilinearTexels(at: readonly number[]) {
  const [x, y] = [at[0] - 0.5, at[1] - 0.5]
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  const [fx, fy] = [x - x0, y - y0]
  return [
    [x0, y0, (1 - fx) * (1 - fy)],
    [x0, y0 + 1, (1 - fx) * fy],
    [x0 + 1, y0, fx * (1 - fy)],
    [x0 + 1, y0 + 1, fx * fy],
  ]
}

/** The most an image moves a still pixel between a line `dark` and a wall `lit` (linear greys), its
 *  whole history kept: an image of full alignment taken at its share (`hysteresis`), the line's tone
 *  weight over the wall's at most more, as far as the contrast; the store's rounding beside. */
export function wholeHistoryStep(lit: number, dark: number) {
  const { hysteresis } = historySampleLaws(1)
  const tone = (4 * lit + 4) / (4 * dark + 4)
  const share = (hysteresis * tone) / (1 - hysteresis + hysteresis * tone)
  return share * (lit - dark) + 2 ** -10
}

/** What the reprojection field reads, never called: the field is off (`view.fraction.w`). */
const FIELD_OFF = Object.fromEntries(
  [
    'decodeReprojectionOffset',
    'decodeReprojectionBoundary',
    'historyWithinBoundary',
    'decodeReprojectionJacobian',
    'reprojectionUpscale',
    'screenVelocity',
  ].map((name) => [
    name,
    () => {
      throw new Error(`${name}: the field is off`)
    },
  ]),
)

/** A reprojection word: its edge byte (`reprojectionEdge`), 255 where the texel took no other's
 *  motion, and its low bits (`REPROJECT_BITS`). */
export const reprojectionWord = (edge: number, bits = 0) => (Math.round(edge * 255) << 8) | bits

/** A run of images (`runImages`): the history's size and the render grid's, the colour the sample
 *  of a render texel sees at the point it samples (`scene`, in render pixels, unjittered), the
 *  analysis's words every texel reads (`analysisAt`: low frequency rejection, lift, validity drop,
 *  bits), or those of each render texel `c` (`words(c)`), the vector every texel follows (device
 *  units, none by default), its reprojection word
 *  (`reprojectionWord(1)` by default), the layers' word (`TaaView.layers`, none by default), the
 *  history's first colour and validity — or the frame another run wrote last (`from`, copied) —,
 *  whether the first image starts it (`params.x`), the history pixels updated, the images, the
 *  index of the first (its jitter phase and draw index), and functions of the program stood in for
 *  (`stubs`). */
export interface StillRun {
  readonly history: readonly [number, number]
  readonly render: readonly [number, number]
  readonly scene: (x: number, y: number) => Texel
  readonly words: Texel | ((c: readonly number[]) => Texel)
  readonly vector?: readonly number[] | ((c: readonly number[]) => readonly number[])
  readonly word?: number
  readonly layers?: readonly number[]
  readonly colour: Texel
  readonly validity: number
  readonly from?: HistoryFrame
  readonly fresh?: boolean
  readonly pixels: readonly (readonly [number, number])[]
  readonly images: number
  readonly first?: number
  readonly stubs?: Record<string, unknown>
  /** Whether the display layers' history holds the last image's (`params.y`), none said it does not. */
  readonly layersKept?: boolean
  /** The normal the water wrote at a texel, as long as says where its colour was sampled (`withPlace`), none said none. */
  readonly told?: (c: readonly number[]) => readonly number[]
  /** The texels the bed is held at the centre of (`placeHold.fixture.ts`), none said none. */
  readonly held?: (c: readonly number[]) => boolean
  /** Whether the history's sampler weighs exactly; else by the card's steps, a texel's centre read as that texel. */
  readonly bilinear?: boolean
}

type Update = { resolve: (wg: number[], lane: number) => void }
type Helpers = {
  encodeVector: (v: readonly number[]) => number
  lanePixel: (t: number) => number[]
}

/** A frame of the history: its colour and its validity. */
const frameOf = (width: number, height: number, colour: Texel, validity: number) => ({
  color: texture(width, height, () => colour),
  validity: texture(width, height, () => [validity, 0, 0, 0]),
})
export type HistoryFrame = ReturnType<typeof frameOf>

const { toldBits } = shaderRun<{ toldBits: (carried: readonly number[]) => number }>(
  wgslProgram('', [SAMPLE_PLACE_WGSL]),
  ['toldBits'],
  {},
)

/** The word of the texel `c`, `word` but for the place `run` tells of it, as the pass that holds the bed's texels lays it. */
const wordOf = (run: StillRun, word: number, c: readonly number[]) => {
  const told = toldBits(run.told?.(c) ?? [0, 0, 0])
  if (!told) return word
  return ((word & ~TOLD_MASK) | (run.held?.(c) ? TOLD_BIT : told)) >>> 0
}

/** A copy of `frame`, `width × height`. */
const copyOf = (frame: HistoryFrame, width: number, height: number) => ({
  color: texture(width, height, (x, y) => frame.color.load([x, y])),
  validity: texture(width, height, (x, y) => frame.validity.load([x, y])),
})

/**
 * The images of `run` through `program` (the plain update at full precision by default): each image
 * at the jitter of its index among the phases of its render grid over the history's, its draw index
 * that index (`view.draws.x`, the noise clock running) and its rank among eight that index's
 * remainder (`view.jitter.w`), the kernel moving its far neighbour (the levels from `high`), no
 * anti-aliaser, no field, the laws of a history at the display's size. Returns, image by image, the
 * colour and the validity each pixel of `run.pixels` stored, and the frame written last (`last`).
 */
export function runImages(run: StillRun, program: string = taaResolveShader()) {
  const [width, height] = run.history,
    [across, down] = run.render
  const made = frameOf(width, height, run.colour, run.validity)
  let past = run.from ? copyOf(run.from, width, height) : made,
    next = frameOf(width, height, run.colour, run.validity)
  const viewOut = texture(width, height, () => [0, 0, 0, 0])
  const helpers = shaderRun<Helpers>(program, ['encodeVector', 'lanePixel'], {})
  const { vector = [0, 0] } = run
  const one = typeof vector === 'function' ? undefined : helpers.encodeVector(vector)
  const vectorAt = (c: number[]) =>
    one ?? helpers.encodeVector((vector as (c: readonly number[]) => readonly number[])(c))
  // The lane of each place of a workgroup's tile of 8 × 8.
  const laneAt = new Array<number>(64)
  for (let t = 0; t < 64; t++) {
    const [x, y] = helpers.lanePixel(t)
    laneAt[y * 8 + x] = t
  }
  const laws = historySampleLaws(1)
  const phases = upscalePhases(across, width)
  const jitter = new Float64Array(2)
  const word = run.word ?? reprojectionWord(1)
  const { words } = run
  const wordsAt = typeof words === 'function' ? words : () => words
  const colours: Texel[][] = [],
    validities: number[][] = []
  for (let n = 0; n < run.images; n++) {
    const index = (run.first ?? 0) + n
    taaJitter(index, jitter, phases)
    const [jx, jy] = jitter
    const view = new Proxy<Record<string, number[]>>(
      {
        viewport: [width, height, 1 / width, 1 / height],
        render: [across, down, 1 / across, 1 / down],
        analysisGrid: [across, down, 1 / across, 1 / down],
        params: [run.fresh && n === 0 ? 1 : 0, run.layersKept ? 1 : 0, 0, 0],
        jitter: [jx, jy, index, index % 8],
        draws: [index, 0, 0, 0],
        history: [laws.samples, laws.hysteresis, laws.rejectedDrop, laws.movingDrop],
        fraction: [laws.speedInverse, 1, 0, 0],
        shadingStep: [1, 1, across, down],
        preExposure: [1, 1, 0, 0],
        quality: [0, 0, 1, 0],
        layers: [...(run.layers ?? [0, 0, 0, 0])],
      },
      { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
    )
    const { resolve } = shaderRun<Update>(program, ['resolve'], {
      ...FIELD_OFF,
      // The draws of the stochastic rounding in wrapping 32-bit words, as the device hashes them.
      rand3dPcg16,
      ...run.stubs,
      view,
      history: past.color,
      validityHistory: past.validity,
      historyResurrected: past.color,
      validityResurrected: past.validity,
      historySampler: {},
      historyOut: next.color,
      validityOut: next.validity,
      viewOut,
      sceneWordAt: (c: number[]) => wordOf(run, word, c),
      vectors: { load: (c: number[]) => [vectorAt(c), 0, 0, 0] },
      // Texel `c` of the jittered image samples the scene where the jitter brings its centre from.
      sceneColorAt: (c: number[]) => [...run.scene(c[0] + 0.5 - jx, c[1] + 0.5 + jy)],
      analysisAt: (c: number[]) => [...wordsAt(c)],
      textureSampleLevel: (t: Texture, _sampler: unknown, uv: number[]) =>
        run.bilinear ? t.bilinear(uv) : t.sample(uv),
      // Named in the scope for the gathers (`gatherOver`).
      textureLoad: (t: Texture, p: number[]) => t.load(p),
      textureDimensions: (t: Texture) => t.size,
      textureStore: (t: Texture, p: number[], value: Texel) => t.store(p, value),
    })
    for (const [x, y] of run.pixels) resolve([x >> 3, y >> 3, 0], laneAt[(y & 7) * 8 + (x & 7)])
    colours.push(run.pixels.map(([x, y]) => [...next.color.load([x, y])]))
    validities.push(run.pixels.map(([x, y]) => next.validity.load([x, y])[0]))
    ;[past, next] = [next, past]
  }
  return { colours, validities, last: past }
}
