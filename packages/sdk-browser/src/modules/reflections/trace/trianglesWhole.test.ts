// Which rays the scene's triangles answer whole (`reflectionTrianglesWhole`, `trace.ts`), the shipped WGSL run in JavaScript by `shaderRun`: on an
// image whose triangles stage runs (`REFLECTION_SCENE_TRIANGLES`), the opaque layer's rays whose lobe they show sharp (`reflectionShownSharp`,
// `lighting/reflections/seen.ts`: smooth, near the eye), so that the outline of what a sharp ray meets is one stage's at every pixel and image;
// every other ray goes through the screen first. And how such a ray is handed on: the ray generation marks its depth's lowest bit and lists it
// for the triangles, one append a tile; the screen stage leaves it, so the meshes' fields stage and the field's scene stage never see it; the
// triangles' walk is whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { REFLECTION_COUNTS } from '../../../lighting/reflections/constants.ts'
import { REFLECTION_TRACE_BINDINGS as B } from '../../../lighting/reflections/trace/traceBindings.ts'
import { reached } from '../../../lighting/reflections/trace/traceLayouts.fixture.ts'
import { MESHES_PROGRAM } from './meshesRun.fixture.ts'
import { reflectionTraceShader } from './trace.ts'

const TRIANGLES = REFLECTION_COUNTS.REFLECTION_SCENE_TRIANGLES
const PROGRAM = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT)
/** The bits of a depth of 0.25, its lowest clear. */
const DEPTH = 0x3e800000

/** Whether the pixel of top roughness `rough`, `eye` metres from the eye, on the surface `layer` (0 the opaque one), sends its ray whole to the
 *  triangles on an image whose triangles stage runs where `runs`; the pixel's noise is a half. */
function whole({ rough = 0, eye = 10, runs = true, layer = 0 } = {}) {
  const run = shaderRun<{ reflectionTrianglesWhole: (own: object, g: number[]) => boolean }>(
    MESHES_PROGRAM,
    ['reflectionTrianglesWhole'],
    {
      REFLECTION_LAYER: layer,
      reflectionDone: (bit: number) => bit !== TRIANGLES || runs,
      viewEyeDistance: () => eye,
      reflectionEdgeNoise: () => 0.5,
    },
  )
  return run.reflectionTrianglesWhole({ P: [0, 0, 0], top: rough }, [3, 4])
}

// Mutants: the rule without the image's flag (the `runs: false` case turns red), without the lobe's sharpness (the rough and far cases).
test('a sharp ray of the opaque layer goes whole to the triangles where their stage runs this image, and only there', () => {
  assert.equal(whole(), true, 'a mirror 10 m off')
  assert.equal(
    whole({ runs: false }),
    false,
    'no triangles this image: the screen first, as before',
  )
  assert.equal(whole({ rough: 0.5 }), false, 'a rough lobe: its light, through the screen')
  assert.equal(whole({ eye: 200 }), false, 'a mirror past the triangles’ reach')
  assert.equal(whole({ layer: 1 }), false, 'the transparents’ front surface')
})

/** The texel (3, 4) the ray generation writes for a pixel 0.25 deep whose ray goes whole where `sent`: whether it lists it, and the depth word. */
function generated(sent: boolean) {
  const stores: { layer: number; value: number[] }[] = []
  const run = shaderRun<{ generateTexel: (g: number[], layer: number) => boolean }>(
    PROGRAM,
    ['generateTexel'],
    {
      surfaceRays: undefined,
      reflectionPickedPixel: () => [6, 8],
      surfaceFlagsAt: () => 0,
      surfaceReflects: () => true,
      reflectionPixelTraces: () => true,
      reflectingPixelAt: () => ({ z: 0.25, flags: 0 }),
      reflectionTrianglesWhole: () => sent,
      reflectionSampleAt: () => [0.5, 0.5],
      reflectionCastRay: () => ({ R: [0, 0, 1] }),
      reflectionCastCone: () => 0.5,
      isFirstPerson: () => false,
      textureStore: (_: unknown, _at: number[], layer: number, value: number[]) =>
        stores.push({ layer, value }),
    },
  )
  const listed = run.generateTexel([3, 4], 0)
  return { listed, depth: stores.find(({ layer }) => layer === 0)!.value[0]! }
}

/** Whether the screen stage marches the texel whose depth word is `word`. */
const marched = (word: number) =>
  shaderRun<{ traceScreenBegin: (g: number[], layer: number) => { valid: boolean } }>(
    PROGRAM,
    ['traceScreenBegin'],
    {
      surfaceRays: undefined,
      textureLoad: () => [word, 0, 0, 0],
      reflectionPickedPixel: () => [6, 8],
      surfaceFlagsAt: () => 0,
      reflectingPixelAt: () => ({ P: [0, 0, 0], topN: [0, 0, 1] }),
      reflectionStoredRay: () => ({ ray: {} }),
      reflectionScreenBegin: () => ({ live: true }),
    },
  ).traceScreenBegin([3, 4], 0).valid

// Mutants: the generation storing the depth without the mark, or not returning it (the listing's `whole`); the screen stage marching a ray
// whose depth is marked.
test('the ray generation marks a whole ray’s depth and lists it; the screen stage marches none of it', () => {
  assert.deepEqual(generated(true), { listed: true, depth: DEPTH | 1 }, 'its depth’s lowest bit')
  assert.deepEqual(generated(false), { listed: false, depth: DEPTH }, 'a ray the screen marches')
  assert.equal(marched(DEPTH), true, 'the screen’s')
  assert.equal(marched(DEPTH | 1), false, 'the triangles’ alone: no march, no ray missed')
})

test('a whole ray is listed by its tile’s one append, which neither the screen stage nor the field’s scene stage holds; the triangles’ walk is whole', () => {
  assert.ok(
    PROGRAM.includes('if(whole){refinedOut.entries[listedBase+slot]=vec2u(id.x|(id.y<<16u),0u);}'),
    'the generation lists it',
  )
  assert.ok(reached(PROGRAM, 'generateRays').has(B.refinedOut))
  for (const entry of ['traceScreen', 'traceScene'])
    assert.ok(!reached(PROGRAM, entry).has(B.refinedOut), `${entry} lists none`)
  assert.ok(
    !MESHES_PROGRAM.includes('reflectionListTriangles'),
    'the field’s scene stage forwards none',
  )
  const triangles = reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT)
  assert.doesNotMatch(
    triangles,
    /reflectionWalkStopped|ST_SHORT_WALK\)/,
    'a whole walk, every ray answered',
  )
})
