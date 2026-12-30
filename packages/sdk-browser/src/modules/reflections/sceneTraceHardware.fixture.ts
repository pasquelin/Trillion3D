// What the tests of the scene stage through the scene's triangles share (`sceneTraceHardware.test.ts`): the shipped WGSL run as JavaScript
// (`shaderRun`) with the scene trace and the imprints' read standing in as each test says.
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { MISS, type Hit } from '../../lighting/rays/sceneTrace/sceneTraceHit.fixture.ts'
import { REFLECTION_FATES } from '../../lighting/reflections/censusWgsl.ts'
import { REFLECTION_COUNTS } from '../../lighting/reflections/constants.ts'
import { reflectionHitWords } from '../../lighting/reflections/grids.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { DIRECT_LIGHT_WGSL } from '../../lighting/direct/lightWgsl.ts'
import {
  TRACED_MATERIAL_WORDS,
  writeTracedMaterial,
} from '../../lighting/rays/sceneTrace/materialWords.ts'
import { testLight } from '../../lighting/direct/testLight.fixture.ts'
import { SCENE_CULL_HIGH, SCENE_CULL_WORDS } from '../../lighting/rays/sceneTrace/sceneTraceWgsl.ts'
import { LIGHT_FLAG, LIGHT_KIND } from '../../../../sdk-core/src/scene/light/contracts.ts'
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

/** The average albedo such a surface reflects the sun by (`ReflectionView.leak.w`). */
export const ALBEDO = 0.25

/** The sun straight above, its colour [1, 0.5, 0.25] at a strength of 4: `half` the larger half side of the object the ray meets, `blocked` whether
 *  something stands between them, `casts` whether the sun casts shadows (it does unless said), `colour` the constant base colour of the object, none
 *  where a map makes it, `shown` whether the screen shows the hit. */
export interface Sun {
  half: number
  blocked?: boolean
  casts?: boolean
  /** How much of a metal the thing met is. */
  metalness?: number
  colour?: Vec3
  shown?: boolean
  /** How far the ray goes, the trace's own distance unless said. */
  far?: number
}
const sunKind = (sun?: Sun) =>
  new Float32Array(
    new Uint32Array([LIGHT_KIND.directional | (sun?.casts === false ? 0 : LIGHT_FLAG.castsShadow)])
      .buffer,
  )[0]!

/** Where the fixture's table holds the boxes of the placements and their materials, past its one record of zeros. */
const CULL_WORD = 1000
const MATERIAL_WORD = 2000
/** The scene trace's table of the object `HIT` met: its box and its material's words. */
function tableOf(sun?: Sun) {
  const table = new Uint32Array(3000)
  const floats = new Float32Array(table.buffer)
  floats[CULL_WORD + HIT.placement * SCENE_CULL_WORDS + SCENE_CULL_HIGH + 1] = (sun?.half ?? 0) * 2
  const { colour, metalness = 0 } = sun ?? {}
  writeTracedMaterial(floats, MATERIAL_WORD + HIT.placement * TRACED_MATERIAL_WORDS, {
    baseColor: colour ?? [1, 1, 1],
    map: colour ? undefined : {},
    metalness,
    roughness: 1,
    emissive: [0, 0, 0],
    opacity: 1,
  })
  return table
}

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
    sun?: Sun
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
    sun,
  } = options
  const view = { image: 0, temporal: [0, 0, 0, 0] }
  const sunLight = testLight({ colorIntensity: [1, 0.5, 0.25, 4], params: [sunKind(sun), 0, 0, 0] })
  /** The box, its two corners, something that moved stands in now, and the one it stood in before. */
  let mover: readonly (readonly [Vec3, Vec3])[] = []
  const asked: {
    ray?: Record<string, unknown>
    toSun?: Record<string, unknown>
    imprints?: unknown[]
    seen?: unknown[]
  } = {}
  const table = tableOf(sun)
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
    reflectionSceneSunStore: (
      P: Vec3,
      N: Vec3,
      R: Vec3,
      begin: number,
      coord: number[],
      firstPerson: boolean,
    ) => void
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
    testShare: (texel: number[]) => number
  }>(
    `${wgslModule(DIRECT_LIGHT_WGSL, reflectionSceneTraceHardwareWgsl(WORD_LIGHT_FORMAT))}
fn testFate()->u32{return reflectionFate;}
fn testWork()->u32{return reflectionWork;}
fn testShare(texel:vec2u)->f32{return reflectionHitSunShare(texel,reflectionHits[reflectionHitAt(texel)]);}`,
    [
      'reflectionSceneTrace',
      'reflectionSceneHitStore',
      'reflectionSceneSunStore',
      'reflectionLobeOf',
      'reflectionDistantStart',
      'testFate',
      'testWork',
      'testShare',
    ],
    {
      reflectionGridSize: () => GRID,
      reflectionHits: new Array(GRID[0] * GRID[1] * reflectionHitWords(false)).fill(0),
      reflectionView: Object.assign(view, {
        hardware,
        march: [0, 0, 0, longest],
        scene: [0, 0, flags, 0],
        translucent: [0, 0, 0, 0],
        leak: [0, 0, 0, ALBEDO],
        // The last image's camera held every point at its middle.
        radianceViewProj: new Mat([...new Array(15).fill(0), 1]),
        imprintLeast: 0.02,
        imprintLeastSide: 0,
      }),
      directLights: {
        forwardRank: sun ? 1 : 0,
        items: [sunLight],
        atmosphere: new Array(32).fill([-1, -1, -1, -1]),
      },
      moverList: { held: [1, 0, 0, 0] },
      moverLow: () => mover[0]![0],
      moverHigh: () => mover[0]![1],
      moverLowBefore: () => mover[1]![0],
      moverHighBefore: () => mover[1]![1],
      reflectionDone: (bit: number) =>
        (flags & bit) !== 0 || bit === REFLECTION_COUNTS.REFLECTION_HI_RES_SURFACE,
      reflectionFar: () => longest,
      reflectionFate: 0,
      reflectionWork: 0,
      reflectionOrigin: [0, 0, 0],
      view: { display: [0, 10, 0, 0] },
      stParams: {
        cullRadius: 300,
        placements: 8,
        cullWord: CULL_WORD,
        materialWord: MATERIAL_WORD,
      },
      stTable: table,
      stVec3: (at: number) => [...new Float32Array(table.buffer, at * 4, 3)],
      reflectionOnScreen: () => ({ whole: !!sun?.shown }),
      stTrace: (traced: Record<string, unknown> & { direction: Vec3 }) => {
        // The ray of the walk goes along x, the one to the sun straight up.
        if (traced.direction[0] === 1)
          return (
            (asked.ray = traced),
            { ...trace, record: 0, distance: sun?.far ?? trace.distance }
          )
        asked.toSun = traced
        return { ...MISS, hit: !!sun?.blocked }
      },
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
  const walk = (
    begin = 0,
    cone = 0.05,
    normal: Vec3 = [0, 1, 0],
    firstPerson = false,
    texel: readonly [number, number] = [5, 6],
  ) => {
    const lobe = run.reflectionLobeOf([1, 0, 0], 0, [0, 0, 0, 0])
    // The trace keeps the triangle its ray meets at the texel, the answer reads it back (the two kernels of the stage).
    run.reflectionSceneHitStore([11, 2, 3], normal, [1, 0, 0], begin, [...texel], firstPerson)
    run.reflectionSceneSunStore([11, 2, 3], normal, [1, 0, 0], begin, [...texel], firstPerson)
    const out = run.reflectionSceneTrace(
      [11, 2, 3],
      normal,
      lobe,
      begin,
      [...texel],
      cone,
      firstPerson,
    )
    return { ...out, fate: REFLECTION_FATES[run.testFate()], work: run.testWork() }
  }
  /** The image the next rays are cast in, and what moved in it. */
  const atImage = (image: number, moved: typeof mover = [], missed = false) => {
    view.image = image
    view.temporal[3] = moved.length ? 16 : missed ? 32 : 0
    mover = moved
  }
  /** The share of the sun the record of `texel` takes. */
  const share = (texel: readonly [number, number]) => run.testShare([...texel])
  return Object.assign(walk, { asked, run, atImage, share, sunLight })
}
