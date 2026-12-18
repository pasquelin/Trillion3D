import { tradeView } from '../view/viewTrade.ts'
import { disposeBackdrop } from '../../blend/transparent/transmission.ts'
import { disposeTranslucency } from '../../blend/translucency.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import type { DeviceGrant } from '../../gpu/core/errorScope.ts'
import type { HizPyramid } from '../../visibility/hiz/gpu/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { WebgpuGpuState } from '../backend/state/gpu.ts'
import type { WebgpuVisState } from '../backend/state/vis.ts'
import type { FrameSize } from '../backend/state/renderScale.ts'
import { TARGET_GPU_KEYS, VIEW_VIS_KEYS } from '../backend/state/view.ts'
import { disposeLayerMotion } from '../../blend/layerMotionHeld.ts'

/** The members of the frame targets (`makeTargets`), in the runtime's groups: what a set made
 *  beside those in place trades with them whole (`targetsAside.ts`), as a view switch trades a
 *  view's (`VIEW_GPU_KEYS`). */
const SET_GPU_KEYS = [
  ...TARGET_GPU_KEYS,
  'responsive',
  'displayFilter',
] as const satisfies readonly (keyof WebgpuGpuState)[]

/** One set of frame targets held outside the runtime's groups. */
export interface TargetSet {
  gpu: Pick<WebgpuGpuState, (typeof SET_GPU_KEYS)[number]>
  vis: Pick<WebgpuVisState, (typeof VIEW_VIS_KEYS)[number]>
}

/** A set holding no target: traded in, it empties the groups. */
export const emptySet = () => ({ gpu: {}, vis: {} }) as TargetSet

/** Puts `next`'s targets in the runtime's groups, and those they held into `into`: references
 *  traded, nothing made, nothing asked of the device. */
export function tradeSet(
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'vis'>,
  into: TargetSet,
  next: TargetSet,
) {
  tradeView(rt.gpu, into.gpu, next.gpu, SET_GPU_KEYS)
  tradeView(rt.vis, into.vis, next.vis, VIEW_VIS_KEYS)
}

/** Destroys the targets `gpu` and `vis` hold — the runtime's groups, whose GPU group holds the
 *  view's key (`viewKey`), or a set's —, their members emptied. */
export function releaseSet(
  gpu: TargetSet['gpu'] & Pick<WebgpuGpuState, 'viewKey'>,
  vis: TargetSet['vis'],
) {
  const textures = [gpu.colorTexture, gpu.depthTexture, gpu.hdrTexture, gpu.feedbackTexture]
  if (gpu.displayTexture !== gpu.colorTexture) textures.push(gpu.displayTexture)
  for (const texture of [...textures, vis.visTexture]) texture?.destroy()
  gpu.colorTexture = gpu.depthTexture = gpu.hdrTexture = gpu.feedbackTexture = undefined
  gpu.colorView = gpu.depthView = gpu.hdrView = gpu.feedbackView = undefined
  gpu.displayTexture = gpu.displayView = gpu.displayLightView = undefined
  gpu.canvasOnly = gpu.composedDisplay = undefined
  gpu.composingDisplay = gpu.composingCanvas = undefined
  gpu.targetBytes = 0
  // The view's clouds and ray-traced sky light, sized to the targets: the sky's code's share of the
  // view (`PassSlotCode.releaseView`), none while it is absent.
  skyCode()?.passSlot.releaseView?.(gpu)
  vis.visTexture = undefined
  vis.visView = undefined
  disposeBackdrop(gpu as WebgpuGpuState)
  disposeTranslucency(gpu)
  gpu.reflection?.dispose()
  gpu.reflection = undefined
  gpu.surfaces?.dispose()
  gpu.surfaces = undefined
  gpu.responsive?.dispose()
  gpu.responsive = undefined
  disposeLayerMotion(gpu)
  gpu.displayFilter?.dispose()
  gpu.displayFilter = undefined
  vis.gpuRaster?.dispose()
  vis.gpuRaster = undefined
}

/** The sizes and bytes a grant asks of the device. */
export type AskedTargets = FrameSize & { requestedBytes: number }

/** Targets asked the held way (`targetGrant.ts`): those in place released, the frames held until
 *  the device answers; refused, `retryAt` is the time (`refusalNow`) this size may be asked again at. */
export type HeldTargets = AskedTargets & { mode: 'held'; retryAt?: number }

/** Targets asked beside those in place (`targetsAside.ts`): the set and the Hi-Z pyramid made —
 *  none where the render size stays —, whether the device granted them, and whether a release
 *  dropped them meanwhile. Refused while those in place stay (`targetGrant.ts`, `refusedAside`),
 *  `retryAt` is the time (`refusalNow`) this size may be asked again at. */
export type AsideTargets = AskedTargets & {
  mode: 'aside'
  set?: TargetSet
  hiz?: HizPyramid
  granted: boolean
  dropped: boolean
  retryAt?: number
  /** What a refusal of the set does once the device granted it — its sorted translucency's buffers
   *  refused (`swapAsideTargets`) —, as the device's refusal of it does (`makeTargetsAside`). */
  refused?: (aside: AsideTargets, error?: unknown) => void
}

/** Targets made in the frame that asked them (`targetDevice.ts`, `makeTargetsNow`), drawn into at
 *  once while the device's verdict on them comes, frames later: refused, they are released then. */
export type MadeTargets = AskedTargets & { mode: 'made' }

/** The one grant of frame targets a view has in flight, or refused, on its `gpu.targetGrant`:
 *  asked the held way, aside, or made at once, `settled` once the device answered. */
export type TargetGrant = (HeldTargets | AsideTargets | MadeTargets) & DeviceGrant

/** Frees what `aside` made: refused, dropped, or never to be swapped in. */
export function destroyAside(aside: AsideTargets) {
  if (aside.set) releaseSet(aside.set.gpu, aside.set.vis)
  aside.hiz?.destroy()
  aside.set = aside.hiz = undefined
  aside.granted = false
}

/** The drawn view's targets made aside go: freed now, or as they land. */
export function dropAside(rt: WebgpuPagesRuntime) {
  const aside = rt.gpu.targetGrant
  if (aside?.mode !== 'aside') return
  rt.gpu.targetGrant = undefined
  aside.dropped = true
  destroyAside(aside)
}

/** The drawn view's targets made aside, while it has some: its grant, asked aside. */
export const asideTargets = (rt: WebgpuPagesRuntime) => {
  const grant = rt.gpu.targetGrant
  return grant?.mode === 'aside' ? grant : undefined
}
