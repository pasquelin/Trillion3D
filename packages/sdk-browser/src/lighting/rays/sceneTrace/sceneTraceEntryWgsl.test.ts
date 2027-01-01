// Which placements a ray of the scene trace enters, by the word the image's culling wrote and by the ray's flags.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SCENE_TRACE_PROBE } from './sceneTraceProbe.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import { SCENE_CULL_MOVED, SCENE_CULL_UNDRAWN } from './sceneTraceWgsl.ts'

test('a placement the image’s culling left out, or whose box the ray misses, is passed by before anything of it is read, and no ray culls by distance or angle', () => {
  assert.match(
    SCENE_TRACE_PROBE,
    /fn stPlacementEntry\(w:u32,origin:vec3f,inverse:vec3f,limit:f32\)->f32\{\n if\(w>=stParams\.placements\)\{return 2\.0\*limit\+1\.0;\}\n let at=stParams\.cullWord\+w\*ST_CULL_WORDS;\n let word=stTable\[at\];\n let leftOut=word&ST_CULL_LEFT_OUT;\n if\(leftOut==ST_UNDRAWN\|\|\(leftOut!=0u&&\(stRay\.flags&ST_MEET_CULLED\)==0u\)\|\|/,
  )
  // A box the culling has not written, the table's zeros, says nothing: the ray goes on.
  assert.match(SCENE_TRACE_PROBE, /if\(all\(low==high\)\)\{return stRay\.tMin;\}/)
  // Past any limit: a unit is lost in a path ray's reach of 1e30.
  assert.equal(SCENE_TRACE_PROBE.match(/return 2\.0\*limit\+1\.0;/g)?.length, 2)
  // A tree's member and a small packing's placement alike: nothing of a placement is read before its box is met.
  assert.match(
    SCENE_TRACE_PROBE,
    /if\(w!=NO_INDEX&&stPlacementEntry\(w,origin,inverse,best\.distance\)<=best\.distance\)\{\s*best=stEnter\(w,best\);/,
  )
  assert.match(
    SCENE_TRACE_PROBE,
    /for\(var w=0u;w<stParams\.placements;w\+\+\)\{if\(stPlacementEntry\(w,origin,inverse,best\.distance\)<=best\.distance\)\{best=stEnter\(w,best\);\}\}/,
  )
  const enter = SCENE_TRACE_PROBE.slice(SCENE_TRACE_PROBE.indexOf('fn stEnter'))
  assert.doesNotMatch(enter, /stParams\.cullRadius|culledTanAngleSq/)
})

/** A flag of the trace's rays, as the text declares it. */
const flagOf = (name: string) =>
  Number(SCENE_TRACE_PROBE.match(new RegExp(`const ${name}:u32=(\\d+)u;`))![1])

/** Where a ray from (-5, 0, 0) along +x, asking `flags`, enters placement 0 of the culling's `word`, its box the cube of half side 1 at the
 *  origin, within 100 metres: 4, or past the limit where it is passed by. */
function entryOf(word: number, flags: number) {
  const box = [-1, -1, -1, 1, 1, 1].map(f32Bits)
  return shaderRun<{
    stPlacementEntry(w: number, origin: number[], inverse: number[], limit: number): number
  }>(SCENE_TRACE_PROBE, ['stPlacementEntry'], {
    stParams: { placements: 1, cullWord: 0 },
    stTable: [word, ...box],
    stRay: { flags, tMin: 0 },
  }).stPlacementEntry(0, [-5, 0, 0], [1, 1e8, 1e8], 100)
}

test('a ray that passes the movers by (ST_SKIP_MOVING) is not met by a placement the culling told moved, culled or not; any other ray meets it as before, and a still placement meets every ray', () => {
  const skip = flagOf('ST_SKIP_MOVING'),
    culled = flagOf('ST_MEET_CULLED')
  assert.equal(skip & (skip - 1), 0, 'one bit')
  const passed = 201
  for (const flags of [0, skip]) assert.equal(entryOf(0, flags), 4, `still, flags ${flags}`)
  assert.equal(entryOf(SCENE_CULL_MOVED, 0), 4, 'moved, met by a ray that does not ask')
  assert.equal(entryOf(SCENE_CULL_MOVED, skip), passed, 'moved, passed by')
  assert.equal(
    entryOf(1 | SCENE_CULL_MOVED, culled),
    4,
    'culled and moved, met by a ray that meets the culled',
  )
  assert.equal(entryOf(1 | SCENE_CULL_MOVED, culled | skip), passed)
  assert.equal(entryOf(SCENE_CULL_UNDRAWN | SCENE_CULL_MOVED, culled), passed, 'undrawn')
})

test('an instance’s directory is entered whatever box its carrier has, but one parked, kept from rays, or moved where the ray passes the movers by', () => {
  const skip = flagOf('ST_SKIP_MOVING')
  /** Whether placement 0 of the culling's `word`, its box `half` wide, carries for a ray of `flags`. */
  const carries = (word: number, flags: number, half = 1) =>
    shaderRun<{ stCarries(w: number): boolean }>(SCENE_TRACE_PROBE, ['stCarries'], {
      stParams: { placements: 1, cullWord: 0 },
      stTable: [word, ...[-half, -half, -half, half, half, half].map(f32Bits)],
      stRay: { flags, tMin: 0 },
    }).stCarries(0)
  assert.equal(carries(0, 0), true)
  // Past its own draw distance, or its cell drawn by its placements: the other cells of the instance are met.
  assert.equal(carries(1, 0), true, 'culled')
  assert.equal(carries(SCENE_CULL_UNDRAWN, 0), true, 'its own actor not drawn')
  assert.equal(carries(SCENE_CULL_UNDRAWN, 0, 0), false, 'parked')
  assert.equal(carries(SCENE_CULL_MOVED, 0), true)
  assert.equal(carries(SCENE_CULL_MOVED, skip), false, 'a mover passed by')
})
