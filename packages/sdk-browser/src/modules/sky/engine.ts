/**
 * The sky's door to the renderer: what a frame reads of the sky while its code may be absent — its
 * row of the pass slots (`SKY_SLOT`), the fetch of its code as a preparation starts (`skyAhead`),
 * the word the world gives a session of the module's parts, kept for the code (`giveSky`,
 * `./given.ts`), and the code once its family arrived (`skyCode`), which the air's encode, the sky
 * pass's backdrop, the view's clouds, the captures between two frames, the views drawn aside, a
 * quiet view's terms and the session's close call where they called it before it moved, nothing while
 * it is absent — and the types of what the lighting and the frame hold for it: the view's clouds,
 * the clouds' shadow maps' run, the sky light's capture and the engine that draws its captured
 * scene. Its code — the sky light's capture, the clouds, their shadow maps, the backdrop and the
 * sky meshes' capture — is the `sky` family's (`./skyCode.ts`). What the lighting reads of the sky
 * whatever the module says — the sky light's read side and stand-in, the clouds' read side for the
 * blends — stays beside it in this folder, read by the renderer in place; the atmosphere, the light
 * shafts and the sky pass's surfaces are no part of the module.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { families } from '../../session/host/families.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { skyRuns } from './world/gate.ts'

export type { CloudShadowRun } from './clouds/shadowRun.ts'
export type { CloudViewGpu } from './clouds/viewTargets.ts'
export { giveSky, skyCode } from './given.ts'
export type { SkyLightCapture, SkyLightInputs } from './skyLight/capture.ts'
export type { SceneCaptureHost } from './skyLight/captureScene.ts'
export type { CubeBarrier } from './skyLight/schedule.ts'

/** Whether an image of the session `rt` would draw with the sky's code: its view draws the lit
 *  image (`drawsLit`: a raw view draws none of the sky) and the module runs (`skyRuns`). A view that
 *  comes to draw the lit image after a raw one fetches the code then, and the sky lands as any sky
 *  turned on after the first image does (`skyShown`). Allocation-free. */
const skyWanted = (rt: Pick<WebgpuPagesRuntime, 'context' | 'run'>) =>
  drawsLit(rt.run.diagnostic) && skyRuns(rt.context)

/** The sky's code fetched as the preparation of the session `rt` starts, where its image would draw
 *  with it (`skyWanted`): on its way before the first step, so the first image, which the
 *  preparation's end makes wait for it as for any row it wants (`askPassSlots`), waits no longer
 *  than its programs. Nothing awaited. */
export function skyAhead(rt: Pick<WebgpuPagesRuntime, 'context' | 'run'>) {
  if (skyWanted(rt)) families.sky.get()
}

/** The sky's row of the pass slots: at no point of the frame — its code is called by the air's
 *  encode, the sky pass, the view's clouds, the captures between two frames and the views drawn
 *  aside where the renderer called it (`skyCode`) —, wanted where the image would draw with it
 *  (`skyWanted`): a view that draws the lit image, the module running — in a world, only while its
 *  sky has a part the code draws (`skyDrawsCode`) —; a raw view wants none. Its code's ask takes
 *  the word the session was given (`skyGiven`) at each frame's entry, so a code that arrived after
 *  it draws it from then on; the module's stop gives back all the session holds of the sky
 *  (`PassSlotCode.release`). No lit resource, switch nor metric: while the code is absent no source
 *  is set, and the lighting reads the sky light's stand-in. */
export const SKY_SLOT: PassSlot = {
  family: 'sky',
  points: [],
  wanted: skyWanted,
}
