import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import {
  cameraPostBlendsWhole,
  cameraPostRules,
} from '../../../../sdk-core/src/world/camera/postProcess.ts'
import {
  resolveSetting,
  settingsRevision,
  trackSettings,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  environmentSharpness,
  environmentVignette,
} from '../../../../sdk-core/src/scene/core/environment.ts'
import { lerp } from '../../../../math/src/scalar/reals.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { CameraDisplay, EngineContext } from '../../session/engine/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** What a camera's post-process is read from. */
type PostCamera = Pick<Camera, 'postProcessSettings' | 'postProcessBlendWeight'>
/** What one camera's view context was made from — the session's context and its settings'
 *  revision, the camera's settings and weight —, and the context. */
type Made = {
  base: EngineContext
  epoch: number
  settings: object
  weight: number
  context: EngineContext
}
/** The view context of each camera, made again when what it was made from moved. */
const made = new WeakMap<object, Made>()

/**
 * The camera's settings over `base`, as Unreal's `FSceneView::OverridePostProcessSettings` takes
 * them: a number it blends (`LERP_PP`) `weight` of the way from the world's to the camera's, the
 * rest the camera's whole (`SET_PP`, `cameraPostBlendsWhole`); the vignette and sharpening, which
 * the world holds beside its settings, handed on with the weight (`cameraDisplay`).
 */
function blended(base: EngineContext, settings: Record<string, unknown>, weight: number) {
  const rules = cameraPostRules(),
    over: Record<string, unknown> = {},
    display: CameraDisplay = { weight }
  for (const field in settings) {
    const rule = rules[field]!,
      value = settings[field]
    if (field === 'vignette' || field === 'sharpness') display[field] = value as number
    else if (cameraPostBlendsWhole(field, rule)) over[field] = value
    else {
      const world = resolveSetting(rule, (base as unknown as Record<string, never>)[field])
      over[field] = lerp(world as number, value as number, weight)
    }
  }
  over.cameraDisplay = display
  return over
}

/** `base` read through `over`: its fields where `over` names them, `base`'s own otherwise, live;
 *  every write lands on `base` — what a frame or a load it started writes there is the session's. */
const overlaid = (base: EngineContext, over: Record<string, unknown>) =>
  new Proxy(base, {
    get: (target, key) =>
      Object.hasOwn(over, key) ? over[key as string] : Reflect.get(target, key),
    has: (target, key) => Object.hasOwn(over, key) || Reflect.has(target, key),
    ownKeys: (target) => [...new Set([...Reflect.ownKeys(target), ...Reflect.ownKeys(over)])],
    getOwnPropertyDescriptor: (target, key) =>
      Object.hasOwn(over, key)
        ? { value: over[key as string], writable: true, enumerable: true, configurable: true }
        : Reflect.getOwnPropertyDescriptor(target, key),
  })

/**
 * The context the view drawn from `camera` reads its settings in: the session's own, `base`, for a
 * camera with no post-process or a weight of 0 or less — the path as it was, nothing made —, else
 * the camera's settings over it (`blended`), made again once the session's settings, the camera's
 * or its weight moved, the same object meanwhile: what a reading of the view is held against.
 * @internal
 */
export function cameraContext(base: EngineContext, camera: ViewCamera): EngineContext {
  const page = camera.drawnFrom as Partial<PostCamera> | undefined
  const settings = page?.postProcessSettings
  if (!settings) return base
  const weight = Math.min(1, page.postProcessBlendWeight ?? 1)
  if (!(weight > 0)) return base
  const epoch = settingsRevision(base),
    held = made.get(page)
  if (
    held?.base === base &&
    held.epoch === epoch &&
    held.settings === settings &&
    held.weight === weight
  )
    return held.context
  const context = trackSettings(overlaid(base, blended(base, settings, weight)))
  made.set(page, { base, epoch, settings, weight, context })
  return context
}

/** The drawn view's camera, its context set: the view's held image is broken when it reads another
 *  context than the one it was drawn in — its camera's post-process moved —, never for the first. */
export function enterCameraContext(rt: WebgpuPagesRuntime, camera: ViewCamera) {
  const context = cameraContext(rt.context, camera),
    view = rt.views.active
  if (view.postContext !== undefined && view.postContext !== context)
    rt.run.gate.breakView(CAUSE.cameraPost)
  view.postContext = context
  return context
}

/** The vignette the drawn view shows: the world's (`environmentVignette`), the camera's blended
 *  over it where its post-process sets one. */
export function viewVignette(rt: Pick<WebgpuPagesRuntime, 'context' | 'lights'>) {
  const world = environmentVignette(rt.lights.store.environment),
    display = rt.context.cameraDisplay
  return display?.vignette === undefined ? world : lerp(world, display.vignette, display.weight)
}

/** The tonemapper's sharpening the drawn view takes, as `viewVignette` reads the vignette. */
export function viewSharpness(rt: Pick<WebgpuPagesRuntime, 'context' | 'lights'>) {
  const world = environmentSharpness(rt.lights.store.environment),
    display = rt.context.cameraDisplay
  return display?.sharpness === undefined ? world : lerp(world, display.sharpness, display.weight)
}
