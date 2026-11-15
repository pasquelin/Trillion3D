// What a reflection's ray that meets no surface reaches (`reflectionMiss`, through the scene stage `reflectionSceneStage`, shipped WGSL run
// as JavaScript by `shaderRun`): what a camera ray along it shows — the sky light where one shines, else the world's background
// (`ReflectionView.background`) —, never black over a world whose background is not; in a closed room every ray meets a wall and the
// background shows nowhere (#1598). Mutant: `reflectionMiss` as `reflectionEnvironment(R,rough)` alone (black without a sky light), red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { reflectionStagesWgsl } from './wgsl.ts'
import { reflectionSceneTraceWgsl } from './sceneTrace.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { origin, ahead } from './rayPoints.fixture.ts'

const PROGRAM = wgslModule(
  reflectionStagesWgsl(1, reflectionSceneTraceWgsl(WORD_LIGHT_FORMAT, false)),
)
const BACKGROUND = [0.11, 0.11, 0.11]
const WALL = [0.3, 0.25, 0.2]
const SKY = [0.2, 0.4, 0.8]

type End = { radiance: number[]; hit: boolean }

/** The scene stage's end of a ray along `ahead` whose march meets a wall (`wall`), leaves the scene (`open`) or neither — the scene left
 *  it unsettled —, a sky light shining or not. */
function sceneEnd(scene: { wall?: boolean; open?: boolean }, skyLight = false): End {
  const run = shaderRun<{
    reflectionSceneStage: (
      P: Vec3,
      N: Vec3,
      lobe: object,
      begin: number,
      coord: number[],
      cone: number,
      firstPerson: boolean,
    ) => End
  }>(PROGRAM, ['reflectionSceneStage'], {
    reflectionView: { light: [40, 0, 0, 0], background: [...BACKGROUND, 0], march: [0, 0, 0, 0] },
    reflectionSceneTrace: () => ({
      answer: { color: WALL, hit: !!scene.wall, distance: 5 },
      open: !!scene.open,
    }),
    reflectionRayLobe: (lobe: { R: Vec3 }) => ({ R: lobe.R, rough: 0 }),
    reflectionDistant: () => ({ color: [0, 0, 0], hit: false }),
    reflectionSkylightLeak: () => [0, 0, 0],
    reflectionFogged: (c: number[]) => c,
    reflectionFar: () => 2000,
    skyLightApplied: () => skyLight,
    skyLightReflection: () => SKY,
  })
  return run.reflectionSceneStage(origin, [0, 1, 0], { R: ahead }, 1, [0, 0], 0, false)
}

test('a ray that leaves a world with no sky light reaches its background, settled by the scene or not; under a sky light, the sky', () => {
  for (const scene of [{ open: true }, {}]) {
    assert.deepEqual(Array.from(sceneEnd(scene).radiance), BACKGROUND, `${JSON.stringify(scene)}`)
    assert.deepEqual(
      Array.from(sceneEnd(scene, true).radiance),
      SKY,
      `${JSON.stringify(scene)}, a sky light`,
    )
  }
})

test('in a closed room every ray meets a wall: the wall it meets, never the background', () => {
  for (const skyLight of [false, true]) {
    const end = sceneEnd({ wall: true }, skyLight)
    assert.equal(end.hit, true)
    assert.deepEqual(Array.from(end.radiance), WALL)
  }
})
