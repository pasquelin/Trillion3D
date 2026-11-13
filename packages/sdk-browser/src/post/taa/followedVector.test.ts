// The vector a pixel's history follows (`followedVector`, `reprojectHelpersWgsl.ts`), run in
// JavaScript from the reprojection's shipped text: the dilated vector at the pixel in an image where
// nothing moves; through a refracting layer, the one at the texel the distortion moved the pixel to;
// the layer's own motion where its light holds the pixel and that motion stands apart from the
// scene's, the scene's else, the layer then told astray.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { reprojectShader } from './reprojectWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { FIRST_ANALYSIS_VIEW } from './rejectionShared.ts'
import { NO_LAYER_MOTION } from '../../blend/responsive.ts'
import { DISTORTION_SCALE } from '../../blend/distortionFudge.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'

type Followed = { vector: number[]; seen: number[]; layered: boolean; astray: boolean }
type Run = {
  followedVector: (n: number[]) => Followed
  encodeVector: (v: number[]) => number
  decodeVector: (w: number) => number[]
}

/** The render grid's side, in texels. */
const W = 16
/** The textures the helper reads, told apart by what the program binds. */
const MARKS = { marks: true },
  VECTORS = { vectors: true },
  CURRENT = { current: true },
  TRANSLUCENCY = { translucency: true },
  LAYER_MOTION = { layerMotion: true },
  DISTORTION = { distortion: true },
  DEPTH = { depth: true }

/** A scene of `grid` texels a side (`W` unless given): each texel's own vector (`vectorAt`, a device
 *  vector, no texel dilating), the layers' light and transmittance and the image composed under them
 *  (`layersAt`, `composedAt`), the layers' motion in render pixels (`motionAt`, `NO_LAYER_MOTION` where
 *  none drew one), the distortion's offsets (`offsetAt`), the uniform's layers' words (`layers`); its
 *  depth one plane, the analysis grid's textures the render grid's size. */
interface Scene {
  grid?: number
  layers: number[]
  vectorAt: (x: number, y: number) => number[]
  layersAt?: (x: number, y: number) => number[]
  composedAt?: (x: number, y: number) => number[]
  motionAt?: (x: number, y: number) => number[]
  offsetAt?: (x: number, y: number) => number[]
}

const NONE = () => [NO_LAYER_MOTION, NO_LAYER_MOTION, 0, 0]

function followedIn(scene: Scene) {
  return runIn<Run>(scene, wgslSource(reprojectShader('rgba16float')), [
    'followedVector',
    'decodeVector',
  ])
}

/** `names` of the text `program` over `scene`, the vectors' encoder beside them. */
function runIn<T extends Pick<Run, 'encodeVector'>>(scene: Scene, program: string, names: string[]) {
  const state: { run?: T } = {}
  const load = (texture: object, c: number[]) => {
    const [x, y] = c
    if (texture === MARKS) return [0, 0, 0, 5] // the closest surface is the texel's own
    if (texture === VECTORS) return [state.run!.encodeVector(scene.vectorAt(x, y)), 0, 0, 0]
    if (texture === CURRENT) return [...(scene.composedAt?.(x, y) ?? [0.5, 0.5, 0.5]), 1]
    if (texture === TRANSLUCENCY) return scene.layersAt?.(x, y) ?? [0, 0, 0, 1]
    if (texture === LAYER_MOTION) return (scene.motionAt ?? NONE)(x, y)
    if (texture === DISTORTION) return scene.offsetAt?.(x, y) ?? [0, 0, 0, 0]
    if (texture === DEPTH) return 0.5
    throw new Error('a texture the helper does not bind')
  }
  const size = scene.grid ?? W
  state.run = shaderRun<T>(
    program,
    [...names, 'encodeVector'],
    {
      view: {
        layers: scene.layers,
        render: [size, size, 1 / size, 1 / size],
        analysisGrid: [size, size, 1 / size, 1 / size],
        resurrection: [0, 0, 0, 0],
      },
      depth: DEPTH,
      nearestSampler: {},
      marks: MARKS,
      vectors: VECTORS,
      current: CURRENT,
      translucency: TRANSLUCENCY,
      layerMotion: LAYER_MOTION,
      distortionOffsets: DISTORTION,
      textureLoad: (texture: object, c: number[]) => load(texture, c),
      textureDimensions: () => [size, size],
    },
  )
  return state.run
}

/** A render texel's motion in pixels as a device vector, `y` up (`screenVelocity`). */
const device = ([x, y]: number[]) => [(2 * x) / W, (-2 * y) / W]
const close = (actual: number[], expected: number[], what: string) =>
  assert.deepEqual(
    actual.map((v) => +v.toFixed(7)),
    expected.map((v) => +v.toFixed(7)),
    what,
  )

/** The scene behind: still but for an opaque car moving 12 pixels an image right, three texels right
 *  of the pane's texel (7, 7). */
const behind = (x: number, y: number) => (x === 10 && y === 7 ? device([12, 0]) : [0, 0])

test('in an image where nothing moves the history follows the dilated vector at the pixel, whatever the layers drew', () => {
  const run = followedIn({
    layers: [0, 0, 0, 0],
    vectorAt: behind,
    offsetAt: () => [(3 * DISTORTION_SCALE) / W, 0, 0, 0],
    motionAt: () => [8, 0, 0, 0],
    layersAt: () => [0.64, 0.64, 0.64, 1],
    composedAt: () => [0.68, 0.68, 0.68],
  })
  for (const n of [
    [7, 7],
    [10, 7],
  ]) {
    const followed = run.followedVector(n)
    close(followed.vector, run.decodeVector(run.encodeVector(behind(n[0], n[1]))), `${n}`)
    assert.deepEqual([followed.seen, followed.layered, followed.astray], [n, false, false])
  }
})

test('through a refracting layer the history follows the scene the distortion moved the pixel to', () => {
  // The offset of three texels right, as the distortion stores it: in uv, `DISTORTION_SCALE` times.
  const run = followedIn({
    layers: [0, 1, 0, 0],
    vectorAt: behind,
    offsetAt: (x, y) => (x === 7 && y === 7 ? [(3 * DISTORTION_SCALE) / W, 0, 0, 0] : [0, 0, 0, 0]),
  })
  const followed = run.followedVector([7, 7])
  assert.deepEqual(followed.seen, [10, 7], 'the texel the scene is seen at')
  close(followed.vector, run.decodeVector(run.encodeVector(device([12, 0]))), 'the car behind')
  assert.deepEqual([followed.layered, followed.astray], [false, false])
  // An offset that takes the pixel past the image leaves it where it is, as the distortion does.
  const out = followedIn({
    layers: [0, 1, 0, 0],
    vectorAt: behind,
    offsetAt: () => [(30 * DISTORTION_SCALE) / W, 0, 0, 0],
  }).followedVector([7, 7])
  assert.deepEqual(out.seen, [7, 7], 'past the image')
})

test("a cabin moving 8 pixels an image over a still background is followed where its light holds the pixel, the background's motion where it does not", () => {
  // The layer's light holding a share of 0.8 of the pixel's perceptual luma, or of 0.2: a layer that
  // lets all through (transmittance 1) over a scene of luma 0.04, adding 0.64, or the reverse.
  const holding = { layersAt: () => [0.64, 0.64, 0.64, 1], composedAt: () => [0.68, 0.68, 0.68] }
  const faint = { layersAt: () => [0.04, 0.04, 0.04, 1], composedAt: () => [0.68, 0.68, 0.68] }
  const cabin = (x: number, y: number) => (x === 7 && y === 7 ? [8, 0, 0, 0] : NONE())
  const held = followedIn({ layers: [1, 0, 0, 0], vectorAt: () => [0, 0], motionAt: cabin, ...holding })
  const followed = held.followedVector([7, 7])
  close(followed.vector, device([8, 0]), "the cabin's own motion")
  assert.deepEqual([followed.layered, followed.astray], [true, false])
  const thin = followedIn({ layers: [1, 0, 0, 0], vectorAt: () => [0, 0], motionAt: cabin, ...faint })
  const through = thin.followedVector([7, 7])
  close(through.vector, thin.decodeVector(thin.encodeVector([0, 0])), "the background's")
  assert.deepEqual([through.layered, through.astray], [false, true])
  // Beside the cabin no layer drew a motion (a particle's light, which draws none): the background's,
  // nothing more.
  const beside = held.followedVector([8, 7])
  close(beside.vector, held.decodeVector(held.encodeVector([0, 0])), "the background's")
  assert.deepEqual([beside.layered, beside.astray], [false, false])
})

test('where no layer drew a motion, a layer adding light there, the history keeps what it keeps on a still image, whether the layers motion is followed or not', () => {
  // A particle's light holding the pixel over a moving background: the same outcome with the layers'
  // word on (a moving image) or off (a still one, or one that drew no motion).
  const smoke = {
    vectorAt: () => device([3, 0]),
    layersAt: () => [0.64, 0.64, 0.64, 1],
    composedAt: () => [0.68, 0.68, 0.68],
  }
  const moving = followedIn({ layers: [1, 0, 0, 0], ...smoke }).followedVector([7, 7])
  const still = followedIn({ layers: [0, 0, 0, 0], ...smoke }).followedVector([7, 7])
  close(moving.vector, still.vector, 'the same vector')
  assert.deepEqual(
    [moving.seen, moving.layered, moving.astray],
    [still.seen, still.layered, still.astray],
  )
  assert.equal(moving.astray, false, 'never read sharp nor its clamp held')
})

test("a layer moving with the scene behind it is neither followed apart nor astray", () => {
  const run = followedIn({
    layers: [1, 0, 0, 0],
    vectorAt: () => device([8, 0]),
    motionAt: () => [8 + 1 / 128, 0, 0, 0],
    layersAt: () => [0.64, 0.64, 0.64, 1],
    composedAt: () => [0.68, 0.68, 0.68],
  })
  const followed = run.followedVector([7, 7])
  close(followed.vector, run.decodeVector(run.encodeVector(device([8, 0]))), "the scene's")
  assert.deepEqual([followed.layered, followed.astray], [false, false])
})

test('the motion view shows how far the vector the history follows moves a pixel: a cabin its own motion', () => {
  type View = Pick<Run, 'encodeVector'> & {
    analysisView: (...args: unknown[]) => number[]
  }
  const motion = (layers: number[]) =>
    runIn<View>(
      {
        layers,
        vectorAt: () => [0, 0],
        motionAt: () => [8, 0, 0, 0],
        layersAt: () => [0.64, 0.64, 0.64, 1],
        composedAt: () => [0.68, 0.68, 0.68],
      },
      wgslSource(rejectShadingShader('rgba8unorm')),
      ['analysisView'],
    ).analysisView(FIRST_ANALYSIS_VIEW + 3, [7, 7], 0, 0, 0, 0, 0, 0)[0]
  assert.equal(+motion([1, 0, 0, 0]).toFixed(6), 0.5, "the cabin's 8 pixels of 16")
  assert.ok(motion([0, 0, 0, 0]) < 0.01, 'where nothing moves, the still background')
  // On a grid of 2×2 the view's texel is a quad: the vector is its closest render texel's, the one
  // the rejection brings the quad's histories along (`quadClosest`).
  assert.ok(
    wgslSource(rejectShadingShader('rgba8unorm')).includes(
      'saturate(length(pixelVelocity(followedVector(quadClosest(c)).vector))',
    ),
  )
})

test('the vector followed reads the translucency as its program reads it everywhere: at the texel itself, or through the size the layers were drawn at', () => {
  const share = (read: string) =>
    `fn layersShareAt(n:vec2i)->f32{return translucencyRatio(textureLoad(current,n,0).rgb,${read});}`
  // A program of the layers the image's size compiles no bilinear read of them, the reprojection's
  // included: the layers' motion is drawn only then (`drawLayerMotion`).
  for (const text of [
    wgslSource(reprojectShader('rgba16float')),
    wgslSource(rejectShadingShader('rgba8unorm')),
  ]) {
    assert.doesNotMatch(text, /reducedLayersAt/)
    assert.ok(text.includes(share('loadHeld(translucency,n)')))
  }
  // A program of the layers drawn smaller reads them through that size, a render texel's centre
  // taken there, never a texel of the smaller layers at a render texel's place.
  const reduced = wgslSource(rejectShadingShader('rgba8unorm', false, undefined, true))
  assert.ok(
    reduced.includes(
      share('reducedLayersAt(translucency,vec2f(n)+0.5,view.render.xy,view.resurrection.zw)'),
    ),
  )
  assert.doesNotMatch(reduced, /loadHeld\(translucency,/)
})

test("a layer moving with the scene behind it at speed is not told apart by the half float its motion is stored in", () => {
  // 40 render pixels an image: a half float holds the layer's motion to a 32nd of a pixel. The layer
  // one store step off the scene's motion moves with it; two pixels off, it moves apart. On a grid of
  // 128 texels, whose vectors' codec holds 40 pixels (about the grid's side): on the 16 of the other
  // rows it holds 16 at most, and the scene's vector read back was those 16, not 40.
  const GRID = 128
  const scene = [(2 * 40) / GRID, 0]
  const probe = followedIn({ grid: GRID, layers: [0, 0, 0, 0], vectorAt: () => scene })
  const behind = (probe.decodeVector(probe.encodeVector(scene))[0] * GRID) / 2
  assert.ok(Math.abs(behind - 40) < 0.01, `the codec holds 40 pixels: ${behind}`)
  const holding = { layersAt: () => [0.64, 0.64, 0.64, 1], composedAt: () => [0.68, 0.68, 0.68] }
  const at = (pixels: number) =>
    followedIn({
      grid: GRID,
      layers: [1, 0, 0, 0],
      vectorAt: () => scene,
      motionAt: () => [pixels, 0, 0, 0],
      ...holding,
    }).followedVector([7, 7])
  const rounded = at(behind + 1 / 32)
  assert.deepEqual([rounded.layered, rounded.astray], [false, false], "the store's step")
  assert.equal(at(behind + 2).layered, true, 'two pixels apart')
})
