// What the tests of the scene stage through the scene's triangles share (`sceneTraceHardware.test.ts`): the shipped WGSL run as JavaScript
// (`shaderRun`) with the scene trace and the imprints' read standing in as each test says.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { MISS, type Hit } from '../../lighting/rays/sceneTrace/sceneTraceHit.fixture.ts'
import { REFLECTION_FATES } from '../../lighting/reflections/censusWgsl.ts'
import { REFLECTION_COUNTS } from '../../lighting/reflections/constants.ts'
import { reflectionHitWords } from '../../lighting/reflections/grids.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { reflectionSceneTraceHardwareWgsl } from './sceneTraceHardware.ts'

/** The grid the hits' buffer is laid over. */
const GRID = [8, 8]

export const HIT: Hit = {
  ...MISS,
  hit: true,
  distance: 2.5,
  placement: 7,
  object: 9,
  normal: [0, 1, 0],
}

/** The biases of the view (`ReflectionView.hardware`): 1 mm along the ray, 1 mm off the surface, 8 cm of pullback, 10 cm of depth bias. */
const HARDWARE = [0.001, 0.001, 0.08, 10]

/** The light a surface no imprint lights is taken to give, where the stage asks for it (`reflectionUncardedLight`, its own proof `sceneStage.test.ts`'s). */
export const UNCARDED: Vec3 = [0.1, 0.2, 0.3]

/** What the stage asks and answers: `trace` the scene trace's answer, `complete` whether it was whole, `light` what the imprints give the hit
 *  (none: no imprint gives any), `screen` whether the screen is traced, `held` the lit image's light of the hit and its weight there. */
export function stage(
  options: {
    trace?: Hit
    complete?: boolean
    light?: Vec3 | null
    traces?: boolean
    screen?: boolean
    held?: number[]
    longest?: number
    hardware?: number[]
  } = {},
) {
  const {
    trace = MISS,
    complete = true,
    light = [1, 2, 3],
    traces = true,
    screen = false,
    held = [0, 0, 0, 0],
    longest = 200,
    hardware = HARDWARE,
  } = options
  const asked: { ray?: Record<string, unknown>; imprints?: unknown[]; seen?: unknown[] } = {}
  const flags =
    (traces ? REFLECTION_COUNTS.REFLECTION_SCENE_TRACES : 0) |
    (screen ? REFLECTION_COUNTS.REFLECTION_SCREEN_TRACES : 0)
  const run = shaderRun<{
    reflectionSceneTrace: (
      P: Vec3,
      N: Vec3,
      lobe: object,
      begin: number,
      coord: number[],
      cone: number,
      firstPerson: boolean,
    ) => { answer: { color: Vec3; hit: boolean; distance: number }; open: boolean }
    reflectionSceneHitStore: (
      P: Vec3,
      N: Vec3,
      R: Vec3,
      begin: number,
      coord: number[],
      firstPerson: boolean,
    ) => void
    reflectionLobeOf: (R: Vec3, alpha: number, lobe: number[]) => object
    reflectionDistantStart: (P: Vec3, R: Vec3, stop: number) => number
    testFate: () => number
    testWork: () => number
  }>(
    `${wgslModule(reflectionSceneTraceHardwareWgsl(WORD_LIGHT_FORMAT))}
fn testFate()->u32{return reflectionFate;}
fn testWork()->u32{return reflectionWork;}`,
    [
      'reflectionSceneTrace',
      'reflectionSceneHitStore',
      'reflectionLobeOf',
      'reflectionDistantStart',
      'testFate',
      'testWork',
    ],
    {
      reflectionGridSize: () => GRID,
      reflectionHits: new Array(GRID[0] * GRID[1] * reflectionHitWords(false)).fill(0),
      reflectionView: {
        hardware,
        march: [0, 0, 0, longest],
        scene: [0, 0, flags, 0],
        translucent: [0, 0, 0, 0],
      },
      reflectionDone: (bit: number) =>
        (flags & bit) !== 0 || bit === REFLECTION_COUNTS.REFLECTION_HI_RES_SURFACE,
      reflectionFar: () => longest,
      reflectionFate: 0,
      reflectionWork: 0,
      reflectionOrigin: [0, 0, 0],
      view: { display: [0, 10, 0, 0] },
      stParams: { cullRadius: 300 },
      stTrace: (traced: Record<string, unknown>) => ((asked.ray = traced), trace),
      stSteps: 9,
      stComplete: complete,
      scHitPlacement: (object: number) => object + 100,
      scPlacementMeshImprints: (instance: number) => instance + 1000,
      scEvaluateMeshImprints: (...args: unknown[]) => (
        (asked.imprints = args),
        { radiance: light ?? [0, 0, 0], valid: light !== null }
      ),
      reflectionUncardedLight: () => UNCARDED,
      reflectionHitSpread: (cone: number) => cone,
      // The lit image is read once for the mark and for what the hit shows: `held`.
      reflectionEdgeNoise: () => 0.5,
      reflectionLitHolds: () => held,
      reflectionSeenFrom: (...args: unknown[]) => ((asked.seen = args), args[0]),
    },
  )
  const walk = (begin = 0, cone = 0.05, normal: Vec3 = [0, 1, 0], firstPerson = false) => {
    const lobe = run.reflectionLobeOf([1, 0, 0], 0, [0, 0, 0, 0])
    // The trace keeps the triangle its ray meets at the texel, the answer reads it back (the two kernels of the stage).
    run.reflectionSceneHitStore([11, 2, 3], normal, [1, 0, 0], begin, [5, 6], firstPerson)
    const out = run.reflectionSceneTrace([11, 2, 3], normal, lobe, begin, [5, 6], cone, firstPerson)
    return { ...out, fate: REFLECTION_FATES[run.testFate()], work: run.testWork() }
  }
  return Object.assign(walk, { asked, run })
}
