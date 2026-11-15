// The screen's far trace of a reflected ray (`reflectionDistant`, `seen.ts`): which rays cast it. Shipped WGSL run as JavaScript
// (`shaderRun`), the linear walk of the screen and the lit image it lands on standing in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { REFLECTION_COUNTS } from './constants.ts'
import { reflectionStagesWgsl } from './wgsl.ts'
import { reflectionSceneTraceWgsl } from './sceneTrace.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { origin, ahead } from './rayPoints.fixture.ts'

const PROGRAM = wgslModule(
  reflectionStagesWgsl(1, reflectionSceneTraceWgsl(WORD_LIGHT_FORMAT, false)),
)

/** What a far trace is run with: whether the settings turn it on (`REFLECTION_DISTANT_TRACES`), and whether the screen is traced this
 *  image (`ReflectionView.traced.x`). */
type FarTrace = { on?: boolean; screen?: boolean }

/** The far trace of a ray from `origin` along `ahead`, looking from where it leaves the field, 800 m on, to 2 km: its answer, and the
 *  walks of the screen it cast (`reflectionLinearTrace`), each landing on a surface whose lit image holds (1, 2, 3). */
function farTrace({ on = true, screen = true }: FarTrace = {}) {
  let walks = 0
  const run = shaderRun<{
    reflectionDistant: (
      P: Vec3,
      N: Vec3,
      lobe: object,
      coord: number[],
    ) => { color: Vec3; hit: boolean }
  }>(PROGRAM, ['reflectionDistant'], {
    reflectionView: { reach: [0, 2000, 0, 0], traced: [screen ? 1 : 0, 0, 0, 0] },
    reflectionDone: (bit: number) => on || bit !== REFLECTION_COUNTS.REFLECTION_DISTANT_TRACES,
    reflectionDistantStart: () => 800,
    reflectionRayBias: () => 0,
    reflectionRaySpan: () => ({ end: 1 }),
    reflectionEdgeNoise: () => 0.5,
    reflectionLinearTrace: () => {
      walks++
      return [3, 4, 1]
    },
    hizPlane: () => [1, 0, 0],
    reflectionSeenAnswer: () => ({ color: [1, 2, 3], hit: true, distance: 0 }),
  })
  const answer = run.reflectionDistant(origin, [0, 1, 0], { R: ahead, rough: 0 }, [0, 0])
  return { hit: answer.hit, color: answer.color, walks }
}

test('the far trace reads the screen only on an image whose screen is traced, as the screen stage does (kills: reflectionDistant not reading ReflectionView.traced.x)', () => {
  assert.deepEqual(farTrace(), { hit: true, color: [1, 2, 3], walks: 1 })
  // The view cut, no lit image held, or no depth drawn: the lit image held then describes another view, or none.
  assert.deepEqual(farTrace({ screen: false }), { hit: false, color: [0, 0, 0], walks: 0 })
  // The settings turn it off: none either.
  assert.deepEqual(farTrace({ on: false }), { hit: false, color: [0, 0, 0], walks: 0 })
})
