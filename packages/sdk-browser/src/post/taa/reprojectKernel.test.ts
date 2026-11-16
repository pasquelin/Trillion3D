// The history reprojection's kernel (`reprojectHistories`, `reprojectWgsl.ts`) run in JavaScript from
// the shipped text over a row of a scene whose camera walks: a near pillar moving 4 pixels an image, a
// far wall 1. The occluders are each texel's own depth scattered to its last place (`q − v(q)`, the
// nearest kept), as the nearest velocity scatters them; the scene's codecs (depths, the hole-filling
// velocity, the dilated vector, the colour's packing) are stood in for, the kernel's own text run.
// The word it writes stands beside the texel's colour in the scene colour's buffer, where the history
// update reads both (`SCENE_TEXEL_WORDS`). Its top byte, the still witness (`stillWitness`), read back
// from the texel's own word of the last image: the phases where a still texel is a ridge or beside
// one, one less else, none where it slides or the view was cut. Mutants, each red here, in
// `reprojectWgsl.ts`: `carried` without `!isRestarted(bits)` (the cut keeps it) or without
// `witnessHolds(v)` (the walk keeps it); the last word's read as `0u` (no image carries it); the
// word's `|(witness<<…)` taken out (none stored); the sighting beside a ridge refused (none there);
// the edge's `select(neighbourEdge(seen),preliminary,preliminary>0.9)` back (the nine read always).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { NO_LAYER_MOTION } from '../../blend/responsive.ts'
import { DISTORTION_SCALE } from '../../blend/distortionFudge.ts'
import { reprojectShader, REPROJECT_BITS, WITNESS_SHIFT } from './reprojectWgsl.ts'
import { RIDGE_MARK } from './velocityWgsl.ts'
import { FIELD_LAYERS } from './reprojectionFieldWgsl.ts'
import { SCENE_TEXEL_WORDS } from './colorSpaceWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'

type Run = {
  reprojectHistories: (gid: number[]) => void
  encodeVector: (v: number[]) => number
}

/** The render grid's side, in texels; the row every pixel tested lies in. */
const W = 16,
  ROW = 7
/** The pillar's columns, its depth and its motion in render pixels an image; the wall's. */
const isPillar = (x: number) => x >= 8 && x <= 10
const depthAt = (x: number) => (isPillar(x) ? 2 : 10)
const motionAt = (x: number) => (isPillar(x) ? 4 : 1)
/** A render texel's motion in pixels as a device vector, `y` up (`screenVelocity`). */
const device = (pixels: number) => [(2 * pixels) / W, 0]
/** A depth's word as the closest texture holds it: the float's bits, no pixel animation. */
const bitsOf = (z: number) => new Uint32Array(new Float32Array([z]).buffer)[0]
/** The jacobian's word the kernel stores: a mark of the stand-in encoder. */
const JACOBIAN = 77
/** The colour's words the stand-in packing gives: the half floats (1, 0.5) and (0.25, 1). */
const COLOUR_WORDS = [0x38003c00, 0x3c003400]

/** A texture of the grid answering `load` and keeping what is stored, by texel and layer. */
const textureOf = (load: (x: number, y: number) => number[] = () => [0, 0, 0, 0]) => {
  const stored = new Map<string, number[]>()
  return {
    stored,
    at: (x: number, y: number, layer = 0) => stored.get(`${x},${y},${layer}`),
    load: ([x, y]: number[]) => load(x, y),
    store: ([x, y]: number[], layer: number, value: number[]) =>
      void stored.set(`${x},${y},${layer}`, [...value]),
  }
}

/** Each texel's depth scattered to its last place, the nearest kept; none (an infinite depth) where
 *  no surface stood. */
function occludersOf() {
  const words = Array<number>(W * W).fill(Infinity)
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const to = x - motionAt(x)
      if (to < 0) continue
      words[y * W + to] = Math.min(words[y * W + to], depthAt(x))
    }
  return words
}

/** What a layer over one texel gives: its light and transmittance, the image composed under it, its
 *  own motion in render pixels, the distortion's offsets. */
interface Layer {
  at: number
  light?: number[]
  composed?: number[]
  motion?: number[]
  offset?: number[]
}

/** What the still witness's run changes (`stillWitness`): the camera standing (every vector none),
 *  the view cut (`params.x`), the jitter's phases (`draws.w`), the texel's last witness, and the
 *  marks of the row's texels where given. */
interface Witnessing {
  still?: boolean
  cut?: boolean
  phases?: number
  last?: number
  marks?: (u: number) => number[]
  /** Where given, each texel the dilated vector is asked of, in the order asked. */
  asked?: number[][]
}

/** The kernel run at texel (`x`, `ROW`) with the uniform's layers' words `layers` and `layer` over its
 *  texel: the word and the field it writes. */
function reprojected(x: number, layers: number[], layer: Layer, witnessing: Witnessing = {}) {
  /** The layer's value at texel (`u`, `y`), `none` off its texel or where it gives none. */
  const over = (none: number[], value?: number[]) => (u: number, y: number) =>
    u === layer.at && y === ROW && value ? value : none
  const { still, cut, phases = 0, last = 0, marks, asked } = witnessing
  const word = textureOf(() => [last * 2 ** WITNESS_SHIFT, 0, 0, 0]),
    field = textureOf(),
    scene: number[] = []
  const composed = over([0.5, 0.5, 0.5], layer.composed)
  const run = shaderRun<Run>(
    wgslSource(reprojectShader('rgba16float')),
    ['reprojectHistories', 'encodeVector'],
    {
      view: new Proxy<Record<string, number[]>>(
        {
          render: [W, W, 1 / W, 1 / W],
          prevRender: [W, W, 1 / W, 1 / W],
          analysisGrid: [W, W, 1 / W, 1 / W],
          // The field is kept (`fraction.w`): the jacobian is stored where the kernel says.
          fraction: [0, 0, 0, 1],
          layers,
          params: [cut ? 1 : 0, 0, 0, 0],
          draws: [0, 0, 0, phases],
          viewport: [W, W, 1 / W, 1 / W],
        },
        { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
      ),
      // The texel whose 3×3 holds the pillar's edge took a neighbour's velocity: its marks say so,
      // its edge then the neighbourhood's (`neighbourEdge`).
      marks: textureOf((u, y) =>
        y === ROW && marks ? marks(u) : u === 8 && y === ROW ? [0x80, 0, 0, 0] : [0, 0, 0, 0],
      ),
      closest: textureOf((u) => [bitsOf(depthAt(u)), 0, 0, 0]),
      vectors: textureOf(),
      depth: textureOf(),
      prevThin: textureOf(),
      current: textureOf((u, y) => [...composed(u, y), 1]),
      translucency: textureOf(over([0, 0, 0, 1], layer.light)),
      layerMotion: textureOf(over([NO_LAYER_MOTION, NO_LAYER_MOTION, 0, 0], layer.motion)),
      distortionOffsets: textureOf(over([0, 0, 0, 0], layer.offset)),
      occluders: occludersOf(),
      reprojectedOut: word,
      fieldOut: field,
      sceneColorOut: scene,
      lumaOut: [] as number[],
      textureLoad: (t: { load(c: number[]): number[] }, c: number[]) => t.load(c),
      textureStore: (
        t: { store(c: number[], layer: number, value: number[]): void },
        c: number[],
        a: number | number[],
        b?: number[],
      ) => (b === undefined ? t.store(c, 0, a as number[]) : t.store(c, a as number, b)),
      textureDimensions: () => [W, W],
      // The scene's codecs: the dilated vector the texel's own, depths linear and exact, an occluder's
      // word its depth, no hole-filling velocity coded, the colour's packing none.
      dilatedVector: ([u, y]: number[]) => {
        asked?.push([u, y])
        return still ? [0, 0] : device(motionAt(u))
      },
      decodeDepthError: () => 0,
      sceneDepthOf: (z: number) => z,
      pixelRadiusAt: () => 0.01,
      occluderDepth: (w: number) => w,
      decodeHoleFill: () => [0, 1e9],
      encodeReprojectionJacobian: () => JACOBIAN,
      resurrectionPoint: () => [0, 0, 0],
      closestDepthOf: () => 0,
      ditherFloat: (v: number[]) => v,
      frameRandom: () => [0, 0],
      packSceneColor: () => [...COLOUR_WORDS],
    },
  )
  run.reprojectHistories([x, ROW, 0])
  return {
    word: word.at(x, ROW)![0],
    vector: field.at(x, ROW, FIELD_LAYERS.vector)![0],
    jacobian: field.at(x, ROW, FIELD_LAYERS.jacobian)?.[0],
    encoded: run.encodeVector,
    scene,
  }
}

test("the texel's word stands beside its colour in the scene colour's buffer, where the history update reads both", () => {
  const x = 8
  const written = reprojected(x, [0, 0, 0, 0], { at: -1 })
  const at = (ROW * W + x) * SCENE_TEXEL_WORDS
  assert.deepEqual(written.scene.slice(at, at + SCENE_TEXEL_WORDS), [...COLOUR_WORDS, written.word])
  const update = shaderRun<{
    sceneColorAt: (c: number[]) => number[]
    sceneWordAt: (c: number[]) => number
  }>(wgslSource(taaResolveShader()), ['sceneColorAt', 'sceneWordAt'], {
    sceneColor: written.scene,
    view: { analysisGrid: [W, W, 1 / W, 1 / W] },
  })
  assert.equal(update.sceneWordAt([x, ROW]), written.word)
  assert.deepEqual(update.sceneColorAt([x, ROW]), [1, 0.5, 0.25, 1])
})

test('a pixel through a refracting pane that shows the pillar is not disoccluded: the pillar left its word where it stood, at the texel it is seen at less its motion', () => {
  // The pane over texel 5 (the wall) moves its scene three texels right, to the pillar at 8, as the
  // distortion stores it: in uv, `DISTORTION_SCALE` times.
  const pane = { at: 5, offset: [(3 * DISTORTION_SCALE) / W, 0, 0, 0] }
  const seen = reprojected(5, [0, 1, 0, 0], pane)
  // The pillar at 8 left its word at 4 (8 − 4), where the test reads it; the pixel's own place less
  // that motion, 1, holds the wall's (2 − 1), which the pillar's depth does not match.
  assert.equal(seen.word & REPROJECT_BITS.disoccluded, 0, `disoccluded (word ${seen.word})`)
  // Its edge is the pillar's neighbourhood's, read through its marks: the wall beside it moves 3
  // pixels less, a whole edge (0); and the texel it shows took a nearer neighbour's velocity, a
  // depth edge (`nearer`, the marks' offset bit).
  assert.equal(seen.word, REPROJECT_BITS.nearer, 'beside a nearer surface, the edge 0')
  assert.equal(seen.vector, seen.encoded(device(4)), "the pillar's motion")
  assert.equal(seen.jacobian, undefined, 'a jacobian of its own kept')
})

test('a pixel that follows the layer over it is not disoccluded by the scene behind, and keeps no jacobian', () => {
  // A cabin's light holding the pixel at texel 12 (the wall), moving 8 pixels an image: the scene's
  // word at 12 − 8 = 4 is the pillar's, nearer than the wall the pixel's depth is.
  const cabin = {
    at: 12,
    light: [0.64, 0.64, 0.64, 1],
    composed: [0.68, 0.68, 0.68],
    motion: [8, 0, 0, 0],
  }
  const followed = reprojected(12, [1, 0, 0, 0], cabin)
  assert.equal(followed.word, 255 << 8, 'no bit, the edge 1: no neighbour taken')
  assert.equal(followed.vector, followed.encoded(device(8)), "the cabin's motion")
  assert.equal(followed.jacobian, JACOBIAN, 'its jacobian none')
})

/** A row's marks: texel `ridge` a ridge of its own surface (offset code 5, no neighbour taken), texel
 *  `beside`, where given, one that took the surface of the texel right of it (the offset bit, code 6). */
const ridgeMarks = (ridge: number, beside?: number) => (u: number) =>
  u === ridge ? [0, 0, 0, 5 | RIDGE_MARK] : u === beside ? [0x80, 0, 0, 6] : [0, 0, 0, 5]

/** The word the kernel writes at texel `x` of the row, no layer over it, as `witnessing` runs it. */
const wordAt = (x: number, witnessing: Witnessing) =>
  reprojected(x, [0, 0, 0, 0], { at: -1 }, witnessing).word

test("a still texel's witness is the jitter's phases where it is a ridge or beside one, one less than its last word's else, none below zero, a byte at most", () => {
  const still = { still: true, phases: 37 }
  const witness = (w: Witnessing) => wordAt(12, w) >>> WITNESS_SHIFT
  assert.equal(witness({ ...still, marks: ridgeMarks(12) }), 37, 'a ridge')
  assert.equal(witness({ ...still, marks: ridgeMarks(13, 12) }), 37, 'beside the ridge it took')
  assert.equal(witness({ ...still, marks: ridgeMarks(3), last: 10 }), 9, 'an image after')
  assert.equal(witness({ ...still, marks: ridgeMarks(3), last: 1 }), 0, 'its last image')
  assert.equal(witness({ ...still, marks: ridgeMarks(3) }), 0, 'none seen')
  assert.equal(witness({ still: true, phases: 300, marks: ridgeMarks(12) }), 255, 'a byte at most')
  // The rest of the word is the one it was.
  const seen = wordAt(12, { ...still, marks: ridgeMarks(12) })
  const none = wordAt(12, { ...still, marks: ridgeMarks(3) })
  assert.equal(seen, none + 37 * 2 ** WITNESS_SHIFT, 'the top byte alone')
})

test('a texel that slides, or under a view cut, carries no witness, a ridge or not', () => {
  // The camera walks: the wall at 12 slides a render pixel an image.
  const walking = { phases: 37, marks: ridgeMarks(12), last: 10 }
  assert.equal(wordAt(12, walking) >>> WITNESS_SHIFT, 0, 'sliding')
  const cut = { ...walking, still: true, cut: true }
  assert.equal(wordAt(12, cut) >>> WITNESS_SHIFT, 0, 'its history restarted')
})

test("a texel that took a neighbour's surface reads its neighbourhood's edge only where the velocity pass's edge is 0.9 or less, the word the same", () => {
  /** Texel 12 took the surface right of it, the velocity pass's edge `of127` 127ths. */
  const took = (of127: number) => (u: number) => (u === 12 ? [0x80 | of127, 0, 0, 6] : [0, 0, 0, 5])
  // Whole, as on every still image: its own edge, no neighbour's vector read.
  const whole: number[][] = []
  const kept = wordAt(12, { still: true, marks: took(127), asked: whole })
  assert.deepEqual(whole, [[12, ROW]], "the texel's own vector alone")
  assert.equal((kept >>> 8) & 0xff, 255, 'its edge whole')
  // At 0.9 or less, the nine neighbours' (`neighbourEdge`), here alike: the same word.
  const low: number[][] = []
  assert.equal(wordAt(12, { still: true, marks: took(114), asked: low }), kept)
  assert.equal(low.length, 10, 'its own and its nine')
})
