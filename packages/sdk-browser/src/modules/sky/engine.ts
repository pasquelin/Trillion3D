/**
 * The sky's door to the renderer: what a frame reads of the sky while its code may be absent — its
 * row of the pass slots (`SKY_SLOT`), the fetch of its code as a preparation starts (`skyAhead`),
 * the word the world gives a session of the module's parts, kept for the code (`giveSky`,
 * `skyGiven`), and the code once its family arrived (`skyCode`), which the air's encode, the sky
 * pass's backdrop, the view's clouds, the captures between two frames, the views drawn aside, a
 * quiet view's terms and a view's release call where they called it before it moved, nothing while
 * it is absent — and the types of what the lighting and the frame hold for it: the view's clouds,
 * the clouds' shadow maps' run, the sky light's capture and the engine that draws its captured
 * scene. Its code — the sky light's capture, the clouds, their shadow maps, the backdrop and the
 * sky meshes' capture — is the `sky` family's (`./skyCode.ts`). What the lighting reads of the sky
 * whatever the module says — the sky light's read side and stand-in, the clouds' read side for the
 * blends — stays beside it in this folder, read by the renderer in place; the atmosphere, the light
 * shafts and the sky pass's surfaces are no part of the module.
 */
import type { ResolvedSky } from '../../../../sdk-core/src/modules/sky/descriptor.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { families } from '../../session/host/families.ts'
import type { SceneCaptureHost } from './skyLight/captureScene.ts'
import { skyRuns } from './world/gate.ts'

export type { CloudShadowRun } from './clouds/shadowRun.ts'
export type { CloudViewGpu } from './clouds/viewTargets.ts'
export type { SkyLightCapture, SkyLightInputs } from './skyLight/capture.ts'
export type { SceneCaptureHost } from './skyLight/captureScene.ts'

/** The sky's code once its family arrived, none before: read by what the family holds, never by an
 *  ask — a read starts no fetch. Allocation-free. */
export const skyCode = () => families.sky.held()

/** The word a session was last given of its sky (`Engine.applySky`), with the engine that draws the
 *  scene aside for its captured sky light, rewritten in place. */
interface GivenSky {
  sky: ResolvedSky | undefined
  scene: SceneCaptureHost
}

const given = new WeakMap<WebgpuPagesRuntime, GivenSky>()

/**
 * The world's sky for the session `rt` (`Engine.applySky`): the module's resolved parts, none when
 * the module is off, and the engine `scene` that draws the scene aside for a captured sky light —
 * kept, and taken by the sky's code at once where it arrived (`applySkyToRuntime`), as before it
 * moved. While it is absent nothing of the sky is drawn — no source is set, the image of a world
 * whose sky module is off —, and the code takes the word it finds kept at each frame's entry once
 * it arrived (`PassSlotCode.ask`): after the first image, its parts shown together once every one
 * is ready (`skyShown`), their programs asked off the frame meanwhile.
 */
export function giveSky(rt: WebgpuPagesRuntime, sky: ResolvedSky | undefined, scene: SceneCaptureHost) {
  const kept = given.get(rt)
  if (kept) {
    kept.sky = sky
    kept.scene = scene
  } else given.set(rt, { sky, scene })
  skyCode()?.applySkyToRuntime(rt, sky, scene)
}

/** The word the session `rt` was last given of its sky (`giveSky`), none before any. */
export const skyGiven = (rt: WebgpuPagesRuntime) => given.get(rt)

/** The sky's code fetched as the preparation of the session `rt` starts, where its module runs
 *  (`skyRuns`): on its way before the first step, so the first image, which the preparation's end
 *  makes wait for it as for any row it wants (`askPassSlots`), waits no longer than its programs.
 *  Nothing awaited. */
export function skyAhead(rt: Pick<WebgpuPagesRuntime, 'context'>) {
  if (skyRuns(rt.context)) families.sky.get()
}

/** The sky's row of the pass slots: at no point of the frame — its code is called by the air's
 *  encode, the sky pass, the view's clouds, the captures between two frames and the views drawn
 *  aside where the renderer called it (`skyCode`) —, wanted where the module runs (`skyRuns`), a
 *  SUPERSET of what the code draws: a word with no part its code draws, or a raw view, draws none of
 *  it. Its code's ask takes the word the session was given (`skyGiven`) at each frame's entry, so a
 *  code that arrived after it draws it from then on; the module's stop gives back all the session
 *  holds of the sky (`PassSlotCode.release`). No lit resource, switch nor metric: while the code is
 *  absent no source is set, and the lighting reads the sky light's stand-in. */
export const SKY_SLOT: PassSlot = {
  family: 'sky',
  points: [],
  wanted: (rt) => skyRuns(rt.context),
}
