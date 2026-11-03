import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { DEVICE_ANSWERS } from '../../diagnostic/why/names.ts'
import { nameAt } from '../../diagnostic/why/naming.ts'

/** The answer `rt`'s last frame was held on (`deviceAnswering`, `DEVICE_ANSWERS`), `null` when the
 *  last frame asked had its answers. */
export const heldOnAnswer = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  nameAt(DEVICE_ANSWERS, rt.run.heldOn)
