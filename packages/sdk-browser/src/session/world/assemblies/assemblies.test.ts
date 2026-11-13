import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { ObjectPhysics } from '../../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Batch } from '../batches.ts'
import type { ModelSession } from '../models/modelJoin.ts'
import { createWorldAssemblies } from './assemblies.ts'
import { fakeBatch, fakeMesh } from './assemblies.fixture.ts'
import { assignOffsetSwitches } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'

const [batch, mesh] = [fakeBatch, fakeMesh]

/** A world of fake parts, a mocked clock and mocked timers: nothing waits for real. The objects it
 *  names one by one are `named`'s. */
const world = (t: TestContext, named?: () => readonly Object3D[]) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let clock = 0
  t.mock.method(performance, 'now', () => clock)
  const calls = { shown: 0, touch: 0, writeOwner: 0, seat: 0, unseat: 0, wake: 0 }
  const seats = new Map<Mesh, { batch: Batch; row: number }>()
  const assemblies = createWorldAssemblies({
    batches: {
      seats,
      seat: () => void calls.seat++,
      unseat: () => void calls.unseat++,
    } as unknown as Parameters<typeof createWorldAssemblies>[0]['batches'],
    shown: () => (calls.shown++, true),
    touch: () => void calls.touch++,
    writeOwner: () => void calls.writeOwner++,
    hold: () => {},
    release: () => {},
    wake: () => void calls.wake++,
    named,
  })
  return {
    assemblies,
    calls,
    seats,
    advance(ms: number) {
      clock += ms
      t.mock.timers.tick(ms)
    },
  }
}

const sourceResident = { sourceResident: () => false } as unknown as ModelSession

test('a placement whose batch has no roots, or is dynamic, joins no group and asks no frame', (t) => {
  const { assemblies, calls, advance } = world(t)
  assemblies.seated(mesh(), batch({ roots: undefined }))
  assemblies.seated(mesh(), batch({ dynamic: true }))
  advance(1000)
  assert.equal(calls.shown, 0)
  assert.equal(calls.wake, 0)
  assert.equal(assemblies.step(sourceResident), false)
})

test('a placement whose batch keeps its roots joins a group and a frame is asked once it is quiet', (t) => {
  const { assemblies, calls, advance } = world(t)
  assemblies.seated(mesh(), batch())
  assert.equal(calls.shown, 1)
  advance(499)
  assert.equal(calls.wake, 0)
  advance(1)
  assert.equal(calls.wake, 1)
})

test('a session without sourceResident merges nothing, even with quiet placements in one cell', (t) => {
  const { assemblies, calls, seats, advance } = world(t)
  const stone = batch()
  for (const x of [0, 1]) {
    const placed = mesh(x)
    seats.set(placed, { batch: stone, row: 0 })
    assemblies.seated(placed, stone)
  }
  advance(2000)
  assert.equal(assemblies.step(undefined), false)
  assert.equal(assemblies.step({} as unknown as ModelSession), false)
  assert.equal(calls.writeOwner, 0)
  assert.equal(calls.seat, 0)
  assert.equal(calls.touch, 0)
})

test('a mesh that leaves, or a node that moves, before any group was named costs nothing', (t) => {
  const { assemblies } = world(t)
  assert.doesNotThrow(() => assemblies.left(mesh()))
  let walks = 0
  const node = { traverse: () => void walks++ } as unknown as Object3D
  assert.doesNotThrow(() => assemblies.moved(node))
  assert.equal(walks, 0)
})

test('a node that moves once a mesh named a group is walked', (t) => {
  const { assemblies } = world(t)
  assemblies.seated(mesh(), batch())
  let walks = 0
  assemblies.moved({ traverse: () => void walks++ } as unknown as Object3D)
  assert.equal(walks, 1)
})

test('a placement still waiting only waits again when it moves, its group read once quiet', (t) => {
  const { assemblies, calls, seats, advance } = world(t)
  const placed = mesh(0, { traverse: (visit: (node: unknown) => void) => visit(placed) })
  const stone = batch()
  seats.set(placed, { batch: stone, row: 0 })
  assemblies.seated(placed, stone)
  assert.equal(calls.shown, 1)
  for (let frame = 0; frame < 9; frame++) {
    advance(100)
    assemblies.moved(placed as unknown as Object3D)
    assemblies.step(sourceResident)
  }
  assert.equal(calls.shown, 1, 'it moves: nothing is read of it')
  advance(500)
  assemblies.step(sourceResident)
  assert.equal(calls.shown, 2, 'quiet: its group is read, once')
  advance(1000)
  assemblies.step(sourceResident)
  assert.equal(calls.shown, 2)
})

test('a placement that waits leaves its group once quiet if it no longer names it', (t) => {
  const { assemblies, calls, seats, advance } = world(t)
  const placed = mesh(0, {
    physics: new ObjectPhysics('static'),
    traverse: (visit: (node: unknown) => void) => visit(placed),
  })
  const stone = batch()
  seats.set(placed, { batch: stone, row: 0 })
  assemblies.seated(placed, stone)
  assemblies.moved(placed as unknown as Object3D)
  ;(placed as unknown as { physics: unknown }).physics = new ObjectPhysics('dynamic')
  advance(500)
  assemblies.step(sourceResident)
  const before = calls.shown
  assemblies.moved(placed as unknown as Object3D)
  assert.equal(calls.shown, before + 1, 'out of its group: a move asks whether it is shown')
})

test('an ordinary placement is not the mesh a merged cell is drawn by', (t) => {
  const { assemblies } = world(t)
  const placed = mesh()
  assemblies.seated(placed, batch())
  assert.equal(assemblies.owns(placed), false)
})

test('a mesh seated twice in the same batch joins once; in another batch it leaves its group', (t) => {
  const { assemblies, calls } = world(t)
  const placed = mesh()
  const stone = batch()
  assemblies.seated(placed, stone)
  assemblies.seated(placed, stone)
  assert.equal(calls.shown, 1)
  assemblies.seated(placed, batch())
  assert.equal(calls.shown, 2)
  assemblies.seated(placed, batch({ dynamic: true }))
  assert.equal(calls.shown, 2)
})

test('a mesh seated again in the same batch, now a body the simulation moves, leaves its group', (t) => {
  const { assemblies, calls } = world(t)
  const placed = mesh(0, { physics: new ObjectPhysics('static') })
  const stone = batch()
  assemblies.seated(placed, stone)
  ;(placed as unknown as { physics: unknown }).physics = new ObjectPhysics('dynamic')
  assemblies.seated(placed, stone)
  ;(placed as unknown as { physics: unknown }).physics = new ObjectPhysics('static')
  assemblies.seated(placed, stone)
  assert.equal(calls.shown, 2, 'it left, then joined again once static')
})

test('a cell whose request throws gives up and frees its build', async (t) => {
  const { assemblies, calls, seats, advance } = world(t)
  const stone = batch()
  // Both at the origin: one cell.
  for (const x of [0, 0]) {
    const placed = mesh(x)
    seats.set(placed, { batch: stone, row: 0 })
    assemblies.seated(placed, stone)
  }
  // Its roots gone once it joined: the request reads none and throws.
  ;(stone.cut.runtime as { roots: unknown }).roots = undefined
  advance(1000)
  assemblies.step(sourceResident) // placed in their cell, quiet in another half second
  advance(1000)
  const woken = calls.wake
  assert.doesNotThrow(() => assemblies.step(sourceResident))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls.wake, woken + 1, 'the build is let go')
  assert.equal(calls.seat, 0, 'nothing merged')
  assert.equal(assemblies.step(sourceResident), false, 'given up, it waits on nothing')
  // A session opens: the cell given up is merged again.
  assemblies.reopened()
  assemblies.step(sourceResident)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls.wake, woken + 2, 'built again once a session opened')
})

test('a switch written on a placement, which tells no link, moves it to the group it names', (t) => {
  const { assemblies, calls, seats } = world(t)
  const placed = mesh(0, { index: 0 })
  const stone = batch()
  seats.set(placed, { batch: stone, row: 0 })
  assemblies.seated(placed, stone)
  assemblies.step(sourceResident)
  assert.equal(calls.shown, 1)
  assignOffsetSwitches(placed as never, { renderCustomDepth: true })
  assemblies.step(sourceResident)
  assert.equal(calls.shown, 2, 'it left and joined again')
  assemblies.step(sourceResident)
  assert.equal(calls.shown, 2, 'read once')
})

test('a disposed world asks no frame again', (t) => {
  const { assemblies, calls, advance } = world(t)
  assemblies.seated(mesh(), batch())
  assemblies.dispose()
  advance(1000)
  assert.equal(calls.wake, 0)
})

test('an object an outline names draws itself: its placements leave their group, and come back', (t) => {
  let named: Mesh[] = []
  const { assemblies, calls, seats } = world(t, () => named)
  const placed = mesh(0, { traverse: (visit: (node: unknown) => void) => visit(placed) })
  const stone = batch()
  seats.set(placed, { batch: stone, row: 0 })
  assemblies.seated(placed, stone)
  assert.equal(calls.shown, 1)
  named = [placed]
  assemblies.step(sourceResident)
  assert.equal(calls.shown, 1, 'outlined: it joins none')
  named = []
  assemblies.step(sourceResident)
  assert.equal(calls.shown, 2, 'let go: it joins its group again')
})

test('an object named, then destroyed before the next image, is walked no more: its placements left with it', (t) => {
  let named: Mesh[] = []
  const { assemblies, seats } = world(t, () => named)
  const placed = mesh(0, {
    _alive: true,
    traverse(visit: (node: unknown) => void) {
      if (!(placed as unknown as { _alive: boolean })._alive)
        throw new Error('Scene node was destroyed')
      visit(placed)
    },
  })
  const stone = batch()
  seats.set(placed, { batch: stone, row: 0 })
  assemblies.seated(placed, stone)
  named = [placed]
  assemblies.step(sourceResident)
  // Destroyed in the task the image after it was named, its holder already letting it go.
  ;(placed as unknown as { _alive: boolean })._alive = false
  named = []
  assert.doesNotThrow(() => assemblies.step(sourceResident))
})
