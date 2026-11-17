import type { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { yieldToEventLoop } from '../../../frame/scheduling.ts'
import {
  CLUSTER_HEADER_WORDS,
  DISK_HEADER_WORDS,
  GEOMETRY_PAGE_MAGIC,
  REF_PLACE_BITS,
} from '../../../../../sdk-core/src/page/format.ts'
import { INSTALL_LABEL } from './installPasses.ts'

type Gpu = ReturnType<typeof fakeDevice>

/** The next task: every microtask of this one has run, and the tasks already due, the one that
 *  closes a batch among them. */
export async function nextTask() {
  await yieldToEventLoop()
  await new Promise((done) => setTimeout(done))
}

/** The pages each dispatch of `entry` took (`transcode`, `link`). */
export const dispatched = ({ dispatches }: Gpu, entry = 'transcode') =>
  dispatches.filter(({ entryPoint }) => entryPoint === entry).map(({ direct }) => direct)

/** What the queue took for the staging buffer. */
export const stagedWrites = ({ writes }: Gpu) =>
  writes.filter(({ buffer }) => buffer.label === `${INSTALL_LABEL} staging`)

/** The words the queue took for the dependencies table: each batch's lists, one batch after the
 *  other — where each streaming page a page staged depends on starts in the pool, in words. */
export function dependencyWords({ writes }: Gpu) {
  const lists = writes.filter(({ buffer }) => buffer.label === `${INSTALL_LABEL} dependencies`)
  return lists.flatMap(({ data }) => [...data])
}

/**
 * A page on disk of `bytes` bytes that opens on the magic, and, with `rank`, names vertices of the
 * streaming page at that rank of its list (`namedRanks`): no install double reads it.
 */
export function diskPage(bytes = 256, rank?: number) {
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
