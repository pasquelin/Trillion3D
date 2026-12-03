// A pool that holds the catalogue at its homes grows its buffer into the room its budget gives it
// (`geometryRoomBytes`), and holds that buffer as its bytes (`GeometryPool.allocatedBytes`); a budget
// lowered under that buffer lays the pool out again, though its slots stay: back within the room
// the new budget gives it. Where only other slots or pages joining laid it out, a pool past its
// budget's room kept its buffer until the next join.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createGpuPageCache } from '../../geometry/pages/pool/pages.ts'
import { pageHomes } from '../../geometry/pages/pool/homes.ts'
import { geometryPoolFor } from '../../session/memory/pools.ts'
import { growWebgpuPagePool, setWebgpuMemoryBudgets } from './memory.ts'

const LIMITS = { maxBufferSize: 1 << 20, maxStorageBufferBindingSize: 1 << 20 }
/** Three streaming pages of the widest page's 40 bytes each: their homes are their slots' bytes. */
const SHAPE = { pageBytes: 40, uniquePages: 3, rootPages: 0, homeBytes: 120 }

test('a budget lowered under the buffer a pool grew lays it out again, its slots kept', async () => {
  const { device } = fakeDevice({ limits: LIMITS })
  const homes = pageHomes(
    new Map([
      ['a', 40],
      ['b', 40],
    ]),
  )
  const read = { read: async () => new Uint8Array(40) }
  const cache = createGpuPageCache(device, read, { pageBytes: 40, slots: 2, homes })
  const poolFor = (budgetBytes: number) => geometryPoolFor({ budgetBytes, ...SHAPE })
  const setup = {
    geometryPool: poolFor(4000),
    geometryPoolFor: poolFor,
    get slots() {
      return this.geometryPool.slots
    },
  }
  const rt = {
    setup,
    gpu: { device, cache },
    vis: {},
    run: {
      lost: false,
      funding: { pending: Promise.resolve() },
      gate: { resourcesChanged() {} },
    },
    diag: { engineDiagnostic() {} },
  }
  const grown = { pageBytes: 40, widths: new Map([['c', 40]]) }
  assert.equal(await growWebgpuPagePool(rt as never, grown), true)
  assert.equal(cache.buffer.size, 160, 'twice the two homes it held, within the budget’s room')
  assert.equal(setup.geometryPool.allocatedBytes, 160, 'what the pool holds: its buffer')
  // Three slots still, the catalogue's, and a room of their 120 bytes alone.
  const report = await setWebgpuMemoryBudgets(rt as never, { geometryPoolBytes: 80 })
  assert.equal(report.geometryPool.slots, 3)
  assert.equal(cache.buffer.size, 120, 'back within the room')
  assert.equal(report.geometryPool.allocatedBytes, 120)
})
