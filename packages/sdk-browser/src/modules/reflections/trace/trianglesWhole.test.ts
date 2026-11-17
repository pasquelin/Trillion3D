// Which rays the scene's triangles answer whole (`reflectionTrianglesWhole`, `trace.ts`), the shipped WGSL run in JavaScript by `shaderRun`: on an
// image whose triangles stage runs (`REFLECTION_SCENE_TRIANGLES`), the opaque layer's rays whose lobe they show sharp (`reflectionShownSharp`,
// `lighting/reflections/seen.ts`: smooth, near the eye), so that the outline of what a sharp ray meets is one stage's at every pixel and image;
// every other ray goes through the screen first. And how the stages hand such a ray on: the screen marches none of it and lists it with the
// word that says so, the meshes' fields stage leaves it, the scene stage lists it for the triangles, whose walk is whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { REFLECTION_COUNTS } from '../../../lighting/reflections/constants.ts'
import { MESHES_PROGRAM } from './meshesRun.fixture.ts'
import { REFLECTION_TRIANGLES_WHOLE } from './meshesWgsl.ts'
import { reflectionTraceShader } from './trace.ts'

const TRIANGLES = REFLECTION_COUNTS.REFLECTION_SCENE_TRIANGLES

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

test('the stages hand a whole ray on: no screen march, its own word in the list, left by the meshes’ fields, listed for the triangles, a whole walk', () => {
  const code = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT)
  assert.ok(code.includes('begun.aimed.live=begun.aimed.live&&!begun.whole;'), 'no march')
  assert.ok(
    code.includes(
      `if(begun.whole){return ReflectionMissed(vec2u(g.x|(g.y<<16u),${REFLECTION_TRIANGLES_WHOLE}),true);}`,
    ),
    'listed with its word, before any screen answer',
  )
  assert.ok(
    MESHES_PROGRAM.includes(`wants=entry.y!=${REFLECTION_TRIANGLES_WHOLE}&&`),
    'none of the meshes’ fields stage',
  )
  assert.ok(
    code.includes(
      `if(missed.y==${REFLECTION_TRIANGLES_WHOLE}){reflectionListTriangles(missed.x);return;}`,
    ),
    'listed for the triangles by the scene stage, which answers nothing of it',
  )
  const triangles = reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT)
  assert.doesNotMatch(
    triangles,
    /reflectionWalkStopped|ST_SHORT_WALK\)/,
    'a whole walk, every ray answered',
  )
})
