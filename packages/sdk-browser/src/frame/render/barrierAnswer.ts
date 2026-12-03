import { deviceAnswer } from '../loop/deviceAnswer.ts'
import { sortedTranslucencyCode } from '../../modules/sortedTranslucency/engine.ts'
import { blendWorldLanding } from '../../blend/growth.ts'
import { NEXT_IMAGE, swapsLanded, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { SKY_SLOT } from '../../modules/sky/engine.ts'
import { skyCubeAwaited } from './skyLightState.ts'
import { cubesOwed } from './cubeStepsOwed.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { CubeBarrier } from '../../modules/sky/engine.ts'

/** The next image, while it steps a cube the sky light's capture owes the barrier `barrier`
 *  (`skyCubeAwaited`:
 *  a program it was started without landed — the clouds' tracing, once their material is made —, or
 *  what it reads moved, the sky shown): one drawn with the sky's code (`SKY_SLOT.wanted`), from a
 *  camera, on a device not lost. The image a barrier ends on is lit by the cube its scene declares,
 *  the clouds in it; the cubes of one debt at most, never a debt its own images renew (the clouds'
 *  drift), and none while the capture cannot step or waits on a compile, which `swapsSettled`
 *  waits for before. The capture is asked last, with the target the barrier holds (`CubeBarrier`,
 *  made as it begins): its first answer notes what it waits for there (`cubesAwaited`), which no
 *  other barrier reads or raises; one ended by the sky's code, the camera, a lost device, a view
 *  without the sky or a throw leaves nothing another reads.
 *  @internal Read by barrierAnswer.test.ts. */
export const skyCubeOwed = (rt: WebgpuPagesRuntime, barrier: CubeBarrier) =>
  SKY_SLOT.wanted(rt) && !!rt.run.lastCamera && !rt.run.lost && skyCubeAwaited(rt, barrier)
    ? NEXT_IMAGE
    : undefined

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
 *  a barrier waits on the device, during which a compile it started lands; then, for a flush — the
 *  target `barrier` it holds (`CubeBarrier`) —, the images that step a cube the sky
 *  light's capture owes it (`skyCubeOwed`), which a capture's read never asks — its view never makes
 *  the sky light's capture (`makesCapture`) —, and says so (`'capture'`): no caller leaves the sky's
 *  wait out unsaid; then the images that step the
 *  cube work still owed — a cube's faces put up, the sky light's cube written, the ambient chain
 *  filtered —, while each steps it (`cubesOwed`). None once each landed and was drawn, or was
 *  refused: a refused grant settles, a failed compile is no longer awaited, a capture that cannot
 *  step owes nothing, one whose debt its images renew owes the cubes of one debt, cube work an image
 *  did not move on owes no more. */
export const barrierAnswer = (rt: WebgpuPagesRuntime, barrier: CubeBarrier | 'capture') =>
  deviceAnswer(rt) ??
  sortedTranslucencyCode()?.oitLanding(rt) ??
  blendWorldLanding(rt) ??
  swapsSettled(rt.gpu.device) ??
  swapsLanded(rt.gpu.device) ??
  (barrier === 'capture' ? undefined : skyCubeOwed(rt, barrier)) ??
  cubesOwed(rt)
