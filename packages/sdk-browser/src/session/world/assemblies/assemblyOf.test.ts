import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Batch } from '../batches.ts'
import { createWorldAssemblies } from './assemblies.ts'
import { fakeBatch, fakeMesh } from './assemblies.fixture.ts'
import { assemblyOf } from './assemblyOf.ts'
import type { AssemblyState } from './assemblyState.ts'
import type { Cell } from './cells.ts'
import type { Merged } from './merged.ts'
import { worldDiagnostic } from '../handles.ts'

test('a placement reads its cell once placed in it, null before and for an object no group holds', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let clock = 0
  t.mock.method(performance, 'now', () => clock)
  const seats = new Map<Mesh, { batch: Batch; row: number }>()
  const assemblies = createWorldAssemblies({
    batches: { seats, seat() {}, unseat() {} } as unknown as Parameters<
      typeof createWorldAssemblies
    >[0]['batches'],
    shown: () => true,
    touch() {},
    writeOwner() {},
    hold() {},
    release() {},
  })
  const stone = fakeBatch()
  const [a, b] = [fakeMesh(0), fakeMesh(1)]
  for (const placed of [a, b]) {
    seats.set(placed, { batch: stone, row: 0 })
    assemblies.seated(placed, stone)
  }
  const apart = fakeMesh(2)
  assemblies.seated(apart, fakeBatch({ roots: undefined }))
  assert.equal(assemblies.of(a), null, 'waiting to be placed: in no cell yet')
  clock += 2000
  t.mock.timers.tick(2000)
  // A step with no session places the quiet placements, and merges nothing.
  assemblies.step(undefined)
  const read = assemblies.of(a)
  assert.deepEqual(read, {
    cell: read!.cell,
    members: 2,
    merged: false,
    live: false,
    givesWay: false,
  })
  assert.equal(assemblies.of(b)?.cell, read!.cell, 'both in one cell')
  assert.equal(assemblies.of(apart), null, 'a batch without roots joins no group')
})

test('a placement gives way only to a live merged mesh that holds it', () => {
  const [held, aside] = [fakeMesh(0), fakeMesh(1)]
  const cell = { key: '0,0,0', members: new Set([held, aside]) } as unknown as Cell
  const state = {
    joined: new Map([held, aside].map((mesh) => [mesh, { mesh, cell }])),
  } as unknown as AssemblyState
  const read = (mesh: Mesh) => assemblyOf(state, mesh)
  assert.deepEqual(read(held), {
    ...{ cell: '0,0,0', members: 2 },
    ...{ merged: false, live: false, givesWay: false },
  })
  cell.merged = { live: false, holds: new Set([held]) } as unknown as Merged
  assert.deepEqual(read(held), {
    ...{ cell: '0,0,0', members: 2 },
    ...{ merged: true, live: false, givesWay: false },
  })
  cell.merged.live = true
  assert.equal(read(held)?.givesWay, true, 'held by the live merge')
  assert.deepEqual(read(aside), {
    ...{ cell: '0,0,0', members: 2 },
    ...{ merged: true, live: true, givesWay: false },
  })
})

test('world.diagnostic.assemblyOf reads the world it draws, null for one that draws nothing', () => {
  const placed = fakeMesh(0)
  const said = { cell: '1,0,0', members: 3, merged: true, live: true, givesWay: true }
  const drawing = worldDiagnostic(
    () => null,
    false,
    undefined,
    () => ({
      models: [],
      chain: () => undefined,
      assemblyOf: (object) => (object === placed ? said : null),
    }),
  )
  const none = worldDiagnostic(() => null)
  try {
    assert.equal(drawing.handle.assemblyOf(placed), said)
    assert.equal(drawing.handle.assemblyOf(fakeMesh(1)), null)
    assert.equal(none.handle.assemblyOf(placed), null)
  } finally {
    drawing.close()
    none.close()
  }
})
