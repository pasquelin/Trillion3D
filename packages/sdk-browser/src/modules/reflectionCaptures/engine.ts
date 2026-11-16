/**
 * The reflection captures' door to the renderer: what a frame reads of their passes while their
 * code may be absent — their row of the pass slots (`REFLECTION_CAPTURES_SLOT`), their look at an
 * image submitted and their start of the one due as the renderer's sky light step calls them
 * (`reflectionCapturesLooked`, `reflectionCaptureStarted`, lent by their code as it loads), the
 * page's ask to capture again (`recaptureReflections`) — and the type of what a runtime holds of
 * them. Their code — the captures made and kept, their schedule, records, targets and programs, the
 * diffuse light of a cube, how a run ends, and what they give back — is the `reflectionCaptures`
 * family's (`./reflectionCapturesCode.ts`), fetched by the first image of a session whose scene
 * holds a capture while the settings make them. The read side the lighting binds whatever the
 * captures do is no part of it (`lighting/reflectionCapture/`). Tests read the rest through the kit
 * (`./kit.fixture.ts`).
 */
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { REFLECTION_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/reflectionCaptureOptions.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { breakHeldFrame } from '../../frame/backend/state/view.ts'
import { reflectionCapturesRun } from './world/gate.ts'

export type { ReflectionCaptures } from './capture.ts'
export { reflectionCapturesLooked, reflectionCaptureStarted } from './capturesLent.ts'

/** Whether the session of `rt` may make reflection captures: the reflection captures module runs
 *  (`reflectionCapturesRun`, the world's word read live — on where no world opened the session), its
 *  scene holds one (`sceneReflectionCapture`) and the settings make them (`reflectionCaptures`).
 *  Read from the module's word, the scene's store and the settings alone, allocation-free: a
 *  SUPERSET of what the code makes — a capture is made only once the main view's image is submitted
 *  on a device, none while the module is off. */
const reflectionCapturesWanted = (rt: WebgpuPagesRuntime) =>
  reflectionCapturesRun(rt.context) &&
  (rt.context.sceneReflectionCapture?.count ?? 0) > 0 &&
  readSetting(REFLECTION_CAPTURE_RULES, rt.context, 'reflectionCaptures')

/** The reflection captures' row of the pass slots: wanted where the module runs and the session may
 *  make them (`reflectionCapturesWanted`). It stands at no point: the captures are looked at and
 *  drawn aside between two images, through the calls their code lends the sky light step. No lit resource,
 *  switch, history nor metric: while the code is absent no capture is made, and the lighting reads
 *  none (`ContractKey.captureless`), the image `reflectionCaptures: false` draws. */
export const REFLECTION_CAPTURES_SLOT: PassSlot = {
  family: 'reflectionCaptures',
  points: [],
  wanted: reflectionCapturesWanted,
}

/** The page asked the reflection captures again (`recaptureReflectionCaptures`): the main view
 *  alone draws once, its hold broken, whose image's look reads the ask and starts them; their
 *  landing draws the views with the new cubes (`captured`). No scene or resource revision moves,
 *  no history is dropped. While the module is off (`reflectionCapturesRun`) nothing is drawn for it:
 *  the ask stays held in the scene's store, and the captures its start makes are all due. */
export function recaptureReflections(rt: WebgpuPagesRuntime) {
  if (reflectionCapturesRun(rt.context))
    breakHeldFrame(rt, rt.views.main, CAUSE.reflectionRecapture)
}
