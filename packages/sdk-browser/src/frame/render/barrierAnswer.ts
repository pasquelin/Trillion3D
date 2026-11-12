import { deviceAnswer } from '../loop/deviceAnswer.ts'
import { oitLanding } from '../../blend/oit/oitPass.ts'
import { blendWorldLanding } from '../../blend/growth.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** What a barrier waits for, the image drawn again after each — a flush's pose (`flush.ts`), a
 *  capture's image read (`../io/captureAside.ts` `drawLanded`), of the view drawn: what the device
 *  answers for the frame (`deviceAnswer`) — the lit program is one: a drained pose is a lit pose —,
 *  then what the sorted translucency swapped in after the first image, no frame held on it
 *  (`oitLanding`), and the blend programs built again for a switch written since
 *  (`blendWorldLanding`): the image the barrier ends on holds the layers sorted. None once each
 *  landed or was refused: a refused grant settles, a failed compile is no longer awaited. */
export const barrierAnswer = (rt: WebgpuPagesRuntime) =>
  deviceAnswer(rt) ?? oitLanding(rt) ?? blendWorldLanding(rt)
