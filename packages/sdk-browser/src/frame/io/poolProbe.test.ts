// The geometry pool laid out again for the pages a join brings (`growWebgpuPagePool`) asks the device
// for the buffer it lays its cache out in (`resizedBytes`) — never for its slots at their widest, which
// a pool holding the catalogue at its homes never takes —, a probe let go as it is made, before the
// device answers; and it asks nothing where the cache keeps the buffer it holds. Where each join
// probed the pool's slots' bytes and let the probe go once the device answered, the city page's 766 MiB
// of homes asked 1.26 GB at every join, alive through the frames the answer took.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createGpuPageCache } from '../../geometry/pages/pool/pages.ts'
import { pageHomes } from '../../geometry/pages/pool/homes.ts'
import { geometryPoolFor } from '../../session/memory/pools.ts'
import { growWebgpuPagePool } from './memory.ts'

const LIMITS = { maxBufferSize: 1 << 20, maxStorageBufferBindingSize: 1 << 20 }
const PROBE = 'Trillion3D pool probe'
/** The pool's rule: the budget's slots of the widest page, 40 bytes, fewer than the catalogue's
 *  pages, which the homes hold in less. */
const SHAPE = { pageBytes: 40, uniquePages: 100, rootPages: 0 }
const BUDGET = 400

test('a join probes the buffer the pool is laid out in, let go before the device answers, and none where it is kept', async () => {
  const gpu = fakeDevice({ limits: LIMITS })
  const { device, buffers, destroyed } = gpu
  const probes = () => buffers.filter(({ label }) => label === PROBE)
  // What the device answers a scope with comes after the probe's making: was any probe alive then?
  const pop = device.popErrorScope.bind(device),
    aliveAtAnswer: number[] = []
  device.popErrorScope = () => {
    aliveAtAnswer.push(probes().filter((probe) => !destroyed.includes(probe)).length)
    return pop()
  }
  const homes = pageHomes(
    new Map([
      ['a', 8],
      ['b', 8],
    ]),
  )
  const cache = createGpuPageCache(
    device,
    { read: async () => new Uint8Array(8) },
    {
      pageBytes: SHAPE.pageBytes,
      slots: 2,
      homes,
    },
  )
  const poolFor = (budgetBytes: number) => geometryPoolFor({ budgetBytes, ...SHAPE })
  const setup = {
    geometryPool: poolFor(BUDGET),
    geometryPoolFor: poolFor,
    get slots() {
      return this.geometryPool.slots
    },
  }
  const rt = {
    setup,
    gpu: { device, cache },
    run: { lost: false, funding: { pending: Promise.resolve() } },
    diag: { engineDiagnostic() {} },
  }
  const join = (unit: string) =>
    growWebgpuPagePool(rt as never, { pageBytes: SHAPE.pageBytes, widths: new Map([[unit, 8]]) })
  assert.equal(await join('c'), true, 'the first join is laid out')
  assert.deepEqual(
    probes().map(({ size }) => size),
    [cache.buffer.size],
    `one probe, of the buffer made (${cache.buffer.size} bytes), not the slots' ${setup.geometryPool.allocatedBytes}`,
  )
  assert.deepEqual(aliveAtAnswer, [0], 'the probe let go before the device answered')
  const held = cache.buffer
  assert.equal(await join('d'), true, 'the second join is laid out')
  assert.equal(cache.buffer, held, 'its page fits the room the first left: the buffer kept')
  assert.equal(probes().length, 1, 'no probe where the buffer is kept')
})
