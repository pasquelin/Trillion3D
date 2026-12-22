// A ledger's snapshot after an allocation sums its labels, never its allocations one by one
// (`ledgerBooks.ts`, `LedgerBooks.labels`): a scene whose meshes land one after the other makes
// tables for each, and the admission of each reads a snapshot (`targetFunding.ts`). Summed from every
// live allocation, a-meadow-in-the-wind's ~1800 terrain levels spent a seventh of the main thread so
// while it loaded (#1677).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuDeviceLedger } from './deviceLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** Allocations held, under a few labels. */
const HELD = 2000,
  LABELS = ['Trillion3D pages', 'Trillion3D cut tables', 'Trillion3D uniforms']

/** The largest map `read` iterates: each `Map` walked while it runs, by its size. */
function largestWalked(read: () => void) {
  const proto = Map.prototype as unknown as Record<string | symbol, (...a: unknown[]) => unknown>
  const names = ['values', 'entries', 'keys', 'forEach', Symbol.iterator] as const
  const kept = names.map((name) => proto[name])
  let largest = 0
  names.forEach((name, k) => {
    proto[name] = function (this: Map<unknown, unknown>, ...args: unknown[]) {
      largest = Math.max(largest, this.size)
      return kept[k].apply(this, args)
    }
  })
  try {
    read()
  } finally {
    names.forEach((name, k) => (proto[name] = kept[k]))
  }
  return largest
}

test('a snapshot after one allocation walks the labels, never the allocations held', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device)
  const buffers = Array.from({ length: HELD }, (_, k) =>
    device.createBuffer({ label: LABELS[k % 3], size: 4 * (k + 1), usage: GPUBufferUsage.STORAGE }),
  )
  ledger.snapshot()
  device.createBuffer({ label: LABELS[0], size: 8, usage: GPUBufferUsage.STORAGE })
  let snapshot = ledger.snapshot()
  assert.ok(
    largestWalked(() => {
      device.createBuffer({ label: LABELS[1], size: 8, usage: GPUBufferUsage.STORAGE })
      snapshot = ledger.snapshot()
    }) <= LABELS.length,
    'a snapshot walks no map as large as the allocations',
  )
  // The sums as the allocations stand, by label, the heaviest first.
  const sums = new Map<string, number>()
  buffers.forEach((buffer, k) =>
    sums.set(LABELS[k % 3], (sums.get(LABELS[k % 3]) ?? 0) + buffer.size),
  )
  sums.set(LABELS[0], sums.get(LABELS[0])! + 8)
  sums.set(LABELS[1], sums.get(LABELS[1])! + 8)
  assert.deepEqual(snapshot.byLabel, Object.fromEntries(sums))
  assert.equal(
    snapshot.bytes,
    [...sums.values()].reduce((a, b) => a + b),
  )
  assert.equal(snapshot.live, HELD + 2)
  // One destroyed is given back, and a label left with nothing live leaves the sums.
  buffers[0].destroy()
  assert.equal(ledger.snapshot().byLabel[LABELS[0]], sums.get(LABELS[0])! - 4)
  const lone = device.createBuffer({
    label: 'Trillion3D lone',
    size: 4,
    usage: GPUBufferUsage.STORAGE,
  })
  assert.equal(ledger.snapshot().byLabel['Trillion3D lone'], 4)
  lone.destroy()
  assert.equal('Trillion3D lone' in ledger.snapshot().byLabel, false)
})
