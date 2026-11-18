// The shell of a world's assemblies (`worldAssemblies.ts`) over a family of its own
// (`../host/onDemand.ts`), whose code is a stand-in that lists what joins: the meshes seated before
// the code arrived join at its arrival, a world gone before makes nothing, a refused family is
// asked again at the end of its pause — a static page seats every mesh once, no seat comes again —,
// and a seat that can join no assembly asks nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { onDemand } from '../host/onDemand.ts'
import type { Batch } from './batches.ts'
import type { Parts } from './assemblies/assemblyState.ts'
import type { createWorldAssemblies } from './assemblies/assemblies.ts'
import { worldAssemblies } from './worldAssemblies.ts'

/** A batch whose cut took its roots, or not, and is dynamic, or not. */
const batchOf = (roots: boolean, dynamic = false) =>
  ({
    cut: { runtime: { roots: roots ? {} : undefined }, dynamic: dynamic ? {} : undefined },
  }) as unknown as Batch

/**
 * A world's shell over a family whose import is counted, refused while `refusing`, and answered once
 * `land` is called — at once where it was before —; its code a stand-in that counts the assemblies
 * made and lists each mesh they are told seated. `seat` seats a mesh in a batch, as the world's
 * batches do, and tells the shell.
 */
function shellOver() {
  const seen = { imports: 0, made: 0, joined: [] as Mesh[], refusing: false }
  let land = () => {}
  const arrived = new Promise<void>((go) => (land = go))
  const code = {
    createWorldAssemblies: () => {
      seen.made++
      return { seated: (mesh: Mesh) => void seen.joined.push(mesh) }
    },
  } as unknown as { createWorldAssemblies: typeof createWorldAssemblies }
  const family = onDemand(
    'run-time assemblies',
    async () => {
      seen.imports++
      if (seen.refusing) throw new Error('CHUNK_MISSING')
      await arrived
      return code
    },
    () => {},
  )
  const seats = new Map<Mesh, { batch: Batch }>()
  const shell = worldAssemblies({ batches: { seats } } as unknown as Parts, family)
  const seat = (batch: Batch) => {
    const mesh = {} as Mesh
    seats.set(mesh, { batch })
    shell.seated(mesh, batch)
    return mesh
  }
  return { seen, family, shell, seat, land }
}

test('meshes seated before the code arrived join their group at its arrival; a world gone before makes nothing', async () => {
  const { seen, family, seat, land } = shellOver()
  const meshes = [seat(batchOf(true)), seat(batchOf(true))]
  assert.deepEqual([seen.imports, seen.made], [1, 0], 'asked once, on its way')
  land()
  await family.settled()
  assert.deepEqual([seen.made, seen.joined], [1, meshes], 'made at its arrival, each mesh joined')
  const late = seat(batchOf(true))
  assert.deepEqual(seen.joined, [...meshes, late], 'one seated after joins at once')

  const gone = shellOver()
  gone.seat(batchOf(true))
  gone.shell.dispose()
  gone.land()
  await gone.family.settled()
  assert.deepEqual([gone.seen.made, gone.seen.joined], [0, []], 'gone before: nothing made')
})

// Before, the shell waited for the code without its `paused`: a refused family was asked again only
// by the next seat, which a static page, all of it seated at the first frame, never makes — its
// cells never merged for the session.
test('a refused family is asked again once its pause ends, while a mesh seated may join, and joins it then', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const before = stillClock(1000)
  try {
    const { seen, family, seat, land } = shellOver()
    seen.refusing = true
    land()
    const mesh = seat(batchOf(true))
    await family.settled()
    assert.deepEqual([seen.imports, seen.made], [2, 0], 'refused: two attempts, nothing made')
    seen.refusing = false
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      t.mock.timers.tick(RETRY_AFTER_CAP_MS)
      await family.settled()
      assert.deepEqual(
        [seen.imports, seen.made, seen.joined],
        [3, 1, [mesh]],
        'asked again, joined',
      )
    } finally {
      after()
    }
  } finally {
    before()
  }
})

// Before, the first mesh seated asked the family whatever it was: a page of dynamic meshes, or of
// shapes that keep no roots, fetched the code of assemblies none of them can join.
test('a seat that can join no assembly asks nothing; one that can asks the family', async () => {
  const { seen, seat } = shellOver()
  seat(batchOf(false))
  seat(batchOf(true, true))
  assert.equal(seen.imports, 0, 'no roots, or dynamic: nothing asked')
  seat(batchOf(true))
  assert.equal(seen.imports, 1, 'one that may join: asked')
})
