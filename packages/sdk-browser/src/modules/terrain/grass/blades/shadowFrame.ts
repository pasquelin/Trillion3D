import { contextReader } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { WIND_RULES } from '../../../../../../sdk-core/src/contracts/windOptions.ts'
import { FOLIAGE_RULES } from '../../../../../../sdk-core/src/contracts/foliageOptions.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import type { PagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { GrassBladesEntry } from '../bladesStore.ts'
import type { GroundClipmap } from './groundClipmap.ts'
import type { PushField } from './pushers.ts'
import type { BladeSeedValues } from './seed.ts'
import {
  BLADE_SHADOW_NO_LEVEL,
  bladeShadowLast,
  bladeShadowWindLevel,
  bladeSway,
  createBladeShadowFollow,
  followBladeShadows,
  forgetBladeShadows,
  type BladeShadowChanges,
  type BladeShadowFollow,
  type BladeShadowPlan,
} from './shadowLevels.ts'
import { encodeBladeShadows, releaseBladeShadowsView, sweepBladeShadows } from './shadowPass.ts'
import type { UndersideBound } from './underside.ts'

/**
 * THE BLADES' SHADOWS OF AN IMAGE, for the view drawn: told at the `writtenSurfaces` point, as the
 * blades are sown (`noteBladeShadows`, before the shadow maps read the image's changes), cast at
 * the `shadowPagesCleared` point (`encodeBladeShadowsAt`). Each variety sown at the image is
 * planned — the last level it casts into, the first the wind leaves still (`shadowLevels.ts`) —,
 * its changes told to the shadow maps (`followBladeShadows`): the static layer once where the
 * variety, its density, its terrain, the wind's mean or the two settings moved, the dynamic layer
 * about the eye while the wind sways it. A variety the image no longer sows has its pages drawn
 * again without it, once (`forgetBladeShadows`).
 */

const readFoliage = contextReader(FOLIAGE_RULES)
const readWind = contextReader(WIND_RULES)

/** The words of a variety's key (`BladeShadowFollow.key`): its fields' turn (one more each time
 *  they are replaced), the seeding's density, its terrain's writes, the wind's mean speed and
 *  way, its distance and the wind's bias. */
const KEY_WORDS = 7

/** What a variety's image of shadows is sown and planned from (`noteBladeShadows`'s `varieties`):
 *  its entry, the seeding's values the image wrote for it, the draw's uniform, the ground clipmap
 *  and the objects' undersides it was sown over. */
export interface BladeShadowSown {
  readonly entry: GrassBladesEntry
  readonly values: BladeSeedValues
  readonly draw: GPUBuffer
  readonly ground: GroundClipmap
  readonly underside?: UndersideBound
}

/** What a variety casts at an image (`BladeShadowVariety`), written in place. */
interface CastVariety {
  values: BladeSeedValues
  draw: GPUBuffer
  ground: GroundClipmap
  underside: UndersideBound | undefined
  readonly shadow: ShadowValues
}

/** A variety's state in a view: what it casts at this image, and what it told the maps. */
interface VarietyShadows {
  readonly cast: {
    readonly key: object
    readonly variety: CastVariety
  }
  readonly follow: BladeShadowFollow
  readonly image: { eye: Float64Array; low: number; high: number; reach: number; key: Float64Array }
  /** The fields it was planned with last, and their turn. */
  of: GrassBladesEntry['variety'] | undefined
  turn: number
  noted: boolean
}

type ShadowValues = {
  eye: Float64Array
  windLevel: number
  lastLevel: number
  reach: number
  cached: boolean
}

/** A view's shadows: its varieties' by their entries, those noted at this image in order, the
 *  wind's buffer and the push field the image read. */
interface ViewShadows {
  readonly varieties: Map<GrassBladesEntry, VarietyShadows>
  /** Those noted at this image, the first `count`; none named past them. */
  readonly cast: (VarietyShadows['cast'] | undefined)[]
  count: number
  /** The wind's buffer and the push field of the image noted, copied: its caller's record is
   *  emptied before the maps clear their pages. */
  readonly image: { wind: GPUBuffer | undefined; field: PushField | undefined }
  /** The engine's changes the varieties told, kept to tell a variety's end. */
  changes: BladeShadowChanges | undefined
  /** Images since the push field last moved the blades (`BLADE_SHADOW_PUSH_HOLD`). */
  sincePush: number
}

/** Images the shadows keep moving after the push field last moved the blades: a body that stops
 *  and walks on in the grass does not turn the levels it moves from one layer to the other, and
 *  draw their static layer again, at each step. */
export const BLADE_SHADOW_PUSH_HOLD = 600

const views = viewState<ViewShadows>((view) => {
  view.varieties.clear()
  view.cast.length = view.count = 0
  view.image.wind = view.image.field = view.changes = undefined
})

function varietyShadows(view: ViewShadows, sown: BladeShadowSown) {
  let held = view.varieties.get(sown.entry)
  if (!held) {
    const eye = new Float64Array(3)
    view.varieties.set(
      sown.entry,
      (held = {
        cast: {
          key: sown.entry,
          variety: {
            values: sown.values,
            draw: sown.draw,
            ground: sown.ground,
            underside: sown.underside,
            shadow: { eye, windLevel: -1, lastLevel: -1, reach: 0, cached: true },
          },
        },
        follow: createBladeShadowFollow(KEY_WORDS),
        image: { eye, low: 0, high: 0, reach: 0, key: new Float64Array(KEY_WORDS) },
        of: undefined,
        turn: 0,
        noted: false,
      }),
    )
  }
  return held
}

/** The wind's settings, read again at each image into this record. */
const wind = { speed: 0, gustStrength: 0, direction: 0 }
/** The plan told to `followBladeShadows`, rewritten in place at each variety. */
const plan: BladeShadowPlan = { last: BLADE_SHADOW_NO_LEVEL, windLevel: BLADE_SHADOW_NO_LEVEL }

/**
 * The varieties `varieties` (their first `count`) the view of `rt.gpu` sowed at this image, planned
 * and their changes told to the shadow maps (`rt.lights.changes`), before the maps read the
 * image's changes: `eye` the eye in the world, `still` whether the wind moves no blade (still air,
 * or the world's clock paused), `pushing` whether the push field moves them (held `BLADE_SHADOW_PUSH_HOLD` images after), `wind` its buffer and
 * `field` the push field the image read. The ground under the pages is the terrain's lowest and
 * highest (`ground`, in its local metres) carried into the world by its matrix. Allocates nothing
 * once each variety's state is made.
 */
export function noteBladeShadows(
  rt: WebgpuPagesRuntime,
  eye: ArrayLike<number>,
  varieties: readonly BladeShadowSown[],
  count: number,
  ground: (sown: BladeShadowSown) => readonly [number, number],
  still: boolean,
  pushing: boolean,
  image: { wind: GPUBuffer; field: PushField },
) {
  const gpu = rt.gpu
  let view = views.get(gpu)
  if (!view)
    views.set(
      gpu,
      (view = {
        varieties: new Map(),
        cast: [],
        count: 0,
        image: { wind: undefined, field: undefined },
        changes: undefined,
        sincePush: BLADE_SHADOW_PUSH_HOLD,
      }),
    )
  view.image.wind = image.wind
  view.image.field = image.field
  // A runtime of no lights (a test's) tells nothing.
  const changes = (view.changes = (rt.lights as Partial<typeof rt.lights> | undefined)?.changes)
  view.sincePush = pushing ? 0 : view.sincePush + 1
  const pushed = pushing || view.sincePush < BLADE_SHADOW_PUSH_HOLD
  const scale = readFoliage(rt, 'grassShadowDistanceScale'),
    bias = readFoliage(rt, 'grassWindShadowLevelBias')
  wind.speed = readWind(rt, 'windSpeed')
  wind.gustStrength = readWind(rt, 'windGustStrength')
  wind.direction = readWind(rt, 'windDirection')
  view.count = 0
  for (let v = 0; v < count; v++) {
    const sown = varieties[v]!
    const held = varietyShadows(view, sown)
    held.noted = true
    const { variety } = sown.entry
    const { blades } = variety
    const cast = held.cast.variety
    // The image's own values and buffers, the same objects from one image to the next.
    cast.values = sown.values
    cast.draw = sown.draw
    cast.ground = sown.ground
    cast.underside = sown.underside
    if (held.of !== variety) {
      held.of = variety
      held.turn++
    }
    const distance = blades.shadowDistance * scale
    const last = bladeShadowLast(variety.castShadow, distance)
    const sway = still ? 0 : bladeSway(wind, blades.height[1], blades.stiffness)
    const shadow = cast.shadow
    shadow.lastLevel = last
    shadow.windLevel = bladeShadowWindLevel(last, sway, pushed, distance, bias)
    shadow.reach = blades.height[1] + blades.width[1]
    shadow.eye[0] = eye[0]!
    shadow.eye[1] = eye[1]!
    shadow.eye[2] = eye[2]!
    const m = sown.entry.land.matrixWorld.elements
    const range = ground(sown),
      low = range[0]!,
      high = range[1]!
    const at = held.image,
      key = at.key
    at.low = m[5]! * low + m[13]! - shadow.reach
    at.high = m[5]! * high + m[13]! + shadow.reach
    at.reach = shadow.reach
    key[0] = held.turn
    key[1] = sown.values.densityScale
    key[2] = sown.entry.samples.revision
    key[3] = still ? 0 : wind.speed
    key[4] = wind.direction
    key[5] = distance
    key[6] = bias
    plan.last = last
    plan.windLevel = shadow.windLevel
    if (changes) followBladeShadows(held.follow, plan, at, changes)
    if (last >= 0) view.cast[view.count++] = held.cast
  }
  emptyCast(view)
  // A variety sown no more: its pages drawn again without it, once.
  view.varieties.forEach(forgetUnnoted, view)
}

/** The view's casts past its count named no more: a variety forgotten is held by none. */
function emptyCast(view: ViewShadows) {
  for (let k = view.count; k < view.cast.length; k++) view.cast[k] = undefined
}

/** `held`, not noted at this image, forgotten: the static layer of its pages drawn again without
 *  it (`forgetBladeShadows`). */
function forgetUnnoted(this: ViewShadows, held: VarietyShadows, entry: GrassBladesEntry) {
  if (held.noted) {
    held.noted = false
    return
  }
  forgetHeld.call(this, held)
  this.varieties.delete(entry)
}

/**
 * The shadows the view of `rt.gpu` noted at this image cast into the pages the shadow maps `res`
 * cleared (`shadowPagesCleared`), on `encoder`: their lists swept after (`sweepBladeShadows`). The
 * maps keep their pages from frame to frame where `res`'s layout says so: a still level's blades go
 * in the static layer then, in the dynamic one else. An image that could not cast them — a program
 * still compiling — tells their static layer again at the next. Whether any was cast.
 */
export function encodeBladeShadowsAt(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  res: PagedShadowResources,
) {
  const view = views.get(rt.gpu)
  if (!view) return false
  // An image that sowed none — a view mode that draws no blade, a frame not ready —: the pages it
  // cleared hold none of them, so their static layer is told again at the next image that sows.
  const { wind, field } = view.image
  if (!wind || !field) {
    view.varieties.forEach(staleHeld)
    return false
  }
  shadowImage.wind = wind
  shadowImage.field = field
  const cached = res.layout.cacheEnabled
  for (let k = 0; k < view.count; k++) view.cast[k]!.variety.shadow.cached = cached
  const cast = encodeBladeShadows(
    device,
    encoder,
    rt.gpu,
    res,
    shadowImage,
    view.cast as VarietyShadows['cast'][],
    view.count,
  )
  shadowImage.wind = undefined as unknown as GPUBuffer
  shadowImage.field = undefined as unknown as PushField
  // Not cast — a program still compiling —: the pages this image cleared hold none of the blades,
  // so their static layer is told again at the next image, and again until one casts.
  if (!cast) view.varieties.forEach(staleHeld)
  sweepBladeShadows(rt.gpu)
  // Noted again at the next image: none cast from an image that sowed none.
  view.count = 0
  emptyCast(view)
  view.image.wind = view.image.field = undefined
  return cast
}

/** What `encodeBladeShadows` reads of the image, written in place for its call. */
const shadowImage = {
  wind: undefined as unknown as GPUBuffer,
  field: undefined as unknown as PushField,
}

/** A variety's static layer told again at the next image that notes it. */
const staleHeld = (held: VarietyShadows) => void held.follow.key.fill(NaN)

/** A variety's shadows taken out of the static layer of its pages (`forgetBladeShadows`). */
function forgetHeld(this: ViewShadows, held: VarietyShadows) {
  if (this.changes)
    forgetBladeShadows(held.follow, held.image.eye, held.image.low, held.image.high, this.changes)
}

/** What the view of `gpu` holds of the blades' shadows let go — the world grows no blade any more,
 *  the view or the session ends —, the static layer of the pages they lay in drawn again without
 *  them, once: whether it held any. */
export function releaseBladeShadowFrameView(gpu: { viewKey?: object }) {
  const view = views.get(gpu)
  view?.varieties.forEach(forgetHeld, view)
  const held = views.release(gpu)
  return releaseBladeShadowsView(gpu) || held
}
