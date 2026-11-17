// A hit lit again on a placement that moved (#1599): the lit answer writes over the texel the triangles' answer told a mover's
// (`reflectionTrianglesFresh`), so the answer marks the hit's record where it stands in a mover's box (`REFLECTION_HIT_MOVER`,
// `reflectionHardwareHit`) and the lit answer tells it from there (`litFinishAt`) — without it, under the hit lighting, a moving block's
// reflection stayed in the histories behind it. The shipped WGSL run in JavaScript (`shaderRun`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { REFLECTION_HIT_LIT, REFLECTION_HIT_MOVER } from '../../../lighting/rays/hit/constants.ts'
import { MISS, type Hit } from '../../../lighting/rays/sceneTrace/sceneTraceHit.fixture.ts'
import { REFLECTION_COUNTS } from '../../../lighting/reflections/constants.ts'
import { reflectionHitWords } from '../../../lighting/reflections/grids.ts'
import { reflectionSceneTraceHardwareWgsl } from '../sceneTraceHardware.ts'
import { finished, texel } from '../trace/ownRaysLit.fixture.ts'

const MODULE = wgslModule(
  reflectionSceneTraceHardwareWgsl(WORD_LIGHT_FORMAT, undefined, undefined, true),
)
const GRID = [8, 8]
const COORD = [5, 6]
const RECORD = (COORD[1]! * GRID[0]! + COORD[0]!) * reflectionHitWords(true)
const HIT: Hit = { ...MISS, hit: true, distance: 2.5, placement: 7, object: 9, normal: [0, 1, 0] }
/** A found hit whose walk took nine steps: its record's first word as the trace stores it. */
const FOUND = 1 | (9 << 1)
const marks = (...bits: number[]) => bits.reduce((word, bit) => (word | bit) >>> 0, FOUND)

/** The first word of the record of the hit the scene stage's lit program keeps at a grid texel, as the trace stored it (`stored`) and after the
 *  answer shaded it (`word`), and the points the movers' boxes were asked: a hit no card lights where `dark` (so it is lit again), a
 *  translucent one where `translucent` (the trace marks it), in a mover's box where `mover`, its walk `steps` long. */
function shaded(options: {
  dark?: boolean
  translucent?: boolean
  mover?: boolean
  steps?: number
}) {
  const { dark = false, translucent = false, mover = true, steps = 9 } = options
  const hits: number[] = new Array(GRID[0]! * GRID[1]! * reflectionHitWords(true)).fill(0)
  const asked: number[][] = []
  const flags = REFLECTION_COUNTS.REFLECTION_SCENE_TRACES
  const run = shaderRun<{
    reflectionSceneHitStore: (
      P: Vec3,
      N: Vec3,
      R: Vec3,
      begin: number,
      coord: number[],
      firstPerson: boolean,
    ) => void
    reflectionHardwareHit: (
      origin: Vec3,
      R: Vec3,
      hit: Hit,
      coord: number[],
      cone: number,
    ) => unknown
  }>(MODULE, ['reflectionSceneHitStore', 'reflectionHardwareHit'], {
    reflectionGridSize: () => GRID,
    reflectionHits: hits,
    reflectionView: {
      hardware: [0.001, 0.001, 0.08, 10],
      march: [0, 0, 0, 200],
      scene: [0, 0, flags, 0],
      translucent: [0, 0, 0, 0],
    },
    reflectionDone: (bit: number) => (flags & bit) !== 0,
    reflectionFar: () => 200,
    reflectionFate: 0,
    reflectionWork: 0,
    reflectionOrigin: [0, 0, 0],
    view: { display: [0, 10, 0, 0] },
    stParams: { cullRadius: 300 },
    stTrace: () => HIT,
    stSteps: steps,
    stComplete: true,
    scHitPlacement: (object: number) => object + 100,
    scPlacementMeshCards: (instance: number) => instance + 1000,
    scEvaluateMeshCards: () => ({ radiance: [1, 2, 3], valid: !dark }),
    reflectionUncardedLight: () => [0.1, 0.2, 0.3],
    reflectionHitSpread: (cone: number) => cone,
    reflectionSeenFrom: (given: Vec3) => given,
    hitLightOn: () => true,
    hitLightForced: () => false,
    hitLightRefractions: () => 1,
    litMaterialKey: () => 0,
    litTranslucent: () => translucent,
    reflectionMoverHolds: (H: number[]) => (asked.push(H.map((v) => +v.toFixed(3))), mover),
  })
  run.reflectionSceneHitStore([11, 2, 3], [0, 1, 0], [1, 0, 0], 0, COORD, false)
  const stored = hits[RECORD]! >>> 0
  run.reflectionHardwareHit([11, 2, 3], [1, 0, 0], HIT, COORD, 0.05)
  return { stored, word: hits[RECORD]! >>> 0, asked }
}

// Behaviour: a hit to be lit again — one no card lights, or a translucent one the trace marked — is marked a mover's in its record where its
// point stands in the box of a placement that moved; not elsewhere; and a hit the cards light, never lit again, asks nothing: the triangles'
// answer keeps its texel. Mutant: no mark — the lit answer tells no mover, and a moving block's reflection stays in the histories behind it.
test('a hit to light again that stands in a mover’s box is marked so in its record, asked at its point; one outside is not, and a hit never lit again asks nothing', () => {
  assert.deepEqual(shaded({ dark: true }), {
    stored: FOUND,
    word: marks(REFLECTION_HIT_LIT, REFLECTION_HIT_MOVER),
    asked: [[13.5, 2, 3]],
  })
  assert.equal(shaded({ dark: true, mover: false }).word, marks(REFLECTION_HIT_LIT))
  assert.deepEqual(shaded({ translucent: true }), {
    stored: marks(REFLECTION_HIT_LIT),
    word: marks(REFLECTION_HIT_LIT, REFLECTION_HIT_MOVER),
    asked: [[13.5, 2, 3]],
  })
  assert.deepEqual(shaded({}), { stored: FOUND, word: FOUND, asked: [] })
})

// Behaviour: the steps a walk took never reach the two marks' bits, however long the walk. Mutant: the steps held under the first mark alone
// (as before the second) — a walk long enough tells its hit a mover's.
test('a walk however long sets neither mark of its hit’s record', () => {
  const { stored } = shaded({ steps: 0xffffffff })
  assert.equal(
    ((stored & marks(REFLECTION_HIT_LIT, REFLECTION_HIT_MOVER) & ~FOUND) >>> 0) & 0xc0000000,
    0,
    `${stored}`,
  )
  assert.equal(stored & 1, 1)
})

// Behaviour: the lit answer of a hit its record marks in a mover's box is told a mover's, the grid's pass and a round's alike; one not marked
// is not, whatever its other marks. Mutant: the mark not read — the lit answer never tells a hit the screen does not show a mover's.
test('the lit answer of a hit its record marks a mover’s is told a mover’s, a round’s alike; one not marked is not', () => {
  const answer = (entry: 'litFinish' | 'litFinishOwn', mark: number) =>
    finished(entry, texel(true), mark).find(([what]) => what === 'answer')
  assert.equal(
    answer('litFinish', marks(REFLECTION_HIT_LIT, REFLECTION_HIT_MOVER))?.[2],
    'a mover’s',
  )
  assert.equal(
    answer('litFinishOwn', marks(REFLECTION_HIT_LIT, REFLECTION_HIT_MOVER))?.[2],
    'a mover’s',
  )
  assert.equal(answer('litFinish', marks(REFLECTION_HIT_LIT))?.length, 2)
})
