// The work a pane's ray costs in the meshes' fields stage (`compactPaneMeshes`, `traceReflectionMeshes`, `meshesWgsl.ts`), run in JavaScript by
// `shaderRun`. Before, every ray of a pane was traced: a facade of glass gave the trace a ray a pixel, each to read the field of the wall behind
// its pane only to leave it (0.8 ms an image). A ray that leaves every mesh of its cell is told by their boxes alone, and never listed.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BAND,
  BIAS,
  floatOf,
  meshRayRun,
  MSDF,
  NEAR,
  toward,
  type MeshBox,
} from './meshesRun.fixture.ts'

/** A ray `degrees` off a pane (the plane z = 0) whose cell lists `boxes`, told by the screen at `told` metres; the
 *  meshes marched meet it at `meets` centimetres. */
const paneRay = (
  degrees: number,
  boxes: readonly MeshBox[],
  told = 0.02,
  { meets = Infinity, share = 0.25, firstMesh = 0 } = {},
) =>
  meshRayRun({
    R: toward(degrees),
    field: BAND,
    meets,
    told,
    msdf: { ...MSDF, trace: [0.6, 1, 1, share] },
    z: NEAR / 5,
    layer: 1,
    boxes,
    firstMesh,
  })
/** The wall behind the pane, its face 40 cm from it: a box of 20 m a side. */
const WALL: MeshBox = { centre: [0, 0, -1040], half: 1000 }
/** A slat 10 cm wide, a metre before the pane. */
const SLAT: MeshBox = { centre: [0, 0, 100], half: 5 }

test('a pane’s ray that leaves the wall behind it is not traced, and reads no field', () => {
  for (const degrees of [5, 20, 45, 70, 90]) {
    const { wanted, fieldReads, stores } = paneRay(degrees, [WALL])
    assert.deepEqual({ wanted, fieldReads, stores }, { wanted: false, fieldReads: 0, stores: [] })
  }
})

test('one that goes to a slat among the meshes of its cell is traced, through the slat’s surface alone', () => {
  const alone = paneRay(90, [SLAT])
  const both = paneRay(90, [WALL, SLAT])
  // The trace starts at the first mesh the compaction found.
  assert.deepEqual([alone.found, both.found], [1, 2])
  assert.deepEqual([alone.begins.length, both.begins.length], [1, 1])
  // It starts off the slat's box, thinner than a voxel: its surface is marched, no field read before nor after.
  assert.deepEqual([alone.fieldReads, both.fieldReads], [0, 0])
})

test('one a slat stands beside, farther than a voxel of the field, is not traced', () => {
  assert.equal(paneRay(20, [WALL, SLAT]).wanted, false)
})

test('one the screen told past the trace distance is not traced', () => {
  assert.equal(paneRay(90, [SLAT], 1.85).wanted, false)
})

test('a wall the pane stands on, nearer than the field tells, is left to the trace', () => {
  assert.equal(paneRay(45, [{ centre: [0, 0, -1005], half: 1000 }]).wanted, true)
})

// Mutant: every mesh is told finer than the field (`reflectionPaneFiner`).
test('one that goes to a mesh the global field tells as finely is not traced, and is left to that field where the screen left it', () => {
  // The voxel is 36 cm there: a surface told 10 cm off is a mesh voxel's as coarse, 8 cm a finer one's.
  const slat = (bias: number) => paneRay(90, [{ ...SLAT, bias }])
  assert.deepEqual([slat(8).wanted, slat(8).begins.length], [true, 1])
  const coarse = slat(10)
  assert.deepEqual([coarse.wanted, coarse.begins.length], [false, 0])
  assert.ok(Math.abs(floatOf(coarse.entry[1]!) - 0.02) < 1e-6, `${floatOf(coarse.entry[1]!)}`)
})

// Mutant: the met point looked for in the boxes from the first mesh the compaction found on.
test('one the screen met a surface with in a mesh listed before the first it goes to skimmed past that mesh: its miss stands', () => {
  const coarse = { centre: [0, 0, 100], half: 50, bias: 40 }
  const { entry } = meshRayRun({
    R: toward(90),
    field: BAND,
    meets: Infinity,
    told: 1,
    met: true,
    z: NEAR / 5,
    layer: 1,
    boxes: [coarse, { centre: [0, 0, 165], half: 5 }],
    firstMesh: 1,
  })
  assert.equal(entry[1]! & 1, 0, 'the screen’s mark gone with its point')
})

// Mutant: a mesh left to the field is passed over before a mesh the ray goes to, where the field never takes the ray up.
test('a wall the global field tells as finely, before a mesh the ray goes to, is marched: the ray does not see through it', () => {
  const wall = { centre: [0, 0, 60], half: 10, bias: 10, meets: 50 }
  const slat = { centre: [0, 0, 150], half: 5, meets: 146 }
  const taken = (boxes: MeshBox[], firstMesh = 0) => {
    const { stores } = paneRay(90, boxes, 0.02, { firstMesh })
    assert.deepEqual(
      stores.map(({ distance }) => distance),
      [0.5 + BIAS],
      'the light of the wall, before the slat',
    )
  }
  for (const seen of [slat, { ...slat, meets: Infinity }]) {
    taken([wall, seen])
    taken([seen, wall])
  }
  // Wherever the cell lists it, before the first mesh the compaction found or past the thirty-second.
  const aside = Array.from({ length: 33 }, () => ({ centre: [900, 0, 0], half: 5 }))
  for (const firstMesh of [1, 31, 32, 33])
    taken([...aside.slice(0, firstMesh - 1), wall, slat], firstMesh)
  taken([slat, ...aside, wall])
  // One whose box the ray starts in is marched too: the field would hold the slat before it as thick as without the meshes.
  const around = {
    centre: [0, 0, 100],
    half: 200,
    bias: 10,
    field: (p: readonly number[]) => 130 - p[2]!,
  }
  assert.equal(paneRay(90, [slat, around]).begins.length, 2)
  const left = { ...around, field: (p: readonly number[]) => 5 + p[2]! }
  assert.equal(paneRay(90, [slat, left]).begins.length, 1, 'the ray only leaves it')
  // Past where the field takes the ray up, it is that field's.
  const near = { centre: [0, 0, 20], half: 5 }
  const far = { centre: [0, 0, 175], half: 10, bias: 10 }
  assert.ok(floatOf(paneRay(90, [near, far]).entry[1]!) < 1)
  assert.equal(paneRay(90, [near, far], 0.02, { meets: 16 }).stores.length, 1)
  const missed = { ...near, meets: Infinity }
  const across = { centre: [0, 0, 80], half: 30, bias: 10, meets: 100 }
  assert.equal(
    paneRay(90, [missed, across]).stores.length,
    0,
    'entered before that point, met past it',
  )
})

test('the empty box of a mesh the global field tells as finely takes nothing of a ray: neither the mesh it meets behind, nor the way past one it skimmed', () => {
  // An arch the ray goes under: in its box, off its matter.
  const arch = { centre: [0, 0, 80], half: 20, bias: 10, field: () => 50, meets: Infinity }
  const slat = { centre: [0, 0, 150], half: 5, meets: 146 }
  const alone = paneRay(90, [slat]).stores
  assert.equal(alone.length, 1)
  for (const boxes of [
    [arch, slat],
    [slat, arch],
  ])
    assert.deepEqual(paneRay(90, boxes).stores, alone, 'the slat past the arch')
  // Skimmed, the field holds the slat a voxel thicker: it takes the ray up past it, whatever box the ray enters before.
  const beside = { centre: [15, 0, 40], half: 5, meets: Infinity }
  const past = floatOf(paneRay(90, [beside]).entry[1]!)
  for (const centre of [
    [0, 0, 70],
    [0, 0, 90],
  ])
    assert.equal(floatOf(paneRay(90, [beside, { ...arch, centre }]).entry[1]!), past)
})

// Mutant: a mesh's box alone tells the ray came near it.
test('a ray that crosses the empty part of a mesh’s box is the field’s from where the screen left it: the ground there is in no mesh', () => {
  const arch = { centre: [0, 0, 100], half: 40, field: () => 50 }
  const { begins, entry, fieldReads } = paneRay(90, [arch])
  assert.equal(begins.length, 1, 'its surface is marched')
  assert.ok(fieldReads > 0 && fieldReads <= 16, `then its field is read: ${fieldReads}`)
  assert.equal(paneRay(90, [arch], 0.02, { meets: 80 }).fieldReads, 0, 'a hit reads none')
  assert.ok(Math.abs(floatOf(entry[1]!) - 0.02) < 1e-6, `${floatOf(entry[1]!)}`)
})

// Mutant: a mesh's voxel read as four times its bias, whatever the share.
test('a mesh is told finer than the field by its voxel, whatever the share of it its surface is told off by', () => {
  // The voxel of the field is 36 cm: a surface told 20 cm off by a whole voxel is finer, one told 10 cm off by a tenth is not.
  const told = (bias: number, share: number) =>
    paneRay(90, [{ ...SLAT, bias }], 0.02, { share }).wanted
  assert.deepEqual([told(20, 1), told(10, 0.1), told(0, 0)], [true, false, true])
})

test('a mesh the global field tells as finely is marched at its whole width when the ray starts out of its box, however near: a thin wall of it is not stepped over', () => {
  const slat = { centre: [0, 0, 150], half: 5 }
  const wall = { centre: [0, 0, 60], half: 40, bias: 10 }
  // The march widens a surface by its bias once it has read twice that bias (`msdfTraceMesh`).
  assert.deepEqual(paneRay(90, [slat, wall]).widths, [0, 20 / 40])
})

test('a mesh the global field tells as finely is read by no pane ray that stays out of its box, however far it is told off its surface', () => {
  const slat = { centre: [0, 0, 150], half: 5 }
  const ground = { centre: [0, -70, 60], half: 60, bias: 40 }
  const alone = paneRay(90, [slat])
  const over = paneRay(90, [slat, ground])
  assert.equal(over.fieldReads, alone.fieldReads)
  assert.deepEqual(over.widths, alone.widths)
})

test('the record of a mesh whose box a pane’s ray stays out of is read once, not again by the second turn', () => {
  const slat = { centre: [0, 0, 150], half: 5 }
  const ground = { centre: [0, -70, 60], half: 60, bias: 40 }
  assert.deepEqual(paneRay(90, [slat, ground]).records, [0, 1])
  // One it crosses is read again.
  const wall = { centre: [0, 0, 60], half: 40, bias: 10 }
  assert.deepEqual(paneRay(90, [slat, ground, wall]).records, [0, 1, 2, 2])
})
