// A pool of meshes merged in a cell (`remerge.fixture.ts`) that each frame leaves the scene and
// comes back as it stood (#1787): the cell stays merged, nothing is merged again nor joins the
// session. One that comes back elsewhere leaves the cell, as one moved in the scene does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { remergingCell } from './remerge.fixture.ts'

// Mutant: `moved` told of every node back (`returns.ts`), red: the cell undone at the first turn.
test('meshes gone and back as they stood each frame leave their merged cell as it is', async (t) => {
  const { world, meshes, frame, givesWay, ...cell } = await remergingCell(t)
  const state = () => {
    const { joins, sources, pools, probes } = cell.counts()
    return [
      cell.mergedLive(),
      cell.mergedKeys(),
      meshes.map(givesWay),
      joins,
      sources,
      pools,
      probes,
    ]
  }
  const before = state()
  assert.deepEqual(
    before[2],
    meshes.map(() => true),
  )
  for (let turn = 0; turn < 30; turn++) {
    for (const mesh of meshes) world.scene.remove(mesh)
    for (const mesh of meshes) world.scene.add(mesh)
    await frame()
    assert.deepEqual(state(), before, `turn ${turn}`)
  }
  await cell.settled('the pool stopped')
  assert.deepEqual(state(), before)
  // One back elsewhere is merged where it stands now.
  const [moved] = meshes
  world.scene.remove(moved)
  moved.position.x -= 0.01
  // Mutant: `Assemblies.moved` told of each node back, red: every node back walks what is under it.
  const walks = t.mock.method(Object3D.prototype, 'traverse')
  world.scene.add(moved)
  assert.equal(walks.mock.callCount(), 1, 'the add itself alone walks what enters')
  walks.mock.restore()
  await cell.merged('the cell merged again, the mesh back elsewhere')
  assert.notDeepEqual(cell.mergedKeys(), before[1])
})

// Mutant: `Joined.world` read again out of `back` (`assemblies.ts`), red: undone each time.
test('a mesh whose shadow is written while away undoes its cell once, as in the scene', async (t) => {
  const { world, meshes, frame, ...cell } = await remergingCell(t)
  const state = () => [cell.mergedLive(), cell.mergedKeys(), cell.counts().joins]
  // Its cell is merged without it from then on.
  const flip = async () => {
    world.scene.remove(meshes[1])
    meshes[1].castShadow = !meshes[1].castShadow
    world.scene.add(meshes[1])
    await frame()
    const at = state()
    await cell.settled('its shadow written')
    return [at, state()]
  }
  await flip()
  await flip()
  meshes[0].position.x -= 0.01
  await cell.settled('the cell merged again for another')
  const once = state()
  assert.deepEqual(once[0], [true])
  for (let k = 0; k < 3; k++) assert.deepEqual(await flip(), [once, once], `flip ${k}`)
})

// Mutant: `cells` unread in `own` or `park` (`../seats.ts`), red: the epoch moves.
test('a cell undone and merged again takes and frees its own row alone: the seat epoch stands', async (t) => {
  const { world, meshes, ...cell } = await remergingCell(t)
  const epoch = () => world.scene._link!.seatEpoch!(),
    before = epoch(),
    keys = cell.mergedKeys()
  meshes[0].position.x -= 0.01
  await cell.merged('the cell merged again, a mesh moved')
  assert.notDeepEqual(cell.mergedKeys(), keys)
  assert.equal(epoch(), before)
})
