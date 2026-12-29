/**
 * The cube captures' door to the renderer: what a frame reads of their passes while their
 * code may be absent — their row of the pass slots (`CUBE_CAPTURES_SLOT`), their look at an
 * image submitted and their start of the one due as the renderer's sky light step calls them
 * (`cubeCapturesLooked`, `cubeCaptureStarted`, lent by their code as it loads), the
 * page's ask to capture again (`recaptureReflections`) — and the type of what a runtime holds of
 * them. Their code — the captures made and kept, their schedule, records, targets and programs, the
 * diffuse light of a cube, how a run ends, and what they give back — is the `cubeCaptures`
 * family's (`./cubeCapturesCode.ts`), fetched by the first image of a session whose scene
 * holds a capture while the settings make them. The read side the lighting binds whatever the
 * captures do is no part of it (`lighting/cubeCapture/`). Tests read the rest through the kit
 * (`./kit.fixture.ts`).
 */
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { CUBE_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { breakHeldFrame } from '../../frame/backend/state/view.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { families } from '../../session/host/families.ts'
import { capturesLookedByCode } from './capturesLent.ts'
import { cubeCapturesRun } from './world/gate.ts'

export type { CubeCaptures } from './capture.ts'
export { cubeCaptureStarted } from './capturesLent.ts'

/** Whether the session of `context` may make cube captures: the cube captures module runs
 *  (`cubeCapturesRun`, the world's word read live — on where no world opened the session), its
 *  scene holds one (`sceneCubeCapture`) and the settings make them (`cubeCaptures`).
 *  Read from the module's word, the scene's store and the settings alone, allocation-free: a
 *  SUPERSET of what the code makes — a capture is made only once the main view's image is submitted
 *  on a device, none while the module is off. */
export const cubeCapturesWanted = (context: EngineContext) =>
  cubeCapturesRun(context) &&
  (context.sceneCubeCapture?.count ?? 0) > 0 &&
  readSetting(CUBE_CAPTURE_RULES, context, 'cubeCaptures')

/** The cube captures' row of the pass slots: wanted where the module runs and the session may
 *  make them (`cubeCapturesWanted`). It stands at no point: the captures are looked at and
 *  drawn aside between two images, through the calls their code lends the sky light step. No lit resource,
 *  switch, history nor metric: while the code is absent no capture is made, and the lighting reads
 *  none (`ContractKey.captureless`), the image `cubeCaptures: false` draws. */
export const CUBE_CAPTURES_SLOT: PassSlot = {
  family: 'cubeCaptures',
  points: [],
  wanted: (rt) => cubeCapturesWanted(rt.context),
}

/** The main view's image of `rt` was submitted: the captures looked at by their code, whether one is
 *  due. While the code is absent none is, and whoever waits for the captures asked again waits no
 *  more where none will be made: none wanted any more, or the code's load refused. */
export function cubeCapturesLooked(rt: WebgpuPagesRuntime) {
  const due = capturesLookedByCode(rt)
  if (due === undefined && (!cubeCapturesWanted(rt.context) || families.cubeCaptures.refused()))
    rt.context.sceneCubeCapture?.recaptured()
  return due ?? false
}

/** The page asked the cube captures again (`recaptureCubeCaptures`): the main view
 *  alone draws once, its hold broken, whose image's look reads the ask and starts them; their
 *  landing draws the views with the new cubes (`captured`). No scene or resource revision moves,
 *  no history is dropped. While the module is off (`cubeCapturesRun`) nothing is drawn for it:
 *  the ask stays held in the scene's store, and the captures its start makes are all due. */
export function recaptureReflections(rt: WebgpuPagesRuntime) {
  if (cubeCapturesRun(rt.context)) breakHeldFrame(rt, rt.views.main, CAUSE.reflectionRecapture)
}
