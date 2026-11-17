import { deviceAnswer } from '../loop/deviceAnswer.ts'
import { sortedTranslucencyCode } from '../../modules/sortedTranslucency/engine.ts'
import { blendWorldLanding } from '../../blend/growth.ts'
import { swapsLanded, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** What a barrier waits for, the image drawn again after each — a flush's pose (`flush.ts`), a
 *  capture's image read (`../io/captureAside.ts` `drawLanded`), of the view drawn: what the device
 *  answers for the frame (`deviceAnswer`) — the lit program is one: a drained pose is a lit pose —,
 *  then what the sorted translucency swapped in after the first image, no frame held on it
 *  (`oitLanding`), and the blend programs built again for a switch written since
 *  (`blendWorldLanding`): the image the barrier ends on holds the layers sorted; then the programs
 *  swapped in after the first image through the ledger (`followLanding`, `trackSwapped`,
 *  `swapsSettled`) — a new light's programs, the translucent layers' and the per-light path's, and
 *  those a pass follows itself (`askedPipelines`: the clouds', the planar reflections' and captures',
 *  the sky light's capture) —, which no interactive frame waits for, and those that landed after the
 *  last image was entered, out of the ledger before the barrier read it (`swapsLanded`): an image of
 *  a barrier waits on the device, during which a compile it started lands. None once each landed
 *  and was drawn, or was refused: a refused grant settles, a failed compile is no longer awaited. */
export const barrierAnswer = (rt: WebgpuPagesRuntime) =>
  deviceAnswer(rt) ??
  sortedTranslucencyCode()?.oitLanding(rt) ??
  blendWorldLanding(rt) ??
  swapsSettled(rt.gpu.device) ??
  swapsLanded(rt.gpu.device)
