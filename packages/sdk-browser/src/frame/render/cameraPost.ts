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
/** One camera's view context: what it was made from — the session's context, the camera's
 *  settings and weight —, the camera's fields as the view reads them (`over`), blended at the
 *  settings' revision `epoch` of the session's (`settingsRevision`), and the context. */
type Made = {
  base: EngineContext
  settings: Readonly<Record<string, unknown>>
  weight: number
  over: Record<string, unknown>
  epoch: number
  context: EngineContext
}
/** The view context of each camera, by the session it draws in: made again when the camera's
 *  settings or weight moved. Keyed by the session's context first, a camera that outlives its
 *  session holds nothing of it. */
const made = new WeakMap<EngineContext, WeakMap<object, Made>>()

/**
 * The camera's settings over `base`, written into `held.over`: a number it blends (`LERP_PP`) `weight` of
 * the way from the world's to the camera's, the rest the camera's whole (`SET_PP`,
 * `cameraPostBlendsWhole`); the vignette and sharpening, which the world holds beside its settings,
 * handed on with the weight (`cameraDisplay`). Its fields are the camera's settings' own, the same
 * at each blend: nothing is allocated.
 */
function blend(held: Made) {
  const rules = cameraPostRules(),
    { base, settings, weight, over } = held,
    display = over.cameraDisplay as CameraDisplay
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
  held.epoch = settingsRevision(base)
}

/** `held.over`'s field `key`: blended again first where a write came since its last blend — the
 *  world's value it blends from may have moved. */
function overField(held: Made, key: string) {
  if (held.epoch !== settingsRevision(held.base)) blend(held)
  return held.over[key]
}

/** `base` read through `held.over`: its fields where `over` names them, `base`'s own otherwise,
 *  live; every write lands on `base` — what a frame or a load it started writes there is the
 *  session's. */
const overlaid = (base: EngineContext, held: Made) =>
  new Proxy(base, {
    get: (target, key) =>
      Object.hasOwn(held.over, key) ? overField(held, key as string) : Reflect.get(target, key),
    has: (target, key) => Object.hasOwn(held.over, key) || Reflect.has(target, key),
    ownKeys: (target) => [...new Set([...Reflect.ownKeys(target), ...Reflect.ownKeys(held.over)])],
    getOwnPropertyDescriptor: (target, key) =>
      Object.hasOwn(held.over, key)
        ? {
            value: overField(held, key as string),
            writable: true,
            enumerable: true,
            configurable: true,
          }
        : Reflect.getOwnPropertyDescriptor(target, key),
  })

/** The context of a camera of `settings` and `weight` over `base`, its fields blended. */
function makeContext(base: EngineContext, settings: Made['settings'], weight: number) {
  const over: Record<string, unknown> = { cameraDisplay: { weight } satisfies CameraDisplay }
  const held: Made = { base, settings, weight, over, epoch: NaN, context: base }
  blend(held)
  held.context = trackSettings(overlaid(base, held), base) // every write lands on `base`
  return held
}

/**
 * The context the view drawn from `camera` reads its settings in: the session's own, `base`, for a
 * camera with no post-process or a weight of 0 or less — the path as it was, nothing made —, else
 * the camera's settings over it (`blend`), made again once the camera's settings or its weight
 * moved, the same object meanwhile: what a reading of the view is held against. A write of the
 * world's settings leaves it: its readers' stamped readings read it again (`readingDiffers`), its
 * blend made again at the first read.
 * @internal
 */
export function cameraContext(base: EngineContext, camera: ViewCamera): EngineContext {
  const page = camera.drawnFrom as Partial<PostCamera> | undefined
  const settings = page?.postProcessSettings
  if (!settings) return base
  const weight = Math.min(1, page.postProcessBlendWeight ?? 1)
  if (!(weight > 0)) return base
  let cameras = made.get(base)
  if (!cameras) made.set(base, (cameras = new WeakMap()))
  const held = cameras.get(page)
  if (held?.settings === settings && held.weight === weight) return held.context
  const next = makeContext(base, settings, weight)
  cameras.set(page, next)
  return next.context
}

/** The drawn view's camera, its context set: the view's held image is broken when it reads another
 *  context than the one it was drawn in — its camera's post-process or weight moved —, never for
 *  the first; a write of the world's settings breaks nothing here. */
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
  return overWorld(rt, environmentVignette(rt.lights.store.environment), 'vignette')
}

/** The tonemapper's sharpening the drawn view takes, as `viewVignette` reads the vignette. */
export function viewSharpness(rt: Pick<WebgpuPagesRuntime, 'context' | 'lights'>) {
  return overWorld(rt, environmentSharpness(rt.lights.store.environment), 'sharpness')
}

/** The world's setting `world`, the drawn view's camera's `key` blended over it by the camera's
 *  weight where its post-process sets one (`cameraDisplay`). */
function overWorld(
  rt: Pick<WebgpuPagesRuntime, 'context'>,
  world: number,
  key: 'vignette' | 'sharpness',
) {
  const display = rt.context.cameraDisplay,
    own = display?.[key]
  return own === undefined ? world : lerp(world, own, display!.weight)
}
