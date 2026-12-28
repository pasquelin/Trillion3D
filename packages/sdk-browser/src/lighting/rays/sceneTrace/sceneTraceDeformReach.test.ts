// Review #5 (#1867): the walk grows each box of a deformed tree by how far the pose can move the triangles under it
// (`stNodeReach`), not by how far it moves the whole mesh. A strip of 64 quads skinned joint by joint, its last joint thrown 100 m:
// grown by the whole pose's reach every box meets a ray anywhere, and the walk tests every triangle (the cost the review measured: a
// character with metres of reach spending its rays' budget); grown by its own, a ray at the strip's still start tests the few
// triangles near it — 18 against 128. Mutant, red: every node grown by the pose's whole reach (`stNodeReach` answering `d.reach`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { cast, IDENTITY, shifted } from './sceneTraceDeform.fixture.ts'
import { POSE_AT, poseWordsOf } from './sceneTracePoseLayout.ts'
import { jointReaches, writeNodeReaches } from './sceneTraceReaches.ts'
import { NODE_SET_AT } from '../../../../../sdk-core/src/lighting/rayTracingDeformationNodes.ts'

const SEGMENTS = 64

/** A strip along x, one metre wide in z, of `SEGMENTS` quads; the two vertices at x = i weighed by joint i alone. */
function strip() {
  const positions: number[] = [],
    joints: number[] = [],
    weights: number[] = [],
    index: number[] = []
  for (let i = 0; i <= SEGMENTS; i++) {
    positions.push(i, 0, 0, i, 0, 1)
    joints.push(i, 0, 0, 0, i, 0, 0, 0)
    weights.push(1, 0, 0, 0, 1, 0, 0, 0)
    if (i < SEGMENTS) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2)
  }
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(joints), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4))
  g.setIndex(index)
  return g
}

/** Every joint still but the last, thrown 100 m up: the pose's reach is 100 m. */
const thrown = {
  palette: [...Array.from({ length: SEGMENTS }, () => IDENTITY).flat(), ...shifted(0, 100)],
  weights: [],
  reach: 100,
}

test('a ray at a deformed mesh’s still part tests the triangles near it, not every triangle the pose’s whole reach would let in', (t) => {
  const triangles = 2 * SEGMENTS
  const down = [0, -1, 0]
  const own = cast(t, strip(), thrown, [2.5, 5, 0.5], down)
  assert.ok(own.hit && Math.abs(own.distance - 5) < 1e-4, 'it meets the strip where it lies')
  const whole = cast(t, strip(), thrown, [2.5, 5, 0.5], down, {
    stNodeReach: (d: { reach: number }) => d.reach,
  })
  assert.equal(whole.distance, own.distance, 'the same hit')
  // The cost law: grown by the whole reach, the walk tests every triangle; grown by each node's own, the few near the ray.
  assert.equal(whole.tested, triangles, `${whole.tested} of ${triangles}`)
  // A child box is grown by its node's reach: the root's children by the thrown joint's, the nodes under them by their own (18 of
  // the 128 here).
  assert.ok(own.tested <= triangles / 5, `${own.tested} of ${triangles}`)
  // The thrown end is still met where the pose puts it.
  const end = cast(t, strip(), thrown, [SEGMENTS - 0.5, 105, 0.5], down)
  assert.ok(end.hit && Math.abs(end.distance - 55) < 1e-2, `${end.distance}`)
})

// A joint carries a vertex of its ball at rest (centre c, radius r) at most |M·c − c| + ‖A − I‖·r away, and stretches a move by at
// most its largest stretch (`maxStretch`): read through the reach of a node whose set names it alone, with a target moving 1 m. Mutants,
// each red: the radius left out (a turning joint's far vertex outside its node's box); the identity not taken off (a still joint
// reaching its ball's size).
test('a joint reaches as far as it carries the ball of the vertices it weighs', () => {
  const palette = [shifted(0, 2), [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0], IDENTITY].flat()
  const balls = new Float32Array([1, 0, 0, 0.5, 1, 0, 0, 0.5, 4, 4, 4, 2])
  // Its reach, then its reach and its stretch of a move of 1 m at weight 1.
  const [moved, turned, still] = [0, 1, 2].map((j) => [
    nodeReachOf(poseOf(palette, [1], 7), setOf([j], false, []), balls),
    nodeReachOf(poseOf(palette, [1], 7), setOf([j], false, [[0, 1]]), balls),
  ])
  assert.ok(Math.abs(moved[0] - 2) < 1e-4 && Math.abs(moved[1] - 3) < 1e-4, `${moved}`)
  assert.ok(Math.abs(turned[0] - (Math.SQRT2 + 2 * 0.5)) < 1e-4, `${turned}`)
  assert.equal(still[0], 0, 'a still joint reaches nothing')
})

/** A pose of the palette `palette` (twelve floats a joint), the weights `weights`, reaching `reach` as a whole and `waveReach` by
 *  its waves, with room for its nodes' reaches after it. */
function poseOf(palette: number[], weights: number[], reach: number, waveReach = 0) {
  const joints = palette.length / 12
  const pose = new Float32Array(poseWordsOf(joints, weights.length) + 8)
  const words = new Uint32Array(pose.buffer)
  words[POSE_AT.joints] = joints
  words[POSE_AT.targets] = weights.length
  pose[POSE_AT.reach] = reach
  pose[POSE_AT.waveReach] = waveReach
  pose.set([...palette, ...weights], POSE_AT.palette)
  return pose
}

/** One node's set (`nodeSets`): its joints, whether a vertex under it is weighed by none, and its targets' largest moves. */
function setOf(joints: number[], loose: boolean, moves: [number, number][]) {
  const set = new Uint32Array(1 + NODE_SET_AT.items + joints.length + 2 * moves.length)
  const floats = new Float32Array(set.buffer)
  set.set([1, joints.length, moves.length, Number(loose), ...joints])
  moves.forEach(([target, length], k) => {
    set[1 + NODE_SET_AT.items + joints.length + 2 * k] = target
    floats[2 + NODE_SET_AT.items + joints.length + 2 * k] = length
  })
  return set
}

/** How far `pose` moves the triangles under the one node of `set`, its joints' reaches measured on `balls`, or the GPU's palette. */
function nodeReachOf(pose: Float32Array, set: Uint32Array, balls: Float32Array, gpu = false) {
  const at = pose.length - 8
  writeNodeReaches(
    pose,
    0,
    at,
    1,
    set,
    gpu ? undefined : jointReaches(pose, 0, balls, new Float32Array(0)),
  )
  return pose[at]
}

// Review round 2, #2 and #3 (#1867): a vertex no joint weighs keeps its place under the blend, its targets' moves unstretched: a node
// holding one is grown by its moves whole, however its joints shrink; a node naming a joint past the pose's palette — which the blend
// reads as its last — cannot be told nearer than the whole pose; a palette the GPU poses neither. Mutants, each red: the stretch kept
// under 1 for a node with a vertex weighed by none (its box short of a lifted vertex); a joint past the palette read as its own.
test("a node's reach: its moves whole under a vertex no joint weighs, the whole pose past the palette or for a GPU palette", () => {
  const shrink = [0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0]
  const tight = new Float32Array([0, 0, 0, 0.001])
  // A target that moves a vertex 3 m, at weight 1, under a joint that halves what it carries.
  const weighed = nodeReachOf(poseOf(shrink, [1], 100), setOf([0], false, [[0, 3]]), tight)
  assert.ok(weighed < 3, `the joint halves the move: ${weighed}`)
  const loose = nodeReachOf(poseOf(shrink, [1], 100), setOf([0], true, [[0, 3]]), tight)
  assert.ok(loose >= 3, `a vertex weighed by none moves 3 m: ${loose}`)
  // Its waves carry every vertex: added whole.
  const waved = nodeReachOf(poseOf(shrink, [1], 100, 0.25), setOf([0], true, [[0, 3]]), tight)
  assert.ok(waved >= 3.25, `${waved}`)
  // A joint past the palette, a GPU palette: the whole pose.
  assert.equal(nodeReachOf(poseOf(IDENTITY, [], 4), setOf([2], false, []), tight), 4)
  assert.equal(nodeReachOf(poseOf(IDENTITY, [], 4), setOf([0], false, []), tight, true), 4)
  // Never past the whole pose.
  assert.equal(nodeReachOf(poseOf(shrink, [1], 2), setOf([0], true, [[0, 3]]), tight), 2)
})

/** A strip like `strip`, each vertex weighed by the four joints about it and lifted by four targets: sets of many joints and moves. */
function blended() {
  const g = strip()
  const { count } = g.attributes.position
  const joints = new Uint16Array(4 * count),
    weights = new Float32Array(4 * count)
  for (let v = 0; v < count; v++) {
    const i = v >> 1
    joints.set([i, Math.min(i + 1, SEGMENTS), Math.max(i - 1, 0), Math.min(i + 2, SEGMENTS)], 4 * v)
    weights.set([0.4, 0.3, 0.2, 0.1], 4 * v)
  }
  g.setAttribute('skinIndex', new BufferAttribute(joints, 4))
  g.setAttribute('skinWeight', new BufferAttribute(weights, 4))
  g.morphTargetsRelative = true
  g.morphAttributes.position = [0, 1, 2, 3].map((t) => {
    const lift = new Float32Array(3 * count)
    for (let v = 0; v < count; v++) lift[3 * v + 1] = 0.01 * (t + 1)
    return new BufferAttribute(lift, 3)
  })
  return g
}

// Review round 2, #7 (#1867): a node's reach is one float of the pose, measured once a pose on the CPU, where the walk read its set —
// each joint's reach and stretch, each target's weight and largest move — at every visit of every node. The cost law, the table's words
// read for a node's reach per node visited: 2 now, whatever its set; its set's size before (red: tens). Mutant, red: the set read at
// each visit.
test('the walk reads one float a node for its reach, whatever its set', (t) => {
  const pose = { ...thrown, weights: [0.5, 0.5, 0.5, 0.5] }
  const ray = cast(t, blended(), pose, [2.5, 5, 0.5], [0, -1, 0])
  assert.ok(ray.hit, 'it meets the strip')
  assert.ok(ray.nodeVisits > 0)
  const perVisit = ray.nodeReads / ray.nodeVisits
  assert.ok(
    perVisit <= 2,
    `${perVisit} words a node (${ray.nodeReads} over ${ray.nodeVisits} visits)`,
  )
})
