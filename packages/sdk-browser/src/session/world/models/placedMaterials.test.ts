// A placement of a compiled model wears a page's material in one of its slots: that placement's meshes of the slot are drawn
// from a variant of their source wearing it, the other placements left as their file made them,
// nothing of the model's pages or tables copied for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { microtaskTurns } from '../../../../../../tests/kit/turns.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import type { ModelMeshSource } from './modelMeshSource.ts'
import { placeModel } from './loadedModel.ts'
import { dressedWorld } from './placedMaterials.fixture.ts'
import { LIVE_MS } from '../residentWait.ts'
import { SESSION_CLOSED } from '../../../placement/engineSceneUpdates.ts'
import { rowFree } from '../../../placement/rows/rows.ts'

const red = () => material.meshStandard({ color: 0xff0000 })
const URL = 'file:///cache/manifest.json'

/** `world`'s session running, its placements posed, then its first one dressed in red on its trim,
 *  the dress's join awaited. */
async function trimmedRunning(world: Awaited<ReturnType<typeof dressedWorld>>) {
  world.joins.opened(world.members)
  world.dressing.opened(world.members)
  world.pose()
  world.wear(world.first, 'trim', red())
  world.dressing.seat(world.members, world.session)
  await world.dressing.flying
}

test('a compiled model lists its material slots, and each placement what it wears in them', async () => {
  const { first, second } = await dressedWorld()
  const coat = red()
  const listed = first.materials.map(({ index, name, material: worn }) => [index, name, worn])
  assert.deepEqual(listed, [
    [0, 'paint', null],
    [1, 'trim', null],
  ])
  assert.ok(first.setMaterial('trim', coat) === first, 'a slot by its name')
  assert.deepEqual(
    first.materials.map((slot) => slot.material),
    [null, coat],
  )
  assert.deepEqual(
    second.materials.map((slot) => slot.material),
    [null, null],
    'the other placement is left',
  )
  first.setMaterial(1, null)
  assert.equal(first.materials[1].material, null, 'the file’s material given back')
  for (const slot of ['chrome', 7])
    assert.throws(() => first.setMaterial(slot, coat), { code: 'UNKNOWN_MATERIAL' })
})

test('a placement dressed in a material draws that slot from a variant, the other from its file', async () => {
  const world = await dressedWorld()
  world.wear(world.first, 'paint', red())
  world.dressing.seat(world.members, undefined)
  world.dressing.opened(world.members) // the session opening on them
  world.pose()
  // The hull, the rail, the door; then the hull and the door in red, the first placement's alone.
  assert.deepEqual(world.shown(), ['file 01', 'file 11', 'file 01', 'variant 10', 'variant 10'])
  const rowed = world.models.drawsOf(world.first).rowed as ModelMeshSource[]
  const [hull, , door, hullRed, doorRed] = rowed
  // Compared by identity: a source holds a model's graph, no message to print.
  assert.ok(hullRed.base === hull && doorRed.base === door, 'each stands in for its own')
  assert.ok(hullRed.geometry === hull.geometry, 'the same mesh, the same pages')
  assert.deepEqual([hullRed.mesh, hullRed.primitives], [hull.mesh, hull.primitives])
  assert.deepEqual((hullRed.declaration as { baseColor: number[] }).baseColor, [1, 0, 0])
  assert.ok(hull.declaration === world.paint, 'the file’s surface is left as it was')
  const { variants } = world.models.drawsOf(world.first)
  assert.ok(variants.length === 2 && variants[0] === hullRed && variants[1] === doorRed)
  // The first placement holds its row in red alone, the second its own in the file's.
  const free = ({ rows }: ModelMeshSource) => [0, 1].map((index) => rowFree({ rows, index }))
  assert.deepEqual(
    [free(hull), free(hullRed)],
    [
      [true, false],
      [false, true],
    ],
  )
})

test('placements wearing the same parameters share one variant: nothing is copied per placement', async () => {
  const world = await dressedWorld()
  world.wear(world.first, 0, red())
  world.wear(world.second, 0, red())
  world.dressing.seat(world.members, undefined)
  world.dressing.opened(world.members)
  world.pose()
  assert.deepEqual(world.shown(), ['file 00', 'file 11', 'file 00', 'variant 11', 'variant 11'])
  const { rowed, draws } = world.models.drawsOf(world.first)
  assert.equal(draws.length, 3, 'the record’s own sources, one per mesh of its file')
  const [hull, , , hullRed] = rowed as ModelMeshSource[]
  assert.ok(hullRed.rows.sources![1] === hull.rows.sources![1], 'the same mesh poses its rows')
  assert.equal(world.materials.counts.duplicates, 1, 'one entry for the two materials')
})

test('a placement made after a dress grows the variants with the record’s sources', async () => {
  const world = await dressedWorld()
  world.wear(world.first, 0, red())
  world.dressing.seat(world.members, undefined)
  world.dressing.opened(world.members)
  const third = placeModel(world.first)
  world.add(third)
  world.models.place(third, world.session)
  world.scene.updateMatrixWorld(true)
  world.models.pose(third, true)
  const rowed = world.models.drawsOf(world.first).rowed
  assert.ok(
    rowed.every(({ rows }) => rows.capacity >= 3),
    'every source and variant grown',
  )
  assert.deepEqual(
    rowed.map(({ rows }) => rows.live[2]),
    [1, 1, 1, 0, 0],
    'the new placement in its file’s paint',
  )
})

test('a running session takes the variant, and the placement keeps its file’s until it draws', async () => {
  const world = await dressedWorld()
  world.joins.opened(world.members)
  world.dressing.opened(world.members)
  world.pose()
  world.wear(world.first, 'trim', red())
  world.dressing.seat(world.members, world.session)
  assert.equal(world.dressing.handOver(world.session), true, 'resident, but not joined yet')
  const before = ['file 11', 'file 11', 'file 11', 'variant 00']
  assert.deepEqual(world.shown(), before, 'the rail still drawn in its file’s trim')
  await world.dressing.flying
  assert.deepEqual(world.calls, ['add 1/1'], 'the variant joined as a batch does')
  world.resident.now = false
  assert.equal(world.dressing.handOver(world.session), true, 'its pages not resident yet')
  assert.deepEqual(world.shown(), before, 'no image shows neither')
  world.resident.now = true
  assert.equal(world.dressing.handOver(world.session), false)
  assert.deepEqual(world.shown(), ['file 11', 'file 01', 'file 11', 'variant 10'])
  const { written } = world
  assert.ok(written.length === 1 && written[0] === world.first, 'its rows written whole, once')
  // Its file's trim again: shown in its source at the next hand-over, the variant let go at the
  // next opening.
  world.wear(world.first, 'trim', null)
  world.dressing.seat(world.members, world.session)
  assert.equal(world.dressing.handOver(world.session), false)
  assert.deepEqual(world.shown(), ['file 11', 'file 11', 'file 11', 'variant 00'])
  world.dressing.opened(world.members)
  assert.equal(world.models.drawsOf(world.first).variants.length, 0, 'no placement wears it')
})

test('a variant the session refuses is said by name, the placement left in its file’s material', async () => {
  const world = await dressedWorld()
  world.session.addPlacements = () => Promise.resolve('a catalogue past its keys')
  await trimmedRunning(world)
  assert.equal(world.dressing.handOver(world.session), false, 'no frame waits on it')
  assert.deepEqual(world.said, [
    [`a material of a placement of ${URL}`, 'a catalogue past its keys'],
  ])
  assert.deepEqual(world.shown(), ['file 11', 'file 11', 'file 11', 'variant 00'])
})

// Mutant: the wait dropped as its last dress is refused (`handDressesOver`), red: `variant 00`.
test('a material the session refuses leaves the one asked before it, on its way still, to be worn (#1836)', async () => {
  const world = await dressedWorld()
  world.joins.opened(world.members)
  world.dressing.opened(world.members)
  world.pose()
  let join = () => {}
  const answers = [
    new Promise<undefined>((settle) => void (join = () => settle(undefined))),
    Promise.resolve('a catalogue past its keys'),
  ]
  world.session.addPlacements = () => answers.shift()!
  for (const color of [0xff0000, 0x0000ff]) {
    world.wear(world.first, 'trim', material.meshStandard({ color }))
    world.dressing.seat(world.members, world.session)
  }
  while (!world.said.length) await new Promise((settle) => setImmediate(settle))
  assert.equal(world.dressing.handOver(world.session), true, 'the first joins still')
  join()
  await world.dressing.flying
  assert.equal(world.dressing.handOver(world.session), false)
  assert.deepEqual(world.shown().slice(1), ['file 01', 'file 11', 'variant 10', 'variant 00'])
})

// Mutants: `settled` out of `handDressesOver`, or `waited` not begun again, red.
test('the wait of a model no image drew starts as its own join ends, and its pages are waited for after it (#1836)', async () => {
  const world = await dressedWorld()
  world.joins.opened(world.members)
  world.dressing.opened(world.members)
  world.pose()
  let join = () => {}
  world.session.addPlacements = () => new Promise((settle) => void (join = () => settle(undefined)))
  world.unseen.add(world.first)
  world.wear(world.first, 'trim', red())
  world.dressing.seat(world.members, world.session)
  await microtaskTurns(20)
  world.ended.now = false
  world.dressing.handOver(world.session, LIVE_MS)
  assert.equal(world.dressing.dressing(world.first), true, 'joining itself: no wait counted')
  world.ended.now = true
  world.dressing.handOver(world.session, LIVE_MS)
  assert.equal(world.dressing.dressing(world.first), false, 'held `LIVE_MS`, no more')
  join()
  await world.dressing.flying
  world.resident.now = false
  assert.equal(world.dressing.handOver(world.session, 16), true, 'on the screen: its pages awaited')
  assert.equal(world.shown()[3], 'variant 00')
})

test('a variant whose join a closing session ended is said by no one: the next opening takes it', async () => {
  for (const [what, ends, stopped] of [
    ['answered closed', () => Promise.resolve(SESSION_CLOSED), false],
    ['thrown by a lost device', () => Promise.reject(new Error('WEBGPU_LOST')), true],
  ] as const) {
    const world = await dressedWorld()
    world.session.addPlacements = ends
    world.session.stopped = () => stopped
    await trimmedRunning(world)
    assert.deepEqual(world.said, [], what)
  }
})

test('what a placement’s material cannot draw is said by name: a parameter, a mesh the cells place', async () => {
  const world = await dressedWorld({ cells: true })
  world.wear(world.first, 'trim', material.meshPhysical({ iridescence: 1 }))
  world.dressing.seat(world.members, undefined)
  world.wear(world.first, 'trim', material.meshPhysical({ iridescence: 1, roughness: 0.5 }))
  world.dressing.seat(world.members, undefined)
  assert.deepEqual(world.notDrawn, ['iridescence'], 'as any material of the world, once')
  const cells = `the material of slot 1 of ${URL}: a partition's cells place its meshes`
  assert.deepEqual(world.notices, [cells], 'once a model and slot')
  assert.equal(world.models.drawsOf(world.first).variants.length, 2, 'the rail still wears it')
})

test('a placement in a world tells it a material it wears was set or written, out of one never', async () => {
  const { first } = await dressedWorld()
  const told: unknown[] = []
  const link = { content: (node) => told.push(node) } as Partial<SceneLink> as SceneLink
  first._link = link
  const coat = red()
  first.setMaterial(0, coat)
  coat.roughness = 0.5
  first.setMaterial(1, coat)
  coat.roughness = 0.4
  // Counted, never compared whole: a model's graph is no message to print.
  assert.equal(told.length, 4, 'set, written, set again, written once')
  assert.ok(
    told.every((node) => node === first),
    'the placement itself told',
  )
  first._link = null
  coat.roughness = 0.3
  assert.equal(told.length, 4, 'out of a world, nothing it wears holds it')
})

test('a material written after the dress repaints its variant in place: no new variant joins', async () => {
  const world = await dressedWorld()
  world.joins.opened(world.members)
  world.dressing.opened(world.members)
  const coat = red()
  world.wear(world.first, 'trim', coat)
  world.dressing.seat(world.members, world.session)
  await world.dressing.flying
  world.dressing.handOver(world.session)
  world.materials.takeRepainted()
  coat.color.set(0x00ff00)
  world.dressing.restyle(world.first)
  world.dressing.seat(world.members, world.session)
  await world.dressing.flying
  assert.deepEqual(world.calls, ['add 1/1'], 'the same variant')
  assert.equal(world.dressing.handOver(world.session), false)
  assert.equal(world.written.length, 1, 'worn already: its rows never written again')
  const [repainted] = world.materials.takeRepainted()
  assert.equal(repainted.entry.material.color.getHex(), 0x00ff00, 'its entry repainted')
})

test('a dress whose pages never all land is worn once it waited `LIVE_MS` of steps', async () => {
  const world = await dressedWorld()
  await trimmedRunning(world)
  world.resident.now = false
  assert.equal(world.dressing.handOver(world.session, LIVE_MS - 1), true, 'it waits on its pages')
  assert.ok(world.dressing.waiting)
  assert.equal(world.dressing.handOver(world.session, 1), false, 'then is worn all the same')
  assert.deepEqual(world.shown(), ['file 11', 'file 01', 'file 11', 'variant 10'])
})
