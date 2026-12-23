/**
 * The planar reflections' door to the renderer: what a frame reads of them while their code may be
 * absent — their row of the pass slots (`PLANAR_REFLECTIONS_SLOT`), what a mirror shows (`mirrorSight`) and the four calls the renderer
 * makes where it made them before they moved: the mirrored views drawn before the main view
 * (`renderPlanarReflections`), their images laid over the main view's reflection
 * (`encodePlanarReflections`), the mirror a reference is refused for (`planarMirrorInView`) and the
 * session's close of them (`disposePlanarReflections`), each its code's once the family arrived,
 * nothing before — the image a scene holding no planar reflection draws. Their code — the mirrored
 * views, their geometry, the blocks, the images held, the programs and their text, and what the
 * module's stop gives back — is the `planarReflections` family's (`./planarReflectionsCode.ts`),
 * fetched by the first image of a session whose scene holds a planar reflection. The scene's store
 * of them is the core's (`sdk-core/src/scene/planarReflection/`). Tests read the rest through the
 * kit (`./kit.fixture.ts`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { MirrorSight } from './mirrorSight.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { families } from '../../session/host/families.ts'
import { planarReflectionsRun } from './world/gate.ts'

export type { MirrorSight }

/** The planar reflections' code once its family arrived, none before: read by what the family
 *  holds, never by an ask — a read starts no fetch. Allocation-free. */
const planarCode = () => families.planarReflections.held()

/** Whether the session of `rt` may draw planar reflections: the planar reflections module runs
 *  (`planarReflectionsRun`, the world's word read live — on where no world opened the session) and
 *  its scene holds one (`scenePlanarReflection`). Read from the module's word and the scene's store
 *  alone, allocation-free: a SUPERSET of what the code draws — a mirrored view is drawn only while
 *  the viewer faces its plane and its box meets the view's frustum, none while the module is off. */
const planarReflectionsWanted = (rt: WebgpuPagesRuntime) =>
  planarReflectionsRun(rt.context) && (rt.context.scenePlanarReflection?.count ?? 0) > 0

/** The planar reflections' row of the pass slots: at no point of the frame — their mirrored views
 *  are drawn before the main view and their images laid over its reflection through the calls below
 *  —, wanted where the module runs and the scene holds one (`planarReflectionsWanted`). No lit
 *  resource, switch, history nor metric: while the code is absent no mirrored view is drawn and none
 *  is laid, the image a scene holding none draws. */
export const PLANAR_REFLECTIONS_SLOT: PassSlot = {
  family: 'planarReflections',
  points: [],
  wanted: planarReflectionsWanted,
}

/** The mirrored views drawn before the main view of this image (`camera` what it is drawn from), by
 *  the code; none while it is absent. */
export const renderPlanarReflections = (rt: WebgpuPagesRuntime, camera: ViewCamera) =>
  void planarCode()?.renderPlanarReflections(rt, camera)

/** The planar reflections' images laid over the main view's reflection, once it is made (`ran`), by
 *  the code; none while it is absent. */
export const encodePlanarReflections = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  ran: 'scene' | 'screen' | undefined,
) => void planarCode()?.encodePlanarReflections(rt, device, encoder, cam, ran)

/** The id of a planar reflection whose mirrored view the main view's last image drew, by the code;
 *  none while it is absent, which draws none. */
export const planarMirrorInView = (rt: WebgpuPagesRuntime): string | undefined =>
  planarCode()?.planarMirrorInView(rt)

/** What the scene's mirror number `at` shows of it from the main view `main` (`./mirrorSight.ts`):
 *  null for one that view does not see, undefined past the last one — at the first of a scene
 *  without a mirror, its one test —, with the module off or while the code is absent, which draws
 *  none. */
export const mirrorSight = (rt: WebgpuPagesRuntime, at: number, main: EngineCamera) =>
  planarReflectionsWanted(rt) ? planarCode()?.mirrorSight(rt, at, main) : undefined

/** The session's planar reflections given up with it, by the code; nothing while it is absent,
 *  which made none. */
export const disposePlanarReflections = (rt: WebgpuPagesRuntime) =>
  void planarCode()?.disposePlanarReflections(rt)
