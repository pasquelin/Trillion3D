// The scene trace's culling of the placements (`sceneCullWgsl.ts`): the program assembles and binds what its layout
// describes; the shipped WGSL, run in JavaScript, culls a placement by two tests — the primitive's
// bounds then the instance's — which a twin written from their formulas states
// independently, on chosen placements and on placements drawn at random.
import { rootMark } from '../../../geometry/dag/placement/rootReach.ts'
import test from 'node:test'
import { declaredBindings } from '../../../gpu/core/wgslLayoutMatch.fixture.ts'
import assert from 'node:assert/strict'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { assertProgramAssembles, topLevelNames } from '../../../gpu/core/wgslNames.fixture.ts'
import { DAG_BINDING, dagReadLayoutEntries } from '../../../geometry/dag/shader/bindings.ts'
import { placement, poseOf } from '../../../geometry/dag/shader/drawDistance.fixture.ts'
import {
  SCENE_CULL_ENTRY,
  SCENE_CULL_MODE,
  SCENE_CULL_WGSL,
  sceneCullLayoutEntries,
  sceneCullTablesLayoutEntries,
} from './sceneCullWgsl.ts'
import { SCENE_CULL_MOVED, SCENE_CULL_UNDRAWN, SCENE_TRACE_PARAMS } from './sceneTraceWgsl.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { nodeCasting } from '../../../visibility/shader/castingMark.ts'
import {
  DEFAULTS,
  cube,
  kept,
  shipped,
  twin,
  type Culling,
  type Placed,
} from './sceneCullTwin.fixture.ts'

test('the program assembles and names the pass’s entry, its group and its bindings', () => {
  assertProgramAssembles(SCENE_CULL_WGSL)
  assert.ok(topLevelNames(SCENE_CULL_WGSL).includes(SCENE_CULL_ENTRY))
  const declared = declaredBindings(SCENE_CULL_WGSL)
  const entries = sceneCullLayoutEntries()
  assert.deepEqual(
    declared
      .filter(({ group }) => group === 1)
      .map(({ binding }) => binding)
      .sort(),
    entries.map(({ binding }) => binding).sort(),
  )
  assert.deepEqual(
    entries.map((e) => e.buffer?.type),
    ['uniform', 'storage'],
  )
  // The cut's tables are group 0, at the culling's bindings, the poses the previous image drew beside them; the pass writes the table, so it declares it writable.
  assert.deepEqual(
    declared
      .filter(({ group }) => group === 0)
      .map(({ binding }) => binding)
      .sort(),
    sceneCullTablesLayoutEntries()
      .map(({ binding }) => binding)
      .sort(),
  )
  assert.deepEqual(
    sceneCullTablesLayoutEntries().map(({ binding }) => binding),
    [...dagReadLayoutEntries().map(({ binding }) => binding), DAG_BINDING.previous],
  )
  assert.match(SCENE_CULL_WGSL, /var<storage,read_write> stCulled:array<u32>/)
  assert.doesNotMatch(SCENE_CULL_WGSL, /stTable/)
  assert.ok(SCENE_TRACE_PARAMS.at.cullWord < SCENE_TRACE_PARAMS.words)
})

test('the modes are: none, behind the camera, far and small, far or small', () => {
  assert.deepEqual(Object.values(SCENE_CULL_MODE), [0, 1, 2, 3])
  const far = cube(1000, 50), // large and far
    small = cube(100, 0.5), // near enough, tiny: half a metre at 100 is 0.29 degrees
    both = cube(1000, 0.5),
    ahead = cube(100, 20)
  const culls = (p: Placed, mode: number) => shipped(p, { ...DEFAULTS, mode })
  for (const p of [far, small, both, ahead]) assert.equal(culls(p, 0), false)
  // Mode 3: far OR small.
  assert.deepEqual(
    [far, small, both, ahead].map((p) => culls(p, 3)),
    [true, true, true, false],
  )
  // Mode 2: far AND small (an instance, then, is culled by far and small alone as well).
  assert.deepEqual(
    [far, small, both, ahead].map((p) => culls(p, 2)),
    [false, false, true, false],
  )
  // Mode 1: only what lies behind the camera; what is ahead stays whatever it is.
  assert.deepEqual(
    [far, small, both].map((p) => culls(p, 1)),
    [false, false, false],
  )
  const behind = cube(1000, 0.5, [0, 0, 1])
  assert.equal(culls(behind, 1), true, 'far, small and behind')
  assert.equal(culls(cube(100, 20, [0, 0, 1]), 1), false, 'behind, but near and large')
  for (const p of [far, small, both, ahead, behind, cube(100, 20, [0, 0, 1])])
    for (const mode of [0, 1, 2, 3])
      assert.equal(culls(p, mode), twin(p, { ...DEFAULTS, mode }), `twin, mode ${mode}`)
})

test('an object nearer than its least draw distance is culled where the switch is on; an instance of a mesh by its own distances', () => {
  const named = cube(20, 5, [0, 0, -1], { near: 50 })
  assert.equal(shipped(named, DEFAULTS), true)
  assert.equal(shipped(named, { ...DEFAULTS, minDraw: false }), false)
  assert.equal(
    shipped({ ...named, instance: true }, DEFAULTS),
    true,
    'an instance nearer than its least',
  )
  assert.equal(
    shipped({ ...named, instance: true }, { ...DEFAULTS, minDraw: false }),
    true,
    'an instance’s distances, whatever the switch',
  )
  assert.equal(shipped(cube(20, 5), DEFAULTS), false, 'none named')
  // A mode 1 considers it, in front of the camera, for its least draw distance alone.
  assert.equal(shipped(named, { ...DEFAULTS, mode: 1 }), true)
  assert.equal(shipped(named, { ...DEFAULTS, mode: 1, minDraw: false }), false)
  for (const minDraw of [true, false])
    for (const mode of [1, 2, 3])
      assert.equal(
        shipped(named, { ...DEFAULTS, mode, minDraw }),
        twin(named, { ...DEFAULTS, mode, minDraw }),
      )
})

test('an instance of a mesh is seen between its draw distances alone, from its centre, at the view’s scale', () => {
  // Large and near enough to be seen by the modes 2 and 3: its draw distances alone decide.
  const at = (distance: number, extra: Partial<Placed>) =>
    cube(distance, 20, [0, 0, -1], { near: 0, instance: true, ...extra })
  const cases: [Placed, Culling, boolean][] = [
    [at(100, { near: 50, far: 200 }), DEFAULTS, false],
    [at(100, { near: 150, far: 200 }), DEFAULTS, true],
    [at(100, { near: 50, far: 80 }), DEFAULTS, true],
    [at(100, { far: 0 }), DEFAULTS, false],
    // A far distance of 0 names no end, as the cut reads it: the near one alone culls.
    [at(100, { near: 150, far: 0 }), DEFAULTS, true],
    [at(100, { near: 50, far: 0 }), DEFAULTS, false],
    // On either end the instance is seen.
    [at(100, { near: 100, far: 200 }), DEFAULTS, false],
    [at(100, { near: 50, far: 100 }), DEFAULTS, false],
    // With the host's switch off, the cut draws it whatever its distances, and so the rays meet it.
    [at(100, { near: 150, far: 200 }), { ...DEFAULTS, instances: false }, false],
    // At half the scale the far end comes to 40 m; at twice it, the near end to 120 m.
    [at(100, { near: 50, far: 80 }), { ...DEFAULTS, scale: 0.5 }, true],
    [at(30, { far: 80 }), { ...DEFAULTS, scale: 0.5 }, false],
    [at(100, { near: 60, far: 400 }), { ...DEFAULTS, scale: 2 }, true],
    // The modes that do not test instances leave its distances to the cut.
    [at(100, { near: 150, far: 200 }), { ...DEFAULTS, mode: 1 }, false],
  ]
  for (const [p, c, culled] of cases) {
    assert.equal(shipped(p, c), culled, `${p.near}–${p.far} at ${c.scale}, mode ${c.mode}`)
    assert.equal(twin(p, c), culled, `twin ${p.near}–${p.far} at ${c.scale}, mode ${c.mode}`)
  }
})

test('the distance is taken to the box or to the sphere, as the switch says', () => {
  // A long pole: its sphere reaches the eye, its box does not (the pole lies 400 m off, 1000 m long).
  const pole: Placed = {
    m: poseOf([400, 0, 0]),
    low: [-0.5, -500, -0.5],
    high: [0.5, 500, 0.5],
  }
  const c = { ...DEFAULTS, mode: 3, angle: 0 }
  assert.equal(shipped(pole, { ...c, box: true }), true, 'the box is 400 m off')
  assert.equal(shipped(pole, { ...c, box: false }), false, 'the sphere reaches the eye')
  for (const box of [true, false])
    assert.equal(shipped(pole, { ...c, box }), twin(pole, { ...c, box }))
})

test('the shipped program culls as the twin does on placements drawn at random, every mode and switch', () => {
  const next = lcgRandom(11)
  let culled = 0,
    kept = 0
  for (let n = 0; n < 1500; n++) {
    const { m, low, high } = placement(next, 400)
    const p: Placed = {
      m,
      low,
      high,
      ...(next() < 0.3 ? { near: next() * 400, far: next() < 0.5 ? 0 : 200 + next() * 600 } : {}),
      instance: next() < 0.3,
    }
    const c: Culling = {
      mode: Math.floor(next() * 4),
      radius: 100 + next() * 400,
      angle: next() * 6,
      box: next() < 0.5,
      minDraw: next() < 0.5,
      direction: [0, 0, -1],
      scale: 0.5 + next() * 1.5,
      instances: next() < 0.7,
    }
    const got = shipped(p, c)
    assert.equal(got, twin(p, c), `placement ${n}`)
    if (got) culled++
    else kept++
  }
  assert.ok(culled > 200 && kept > 200, `${culled} culled, ${kept} kept`)
})

test('a placement’s world box is kept beside its word, whatever the mode, grown just past the rounding; a parked one, which no ray meets, is left out of every walk, its bounds not known', () => {
  const p = cube(100, 2)
  for (const mode of [0, 1, 2, 3]) {
    const { low, high } = kept(p, { ...DEFAULTS, mode })
    for (const [axis, centre] of [0, 0, -100].entries()) {
      assert.ok(low[axis] <= centre - 2 && low[axis] > centre - 2.01, `low ${axis}: ${low[axis]}`)
      assert.ok(
        high[axis] >= centre + 2 && high[axis] < centre + 2.01,
        `high ${axis}: ${high[axis]}`,
      )
    }
  }
  // Its zeros read as a box not known would be met from every ray's start, its record and its root read for nothing.
  for (const mode of [0, 1, 2, 3])
    assert.deepEqual(kept(p, { ...DEFAULTS, mode }, true), {
      word: SCENE_CULL_UNDRAWN,
      low: [0, 0, 0],
      high: [0, 0, 0],
    })
})

test('an object no traced ray meets is left out of every ray’s walk, whatever the mode, by its mark alone', () => {
  const node = object.mesh(geometry.box(1, 1, 1))
  node.visibleInRayTracing = false
  const near = cube(10, 1, [0, 0, -1], { mark: nodeCasting(node) })
  for (const mode of [0, 1, 2, 3])
    assert.equal(kept(near, { ...DEFAULTS, mode }).word, SCENE_CULL_UNDRAWN, `mode ${mode}`)
  node.visibleInRayTracing = true
  assert.equal(kept({ ...near, mark: nodeCasting(node) }, DEFAULTS).word, 0, 'met again')
})

// Review of #1874, #3 (#1867): a character animated in place keeps its world, so the culling told it still, and the probes that keep only the
// still world (`ST_SKIP_MOVING`) met it. Its pose's word says it moved (`POSE_MOVED`). Red before: the word 0.
test('a placement whose pose moved in place is told moved beside its word; one whose pose stands, or a table with no poses, tells nothing', () => {
  const still = cube(10, 1)
  assert.equal(
    kept({ ...still, pose: { box: [-1, -1, -1, 1, 1, 1] } }, DEFAULTS).word,
    0,
    'a pose that stands',
  )
  assert.equal(kept({ ...still, pose: { moved: true } }, DEFAULTS).word, SCENE_CULL_MOVED)
  assert.equal(kept(still, DEFAULTS).word, 0, 'no poses')
})

// #1867: grown by the most any vertex could move, the box had a ray open four placements for each it met. Mutants, each red: the box of the rest
// kept; the posed box not carried to the world; an unbounded reach leaving the box unknown.
test('a posed placement is kept by the box of its posed mesh, out of its rest’s too, whatever its reach; its culling still goes by the reach', () => {
  const box = [3, -1, -1, 6, 1, 1]
  const holds = (mark: number) => {
    const { word, low, high } = kept({ ...cube(100, 2), mark, pose: { box } }, DEFAULTS)
    assert.equal(word, 0)
    for (const [axis, [least, most]] of [
      [3, 6],
      [-1, 1],
      [-101, -99],
    ].entries()) {
      assert.ok(low[axis] <= least && low[axis] > least - 0.01, `low ${axis}: ${low[axis]}`)
      assert.ok(high[axis] >= most && high[axis] < most + 0.01, `high ${axis}: ${high[axis]}`)
    }
  }
  holds(0)
  holds(rootMark({ reach: 1e9 }))
  // Far and small by its rest and reach: culled, though its posed box is large.
  const far = { ...cube(1e4, 0.1), pose: { box: [-1e3, -1e3, -1e3, 1e3, 1e3, 1e3] } }
  const culling = { ...DEFAULTS, mode: 2 },
    left = shipped(cube(1e4, 0.1), culling)
  assert.equal(left, true)
  assert.equal(kept(far, culling).word, 1)
})

test('a placement the previous image drew elsewhere is told moved beside its word, kept or culled, whatever the mode; a still one keeps its word, one no ray meets and a parked one tell nothing', () => {
  const still = cube(10, 1)
  const moved = { ...still, before: cube(10.25, 1).m }
  const far = cube(1000, 0.01)
  const farMoved = { ...far, before: cube(999, 0.01).m }
  for (const mode of [0, 1, 2, 3]) {
    const c = { ...DEFAULTS, mode }
    assert.equal(kept(still, c).word, 0, `still, mode ${mode}`)
    assert.equal(kept(moved, c).word, SCENE_CULL_MOVED, `moved, mode ${mode}`)
    assert.equal(kept(farMoved, c).word, kept(far, c).word | SCENE_CULL_MOVED, `far, mode ${mode}`)
    assert.deepEqual(
      [kept(moved, c).low, kept(moved, c).high],
      [kept(still, c).low, kept(still, c).high],
      'its box is where it stands now',
    )
  }
  assert.equal(kept(far, DEFAULTS).word, 1, 'culled far and small under the defaults')
  const node = object.mesh(geometry.box(1, 1, 1))
  node.visibleInRayTracing = false
  assert.equal(kept({ ...moved, mark: nodeCasting(node) }, DEFAULTS).word, SCENE_CULL_UNDRAWN)
  assert.equal(kept(moved, DEFAULTS, true).word, SCENE_CULL_UNDRAWN, 'parked')
})
