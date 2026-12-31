// A hit lit again on a placement that moved (#1599): the lit answer writes over the texel the triangles' answer told a mover's
// (`reflectionTrianglesFresh`), so that answer tells it in the hit's record besides (`REFLECTION_HIT_MOVER`) and the lit answer reads it there
// (`litFinishAt`) — without it, under the hit shading, a moving block's reflection stayed in the histories behind it. The mover's test is the
// answer's one, not a second in the same kernel: asked twice, the kernel never finished compiling. The shipped WGSL run in JavaScript (`shaderRun`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import {
  REFLECTION_HIT_SHADED,
  REFLECTION_HIT_MOVER,
} from '../../../lighting/rays/hit/constants.ts'
import { MISS, type Hit } from '../../../lighting/rays/sceneTrace/sceneTraceHit.fixture.ts'
import { REFLECTION_COUNTS } from '../../../lighting/reflections/constants.ts'
import { reflectionHitWords } from '../../../lighting/reflections/grids.ts'
import { REFLECTION_HIT_OWN } from '../hitSunWgsl.ts'
import { reflectionSceneTraceHardwareWgsl } from '../sceneTraceHardware.ts'
import { DIRECT, finished, texel } from '../trace/ownRaysLit.fixture.ts'
import { reflectionTraceShader } from '../trace/trace.ts'

/** A found hit whose walk took nine steps: its record's first word as the trace stores it, at the word `RECORD` of the hits' buffer. */
const FOUND = 1 | (9 << 1)
const RECORD = 3
const marks = (...bits: number[]) => bits.reduce((word, bit) => (word | bit) >>> 0, FOUND)

/** The distance a record keeps of one at `distance`, its last six bits those of an image: as far past it as they can put it. */
function stampedAt(distance: number) {
  const word = new Uint32Array(1),
    float = new Float32Array(word.buffer)
  float[0] = distance
  word[0] = (word[0]! & ~63) >>> 0
  const kept = float[0]
  word[0] |= 63
  return float[0] - Math.fround(distance) > Math.fround(distance) - kept ? float[0] : kept
}

/** What the triangles' answer of `program` tells of a hit 2.5 m along a ray — a mover's or not —, the first word of the hit's record after it and
 *  the coordinates whose record it took: a hit the screen shows moving where `screen`, one in a mover's box where `box`. */
function answered(program: string, moves: { screen?: boolean; box?: boolean; east?: number }) {
  const hits: number[] = new Array(8).fill(0)
  hits[RECORD] = FOUND
  const asked: number[][] = []
  const told = shaderRun<{
    reflectionTrianglesFresh: (own: object, stored: object, b: object, at: number[]) => unknown
  }>(program, ['reflectionTrianglesFresh'], {
    reflectionHits: hits,
    reflectionRecordOf: (at: number[]) => (asked.push(at), RECORD),
    reflectionAnswerMoves: () => !!moves.screen,
    reflectionMoverHolds: ([x]: Vec3, reach: number) => !!moves.box || x <= moves.east! + reach,
    makeFinite3: (colour: Vec3) => colour,
    reflectionShownBy: (colour: Vec3) => colour,
    reflectionAnswered: 0,
    freshPack: (_light: unknown, _distance: unknown, mover: boolean) => mover,
  }).reflectionTrianglesFresh(
    { P: [11, 2, 3] },
    { ray: { R: [1, 0, 0] } },
    { hit: true, distance: moves.east ? stampedAt(moves.east - 11) : 2.5, radiance: [1, 1, 1] },
    [5, 6],
  )
  // The distinct coordinates: the run in JavaScript reads the address of a compound assignment twice.
  return { told, word: hits[RECORD]! >>> 0, asked: [...new Set(asked.map((at) => at.join()))] }
}

// Behaviour: where the hit shading lights hits again, the answer that tells a hit a mover's — by its box or by the screen — tells it in the
// hit's record too, the record of the coordinate it was given; a still hit's record is left as it was; and the program without hit shading
// writes no record. Mutants: no mark — the lit answer tells no mover, a moving block's reflection stays in the histories behind it; a mark
// whatever the answer told — every hit lit again is a mover's, its history never fills; the mark written by the program without hit shading.
test('where hits are lit again the triangles’ answer tells a mover’s in the hit’s record too, a still hit’s left as it was; the program without hit shading writes none', () => {
  const moving = { told: true, word: marks(REFLECTION_HIT_MOVER), asked: ['5,6'] }
  assert.deepEqual(answered(DIRECT, { box: true }), moving)
  assert.deepEqual(answered(DIRECT, { screen: true }), moving)
  assert.deepEqual(answered(DIRECT, {}), { told: false, word: FOUND, asked: [] })
  const unlit = reflectionTraceShader(false, true)
  assert.deepEqual(answered(unlit, { box: true }), { told: true, word: FOUND, asked: [] })
})

// Behaviour: the last bits of a hit's distance, which say its image, never put a point of a mover's face out of its box, however far it is met. Mutant: the box
// grown by a millimetre alone — past 256 m a moving thing's reflection is told a still one's.
test('a point of a mover’s face is told a mover’s however far it is met', () => {
  for (const far of [100, 300, 520, 1030, 4100])
    assert.equal(answered(DIRECT, { east: 11 + far }).told, true, `${far} m`)
})

/** The first word the lit program's trace stores for a hit whose walk took `steps` steps. */
function stored(steps: number) {
  const grid = [8, 8]
  const coord = [5, 6]
  const hits: number[] = new Array(grid[0]! * grid[1]! * reflectionHitWords(true)).fill(0)
  const flags = REFLECTION_COUNTS.REFLECTION_SCENE_TRACES
  const hit: Hit = { ...MISS, hit: true, distance: 2.5, placement: 7, object: 9, normal: [0, 1, 0] }
  shaderRun<{
    reflectionSceneHitStore: (
      P: Vec3,
      N: Vec3,
      R: Vec3,
      begin: number,
      coord: number[],
      firstPerson: boolean,
    ) => void
  }>(
    wgslModule(reflectionSceneTraceHardwareWgsl(WORD_LIGHT_FORMAT, undefined, undefined, true)),
    ['reflectionSceneHitStore'],
    {
      reflectionGridSize: () => grid,
      reflectionHits: hits,
      reflectionView: {
        hardware: [0.001, 0.001, 0.08, 10],
        march: [0, 0, 0, 200],
        scene: [0, 0, flags, 0],
        image: 0,
        translucent: [0, 0, 0, 0],
      },
      reflectionDone: (bit: number) => (flags & bit) !== 0,
      reflectionFar: () => 200,
      reflectionOrigin: [0, 0, 0],
      view: { display: [0, 10, 0, 0] },
      stParams: { cullRadius: 300, placements: 0 },
      stTrace: () => hit,
      stSteps: steps,
      directLights: { forwardRank: 0, items: [{ directionCone: [0, -1, 0, 0] }] },
      stComplete: true,
      hitLightOn: () => true,
      hitLightRefractions: () => 0,
      litMaterialKey: () => 0,
      litTranslucent: () => false,
    },
  ).reflectionSceneHitStore([11, 2, 3], [0, 1, 0], [1, 0, 0], 0, coord, false)
  return hits[(coord[1]! * grid[0]! + coord[0]!) * reflectionHitWords(true)]! >>> 0
}

// Behaviour: the steps a walk took never reach the two marks' bits, however long the walk. Mutant: the steps held under the first mark alone
// (as before the second) — a walk long enough tells its hit a mover's.
test('a walk however long sets no mark of its hit’s record', () => {
  assert.equal(stored(9), FOUND)
  const long = stored(0xffffffff)
  const marked = REFLECTION_HIT_SHADED | REFLECTION_HIT_MOVER | REFLECTION_HIT_OWN
  assert.equal((long & marked) >>> 0, 0, `${long}`)
  assert.equal(long & 1, 1)
})

// Behaviour: the lit answer of a hit its record tells a mover's is told a mover's, the grid's pass and a round's alike; one not marked is not,
// whatever its other marks. Mutant: the mark not read — the lit answer never tells a hit the screen does not show a mover's.
test('the lit answer of a hit its record marks a mover’s is told a mover’s, a round’s alike; one not marked is not', () => {
  const answer = (entry: 'litFinish' | 'litFinishOwn', mark: number) =>
    finished(entry, texel(true), mark).find(([what]) => what === 'answer')
  assert.equal(
    answer('litFinish', marks(REFLECTION_HIT_SHADED, REFLECTION_HIT_MOVER))?.[2],
    'a mover’s',
  )
  assert.equal(
    answer('litFinishOwn', marks(REFLECTION_HIT_SHADED, REFLECTION_HIT_MOVER))?.[2],
    'a mover’s',
  )
  assert.equal(answer('litFinish', marks(REFLECTION_HIT_SHADED))?.length, 2)
})
