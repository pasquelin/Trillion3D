import type { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { yieldToEventLoop } from '../../../frame/scheduling.ts'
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
