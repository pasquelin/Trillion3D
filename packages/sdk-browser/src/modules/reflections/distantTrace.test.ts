// The screen's far trace of a reflected ray (`reflectionDistant`, `seen.ts`): which rays cast it. Shipped WGSL run as JavaScript
// (`shaderRun`), the linear walk of the screen and the lit image it lands on standing in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { REFLECTION_COUNTS } from '../../lighting/reflections/constants.ts'
import { createReflectionSettingsReader } from '../../lighting/reflections/settings.ts'
import { reflectionStagesWgsl } from '../../lighting/reflections/wgsl.ts'
import { reflectionSceneTraceWgsl } from './sceneTrace.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { origin, ahead } from '../../lighting/reflections/rayPoints.fixture.ts'

const PROGRAM = wgslModule(
  reflectionStagesWgsl(1, reflectionSceneTraceWgsl(WORD_LIGHT_FORMAT, false)),
)

/** What a far trace is run with: whether the settings turn it on (`REFLECTION_DISTANT_TRACES`), whether the screen is traced this
 *  image (`ReflectionView.traced.x`), whether the ray reads the radiance cache past its distance (`reflectionCached`), the metres the
 *  screen walked it (`walked`, 30 by default: it gave the ray up there) and the ray's longest (`reflectionFar`, 2 km by default). */
type FarTrace = {
  on?: boolean
  screen?: boolean
  cached?: boolean
  walked?: number
  longest?: number
}

/** The far trace of a ray from `origin` along `ahead`, looking from where it leaves the field, 800 m on, to 2 km: its answer, and the
 *  walks of the screen it cast (`reflectionLinearTrace`), each landing on a surface whose lit image holds (1, 2, 3). */
function farTrace(options: FarTrace = {}) {
  const { on = true, screen = true, cached = false, walked = 30, longest = 2000 } = options
  let walks = 0
  const run = shaderRun<{
    reflectionDistant: (
      P: Vec3,
      N: Vec3,
      lobe: object,
      walked: number,
      coord: number[],
    ) => { color: Vec3; hit: boolean }
  }>(PROGRAM, ['reflectionDistant'], {
    reflectionView: { reach: [0, 2000, 0, 0], traced: [screen ? 1 : 0, 0, 0, 0] },
    reflectionDone: (bit: number) => on || bit !== REFLECTION_COUNTS.REFLECTION_DISTANT_TRACES,
    reflectionCached: cached,
    reflectionFar: () => longest,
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
  const answer = run.reflectionDistant(origin, [0, 1, 0], { R: ahead, rough: 0 }, walked, [0, 0])
  return { hit: answer.hit, color: answer.color, walks }
}

/** A far trace that cast nothing. */
const NONE = { hit: false, color: [0, 0, 0], walks: 0 }

test('the far trace reads the screen only on an image whose screen is traced, as the screen stage does (kills: reflectionDistant not reading ReflectionView.traced.x)', () => {
  assert.deepEqual(farTrace(), { hit: true, color: [1, 2, 3], walks: 1 })
  // The view cut, no lit image held, or no depth drawn: the lit image held then describes another view, or none.
  assert.deepEqual(farTrace({ screen: false }), NONE)
  // The settings turn it off: none either.
  assert.deepEqual(farTrace({ on: false }), NONE)
})

test('a mirror’s ray takes the far trace while the radiance cache is on, the default, as with it off (kills: the cache clearing distantTraces in marchOf, reflectionOptions.ts)', () => {
  const read = createReflectionSettingsReader()
  for (const reflectionRadianceCache of [true, false])
    assert.equal(
      read({ reflectionRadianceCache }).distantTraces,
      true,
      `${reflectionRadianceCache}`,
    )
  // The view carries the flag: a ray the cache does not shorten, which the screen gave up 30 m along, walks the screen past the
  // field and lands.
  assert.deepEqual(farTrace(), { hit: true, color: [1, 2, 3], walks: 1 })
})

test('a ray that reads the radiance cache casts no far trace, the setting on: the cache answers it past its distance (kills: reflectionDistant not reading reflectionCached)', () => {
  assert.deepEqual(farTrace({ cached: true }), NONE)
  assert.deepEqual(farTrace({ cached: true, walked: 0 }), NONE, 'nor one the screen never walked')
})

test('a ray the screen walked as far as the far trace looks, or to its own end, casts none: the screen proved it clear there (kills: reflectionDistant not reading how far the screen walked, or not its longest; reflectionSceneStage handing it anything but begin)', () => {
  // Walked to 2 km, where the far trace stops.
  assert.deepEqual(farTrace({ walked: 2000 }), NONE)
  // Walked to the end of a ray 1.5 km long, short of where the far trace would stop.
  assert.deepEqual(farTrace({ walked: 1500, longest: 1500 }), NONE)
  // Short of either, it walks: a ray given up behind a surface, past its iterations, at the image's edge, or never walked.
  assert.equal(farTrace({ walked: 1499, longest: 1500 }).walks, 1)
  assert.equal(farTrace({ walked: 1999 }).walks, 1)
  assert.equal(farTrace({ walked: 0 }).walks, 1)
  // The scene stage tells it how far the screen walked the ray: the distance the stage begins at.
  assert.ok(PROGRAM.includes('let far=reflectionDistant(P,N,reflectionRayLobe(lobe),begin,coord);'))
})
