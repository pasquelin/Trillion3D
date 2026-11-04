// What closes a batch of the install passes, what it holds and how its pages are ordered, on the
// installer alone: its passes run by no double, its pages only as long as the test needs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import {
  CLUSTER_HEADER_WORDS,
  DISK_HEADER_WORDS,
  GEOMETRY_PAGE_MAGIC,
  REF_PLACE_BITS,
} from '../../../../../sdk-core/src/page/format.ts'
import { lazyInstaller } from './installer.ts'
import { dispatched, nextTask, stagedWrites } from './installer.fixture.ts'
import { INSTALL_JOBS as JOBS, INSTALL_STAGING_BYTES as STAGING_BYTES } from './installPasses.ts'

/** Where a page is written: a streaming page a slot. */
const SLOT = 1 << 12

/**
 * A page on disk of `bytes` bytes that opens on the magic, and, with `rank`, names vertices of the
 * streaming page at that rank of its list (`namedRanks`).
 */
function diskPage(bytes = 256, rank?: number) {
  const page = new Uint8Array(bytes),
    words = new DataView(page.buffer)
  words.setUint32(0, GEOMETRY_PAGE_MAGIC, true)
  if (rank !== undefined) {
    const at = CLUSTER_HEADER_WORDS * 4,
      first = at + DISK_HEADER_WORDS * 4
    words.setUint32(at, 1, true)
    words.setUint32(at + 4, 1, true)
    words.setUint32(at + 5 * 4, first, true)
    words.setUint32(first, rank << REF_PLACE_BITS, true)
  }
  return page
}

/** An installer whose passes are compiled, on a device that runs no double of them. */
async function installer() {
  const gpu = fakeDevice({ kernel: () => () => {} })
  const pool = gpu.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE })
  const install = lazyInstaller(gpu.device, () => pool)
  await install.prepare()
  /** Stages `bytes` in slot `slot`, whose streaming page depends on the slots `list`. */
  const add = (slot: number, bytes = diskPage(), list: readonly number[] = []) =>
    install.add({
      bytes,
      offset: slot * SLOT,
      room: SLOT,
      unit: slot * SLOT,
      dependencies: () => list.map((depended) => depended * SLOT),
    })
  return {
    gpu,
    install,
    add,
    dispatched: (entry: string) => dispatched(gpu, entry),
    staged: () => stagedWrites(gpu),
  }
}

test('the job table closes a batch: its last page fits, the next opens another', async () => {
  const { install, add, dispatched, staged } = await installer()
  for (let slot = 0; slot < JOBS; slot++) add(slot)
  assert.deepEqual(dispatched('transcode'), [], 'full, not over')
  add(JOBS)
  assert.deepEqual(dispatched('transcode'), [JOBS])
  install.flush()
  assert.deepEqual(dispatched('transcode'), [JOBS, 1])
  assert.deepEqual(
    staged().map(({ data }) => data.byteLength),
    [JOBS * 256, 256],
    'one write of page bytes a batch',
  )
  install.dispose()
})

test('the staging bytes close a batch, and refuse a page wider than they are', async () => {
  const { install, add, dispatched, staged } = await installer()
  const quarter = diskPage(STAGING_BYTES / 4)
  quarter[4] = 7
  for (let slot = 0; slot < 4; slot++) add(slot, quarter)
  assert.deepEqual(dispatched('transcode'), [], 'full, not over')
  add(4, quarter)
  assert.deepEqual(dispatched('transcode'), [4])
  assert.equal(staged()[0].data.byteLength, STAGING_BYTES)
  assert.equal(writtenBytes(staged()[0])[(3 * STAGING_BYTES) / 4 + 4], 7, 'each after the last')
  assert.throws(() => add(5, diskPage(STAGING_BYTES + 4)), /INSTALL_PAGE_TOO_LARGE/)
  install.flush()
  assert.deepEqual(dispatched('transcode'), [4, 1], 'the refusal lost nothing')
  install.dispose()
})

test('one batch runs its pages by level, each after the streaming pages it names', async () => {
  const { gpu, install, add, dispatched } = await installer()
  add(2, diskPage(256, 1), [1])
  add(1, diskPage(256, 1), [0])
  add(0)
  add(3, diskPage(256, 1), [1])
  install.flush()
  assert.deepEqual(dispatched('transcode'), [4], 'one pass over the four')
  assert.deepEqual(dispatched('link'), [1, 2], 'the first the page of slot 1, then those naming it')
  assert.equal(gpu.computePasses.length, 1)
  const [table] = gpu.writes.filter(({ buffer }) => buffer.label === 'Trillion3D page install jobs')
  const words = table.data as Uint32Array
  assert.deepEqual([...words.subarray(0, 4)], [0, 1, 2, 4], 'where each level starts')
  install.dispose()
})

test('a page leaving sends the batch that writes its place or names its streaming page, no other', async () => {
  const { install, add, dispatched } = await installer()
  add(0)
  add(1, diskPage(256, 1), [2])
  install.flushAt(3 * SLOT, 3 * SLOT)
  assert.deepEqual(dispatched('transcode'), [], 'nothing staged takes or reads it: it stays open')
  install.flushAt(0, 0)
  assert.deepEqual(dispatched('transcode'), [2], "a staged page's own place")
  add(1, diskPage(256, 1), [2])
  // A page of streaming page 2, past its start: the page staged names its clusters.
  install.flushAt(2 * SLOT + 64, 2 * SLOT)
  assert.deepEqual(dispatched('transcode'), [2, 1], 'the clusters it names, still there')
  install.dispose()
})

test('a disposed installer drops its pages and takes no more', async () => {
  const { install, add, dispatched, staged } = await installer()
  add(0)
  install.dispose()
  install.flush()
  add(1)
  await nextTask()
  assert.deepEqual(dispatched('transcode'), [])
  assert.deepEqual(staged(), [])
})
