import { frameRecord } from '../../../../frame/frameRecord.ts'
import { alignDown, alignUp } from '../../../../../../math/src/scalar/integers.ts'
import { sameElements } from '../../../../../../math/src/matrix/matrixElements.ts'
import { contextReader } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { WIND_RULES } from '../../../../../../sdk-core/src/contracts/windOptions.ts'
import { FOLIAGE_RULES } from '../../../../../../sdk-core/src/contracts/foliageOptions.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import type { PagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { GrassBladesEntry } from '../bladesStore.ts'
import type { GroundClipmap } from './groundClipmap.ts'
import { GROUND_CLIPMAP_LEVELS, GROUND_CLIPMAP_SIDE } from './groundClipmapWgsl.ts'
import { UPRIGHT, type PushField } from './pushers.ts'
import type { BladeSeedValues } from './seed.ts'
import {
  pagedShadowViewSuns,
  type PagedShadowClipmap,
} from '../../../shadows/pagedShadow/engine.ts'
import {
  BLADE_SHADOW_NO_LEVEL,
  bladeShadowBiasOf,
  bladeShadowCylinderBox,
  bladeShadowReach,
  bladeShadowStillWind,
  planBladeShadow,
  createBladeShadowFollow,
  followBladeShadows,
  forgetBladeShadows,
  type BladeShadowAsk,
  type BladeShadowChanges,
  type BladeShadowCylinder,
  type BladeShadowFollow,
  type BladeShadowPlan,
  type BladeShadowSun,
} from './shadowLevels.ts'
import { bladeShadowCastOf, encodeBladeShadows } from './shadowPass.ts'
import type { UndersideBound, UndersideMap } from './underside.ts'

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
 *  they are replaced), the seeding's density, the still wind's step (`bladeShadowStillWind`), its
 *  distance, the wind's bias and its terrain's moves in the world (`followPlace`). A write of the terrain is no
 *  word of it: the components written alone are told (`followWrites`), and so are the undersides
 *  drawn again (`followUnderside`). */
const KEY_WORDS = 6

/** What a map of the undersides tells of its sends (`UndersideMap`): read where the map holds
 *  them, none where the seeding reads a map of nothing. */
type UndersideSends = UndersideBound &
  Partial<Pick<UndersideMap, 'sends' | 'sentFrom' | 'sentBoxes' | 'sentCount' | 'sentImage'>>

/** What a variety's image of shadows is sown and planned from (`noteBladeShadows`'s `varieties`):
 *  its entry, the seeding's values the image wrote for it, the draw's uniform, the ground clipmap
 *  and the objects' undersides it was sown over. */
export interface BladeShadowSown {
  readonly entry: GrassBladesEntry
  readonly values: BladeSeedValues
  readonly draw: GPUBuffer
  readonly ground: GroundClipmap
  readonly underside?: UndersideSends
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
  readonly image: {
    suns: readonly BladeShadowSun[]
    sunCount: number
    low: number
    high: number
    readonly extent: Float64Array
    reach: number
    readonly key: Float64Array
  }
  /** The fields it was planned with last, and their turn. */
  of: GrassBladesEntry['variety'] | undefined
  turn: number
  noted: boolean
  /** Each component's writes its shadows were drawn over (`TerrainSamples.revisions`), and the
   *  terrain's (`revision`): what `followWrites` tells the change of. */
  readonly seen: Uint32Array
  revision: number
  /** Each component drawn (1) as its shadows were drawn over it (`GroundClipmap.drawn`), and that
   *  list's changes (`redrawn`): what `followWrites` tells the change of. */
  readonly drawn: Uint8Array
  redrawn: number
  /** The map of the undersides it was sown over and the sends read of it (`followUnderside`). */
  under: object | undefined
  sends: number
  /** Whether the map's image sent what it is told of at this image (`tellUnderside`). */
  sent: boolean
  /** Its terrain's place in the world its shadows were drawn at: the version read last, the matrix,
   *  and how many times it moved (`followPlace`, its key's word). */
  version: number
  readonly matrix: Float64Array
  moves: number
  /** The lists it last cast into, by their `made` (`bladeShadowCastOf`), 0 before any: a number,
   *  so that no list let go is held. */
  lists: number
  /** The ground clipmap its shadows were drawn over and each level's origin then, two words a level
   *  (`followGround`), and those before the image's (`tellGround`). */
  ground: GroundClipmap | undefined
  readonly origins: Int32Array
  readonly was: Int32Array
}

type ShadowValues = {
  eye: Float64Array
  windLevel: number
  lastLevel: number
  reach: number
  cached: boolean
  distance: number
  readonly still: Float64Array
  pushLevel: number
  /** The view's box of the blades the push bends, from the eye, and its heights from the eye's;
   *  the same box not held to steps, the pages it casts into admitted to move first. */
  readonly bent: Float64Array
  readonly bentY: Float64Array
  readonly near: Float64Array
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
  /** The suns' clipmaps the view last planned (`pagedShadowViewSuns`), the first `sunCount`. */
  readonly suns: PagedShadowClipmap[]
  sunCount: number
  /** The box of the blades the push field bends (`PushField.bent`) held to whole steps
   *  (`BLADE_SHADOW_PUSH_STEP`), at this image and the one before; empty: `x0 > x1`. */
  readonly bent: Float64Array
  readonly was: Float64Array
}

/** The step the box of the blades a push bends is grown to, in metres: a body that walks in the
 *  grass turns the pages about it moving a few metres ahead at once, and draws their static layer
 *  again only as it crosses a step — not at each image. */
const BLADE_SHADOW_PUSH_STEP = 4

const views = viewState<ViewShadows>((view) => {
  view.varieties.clear()
  view.cast.length = view.count = view.sunCount = 0
  view.suns.length = 0
  view.image.wind = view.image.field = view.changes = undefined
})

function varietyShadows(view: ViewShadows, sown: BladeShadowSown) {
  let held = view.varieties.get(sown.entry)
  if (!held) {
    const eye = new Float64Array(3),
      samples = sown.entry.samples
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
            shadow: {
              ...{ eye, windLevel: -1, lastLevel: -1, reach: 0, cached: true, distance: 0 },
              still: stillWind,
              pushLevel: BLADE_SHADOW_NO_LEVEL,
              bent: Float64Array.from(UPRIGHT),
              bentY: new Float64Array(2),
              near: Float64Array.from(UPRIGHT),
            },
          },
        },
        follow: createBladeShadowFollow(KEY_WORDS),
        image: {
          ...{ suns: view.suns, sunCount: 0, low: 0, high: 0, reach: 0 },
          extent: new Float64Array(4),
          key: new Float64Array(KEY_WORDS),
        },
        of: undefined,
        turn: 0,
        noted: false,
        // Its first image is told whole: what it was drawn over is what it reads now.
        seen: Uint32Array.from(samples.revisions),
        revision: samples.revision,
        drawn: Uint8Array.from(sown.ground.drawn),
        redrawn: sown.ground.redrawn,
        under: undefined,
        sends: 0,
        sent: false,
        version: sown.entry.land._worldVersion,
        matrix: Float64Array.from(sown.entry.land.matrixWorld.elements),
        moves: 0,
        lists: 0,
        ground: sown.ground,
        origins: Int32Array.from(sown.ground.origins),
        was: new Int32Array(2 * GROUND_CLIPMAP_LEVELS),
      }),
    )
  }
  return held
}

/** The wind's settings, read again at each image into this record, and the wind the still pose
 *  leans under (`bladeShadowStillWind`), the same for every variety. */
const wind = { speed: 0, gustStrength: 0, direction: 0 }
const stillWind = new Float64Array(2)
/** The terrain's local box `worldBoxOf` carries (`[x0, z0, x1, z1, y0, y1, grow]`), and the world
 *  box it tells the maps, and its corners. */
const local = new Float64Array(7)
const told = new Float64Array(6),
  toldLo = told.subarray(0, 3),
  toldHi = told.subarray(3, 6)
/** What each variety's plan is read from (`planBladeShadow`), rewritten in place. */
const ask: BladeShadowAsk = {
  ...{ castShadow: false, distance: 0, levelBias: 0, bias: 0 },
  ...{ still: true, pushing: false, height: 0, stiffness: 0, sway: 0 },
}
/** The plan told to `followBladeShadows`, rewritten in place at each variety. */
const plan: BladeShadowPlan = {
  last: BLADE_SHADOW_NO_LEVEL,
  windLevel: BLADE_SHADOW_NO_LEVEL,
  pushLevel: BLADE_SHADOW_NO_LEVEL,
}

/**
 * The varieties `varieties` (their first `count`) the view of `rt.gpu` sowed at this image, planned
 * and their changes told to the shadow maps (`rt.lights.changes`), before the maps read the
 * image's changes: `eye` the eye in the world, `still` whether the wind moves no blade (still air,
 * or the world's clock paused), `wind` its buffer and `field` the push field the image read — the
 * blades it bends (`PushField.bent`: a body in the grass, standing or walking, or its wake till it
 * stands again) move the pages of the near levels they cast into alone, those pages' static layer
 * drawn again as they turn moving or still (`followBent`) —, `stamped` the view's (`BladesView`: its image `stamp`, what
 * its maps of the undersides are followed at — handed in its record: a double handed to a call the
 * optimiser leaves in place is boxed, at each image). The ground under the pages is the terrain's lowest and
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
  image: { wind: GPUBuffer; field: PushField },
  stamped: { readonly stamp: number },
) {
  const view = viewShadowsOf(rt.gpu)
  view.image.wind = image.wind
  view.image.field = image.field
  // A runtime of no lights (a test's) tells nothing.
  const changes = (view.changes = (rt.lights as Partial<typeof rt.lights> | undefined)?.changes)
  readImage(rt, view, still)
  const bentMoved = stepBent(view, image.field.bent)
  ask.pushing = view.bent[0]! <= view.bent[2]!
  view.count = 0
  for (let v = 0; v < count; v++) {
    const sown = varieties[v]!
    const held = varietyShadows(view, sown)
    held.noted = true
    const shadow = noteVariety(held, sown, eye)
    placeVariety(held, sown, ground, view, image.field, eye)
    // Before the follow: a map whose sends were missed tells the whole layer at this image, once;
    // so does a ground clipmap made again.
    followUnderside(held, sown.underside, stamped)
    const groundMoved = followGround(held, sown.ground)
    if (changes) {
      followBladeShadows(held.follow, plan, held.image, changes)
      followBent(held, view, held.image, bentMoved, changes)
      // Their ground's heights and reach kept in `local`: each box below its own place alone.
      followWrites(held, sown, changes)
      if (groundMoved && held.follow.reach > 0) tellGround(held, sown, held.image, changes)
      if (held.follow.reach > 0) tellUnderside(held, sown, changes)
    }
    // After `followBent`: the level the push left still at the image before is read there.
    shadow.pushLevel = plan.pushLevel!
    if (plan.last >= 0) view.cast[view.count++] = held.cast
  }
  emptyCast(view)
  // A variety sown no more: its pages drawn again without it, once.
  view.varieties.forEach(forgetUnnoted, view)
}

/** The shadows of the view of `gpu`, made at its first image. */
function viewShadowsOf(gpu: WebgpuPagesRuntime['gpu']) {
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
        suns: [],
        sunCount: 0,
        bent: Float64Array.from(UPRIGHT),
        was: Float64Array.from(UPRIGHT),
      }),
    )
  return view
}

/** What every variety's plan reads of the image, `still` whether the wind moves no blade, read
 *  into `ask`, `wind` and `imageReads`: the settings, the wind, and the suns the view of `view`
 *  planned last. */
function readImage(rt: WebgpuPagesRuntime, view: ViewShadows, still: boolean) {
  imageReads[SCALE] = readFoliage(rt, 'grassShadowDistanceScale')
  ask.bias = readFoliage(rt, 'grassWindShadowLevelBias')
  wind.speed = readWind(rt, 'windSpeed')
  wind.gustStrength = readWind(rt, 'windGustStrength')
  wind.direction = readWind(rt, 'windDirection')
  imageReads[STILL_STEP] = bladeShadowStillWind(stillWind, wind)
  // The suns the view planned last, its maps' origin, light and bias: what the boxes and the levels
  // are read by. None planned yet: no page holds a blade to tell.
  const cache = (rt.lights as Partial<typeof rt.lights> | undefined)?.pagedShadow?.state.cache
  const suns = view.suns
  const sunCount = (view.sunCount = pagedShadowViewSuns(cache, rt.views.active.id, suns))
  for (let k = sunCount; k < suns.length; k++) suns[k] = undefined as unknown as PagedShadowClipmap
  ask.levelBias = bladeShadowBiasOf(suns, sunCount)
  ask.still = still
}

/** What `readImage` reads of the image for every variety, in place: the shadows' distance scale
 *  (`SCALE`) and the still wind's step (`STILL_STEP`) — no number crosses a call boxed. */
const imageReads = new Float64Array(2)
const SCALE = 0,
  STILL_STEP = 1

/** `held`'s cast brought to `sown`'s values of this image, and planned (`plan`): its shadow's
 *  levels, reach and distance from the eye `eye`. Its shadow's values. */
function noteVariety(held: VarietyShadows, sown: BladeShadowSown, eye: ArrayLike<number>) {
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
  ask.castShadow = variety.castShadow
  ask.distance = blades.shadowDistance * imageReads[SCALE]!
  ask.height = blades.height[1]
  ask.stiffness = blades.stiffness
  planBladeShadow(plan, ask, wind)
  const shadow = cast.shadow
  shadow.lastLevel = plan.last
  shadow.windLevel = plan.windLevel
  shadow.reach = blades.height[1] + blades.width[1]
  shadow.distance = ask.distance
  shadow.eye[0] = eye[0]!
  shadow.eye[1] = eye[1]!
  shadow.eye[2] = eye[2]!
  return shadow
}

/** Where `held`'s blades stand at this image (`held.image`), `sown` on its terrain's `ground`: the
 *  terrain's box in the world, its tallest blade in it — the ground under the pages and the
 *  extent the light's cylinders are held to —, the boxes the push bends (`view`'s, `field`'s) from
 *  the eye `eye`, and its key. */
function placeVariety(
  held: VarietyShadows,
  sown: BladeShadowSown,
  ground: (sown: BladeShadowSown) => readonly [number, number],
  view: ViewShadows,
  field: PushField,
  eye: ArrayLike<number>,
) {
  const shadow = held.cast.variety.shadow
  const land = sown.entry.land,
    m = land.matrixWorld.elements,
    grid = sown.entry.samples.grid
  const range = ground(sown),
    low = range[0]!,
    high = range[1]!
  const at = held.image,
    key = at.key
  // The terrain's box in the world, its tallest blade in it: the ground under the pages and the
  // extent the light's cylinders are held to.
  local[0] = local[1] = 0
  local[2] = (grid.samplesX - 1) * grid.quad
  local[3] = (grid.samplesZ - 1) * grid.quad
  local[4] = low
  local[5] = high
  local[6] = shadow.reach
  worldBoxOf(m)
  at.extent[0] = told[0]!
  at.extent[1] = told[2]!
  at.extent[2] = told[3]!
  at.extent[3] = told[5]!
  at.low = told[1]!
  at.high = told[4]!
  at.reach = shadow.reach
  at.sunCount = view.sunCount
  bentFrom(shadow.bent, view.bent, shadow.eye)
  bentFrom(shadow.near, field.bent, shadow.eye)
  shadow.bentY[0] = at.low - eye[1]!
  shadow.bentY[1] = at.high - eye[1]!
  key[0] = held.turn
  key[1] = sown.values.densityScale
  key[2] = imageReads[STILL_STEP]!
  key[3] = ask.distance
  key[4] = ask.bias
  key[5] = followPlace(held, land)
}

/** The view's box of the blades the push bends, from the field's (`bent`), grown to whole steps
 *  (`BLADE_SHADOW_PUSH_STEP`); the one before kept. Whether it moved. */
function stepBent(view: ViewShadows, bent: Float64Array) {
  const now = view.bent,
    was = view.was
  was.set(now)
  if (bent[0]! > bent[2]!) now.set(UPRIGHT)
  else {
    now[0] = alignDown(bent[0]!, BLADE_SHADOW_PUSH_STEP)
    now[1] = alignDown(bent[1]!, BLADE_SHADOW_PUSH_STEP)
    now[2] = alignUp(bent[2]!, BLADE_SHADOW_PUSH_STEP)
    now[3] = alignUp(bent[3]!, BLADE_SHADOW_PUSH_STEP)
  }
  return now[0] !== was[0] || now[1] !== was[1] || now[2] !== was[2] || now[3] !== was[3]
}

/** A shaders' box of the blades the push bends (`BLADE_SHADOW`'s `bent` and `near`), into `out`:
 *  the world's `bent` from the eye `eye`, empty where it is. */
function bentFrom(out: Float64Array, bent: Float64Array, eye: Float64Array) {
  if (bent[0]! > bent[2]!) {
    out[0] = out[1] = 1
    out[2] = out[3] = -1
  } else {
    out[0] = bent[0]! - eye[0]!
    out[1] = bent[1]! - eye[2]!
    out[2] = bent[2]! - eye[0]!
    out[3] = bent[3]! - eye[2]!
  }
}

/**
 * The pages of the near levels the push moves (`bladeShadowBent`) told the maps: the static layer
 * over the box of the blades it bends now and before, grown by twice their reach, where it moved
 * or the levels it moves did — each page that turns moving is drawn again without the blades there,
 * each that turns still with them, in the pose of the rest —, and while it bends any the dynamic
 * layer over it, at each image. Nothing where no push bends a blade.
 */
function followBent(
  held: VarietyShadows,
  view: ViewShadows,
  at: VarietyShadows['image'],
  moved: boolean,
  changes: BladeShadowChanges,
) {
  const now = view.bent,
    was = view.was,
    level = plan.pushLevel!,
    before = held.cast.variety.shadow.pushLevel
  if (moved || level !== before) {
    // The pages that turn lie within the levels it moves now or moved before.
    cylinder.radius = bladeShadowReach(Math.max(level, before) - 1, at.reach)
    bentExtent[0] = Math.min(now[0]!, was[0]!)
    bentExtent[1] = Math.min(now[1]!, was[1]!)
    bentExtent[2] = Math.max(now[2]!, was[2]!)
    bentExtent[3] = Math.max(now[3]!, was[3]!)
    tellBent(at, false, changes)
  }
  if (level > 0 && now[0]! <= now[2]!) {
    cylinder.radius = bladeShadowReach(level - 1, at.reach)
    bentExtent.set(now)
    tellBent(at, true, changes)
  }
}

/** The box `tellBent` tells (`[x0, z0, x1, z1]`), and the light's cylinder it is held to. */
const bentExtent = new Float64Array(4)
const cylinder: BladeShadowCylinder = { radius: 0, low: 0, high: 0, extent: bentExtent }

/** The world's box along x and z `bentExtent` told the maps, grown by twice the blades' reach,
 *  between the ground's lowest and highest (`at`) grown by it, and held about each sun's clipmaps'
 *  origin to the light's cylinder `cylinder.radius` across — the pages of the levels the push
 *  moves, whatever the way walked —: their static layer, or the moving casters' alone where
 *  `moving`. An empty box, or one out of the cylinder, nothing. */
function tellBent(at: VarietyShadows['image'], moving: boolean, changes: BladeShadowChanges) {
  if (!(
    cylinder.radius > 0 &&
    bentExtent[0]! <= bentExtent[2]! &&
    bentExtent[1]! <= bentExtent[3]!
  ))
    return
  const grow = 2 * at.reach
  bentExtent[0] = bentExtent[0]! - grow
  bentExtent[1] = bentExtent[1]! - grow
  bentExtent[2] = bentExtent[2]! + grow
  bentExtent[3] = bentExtent[3]! + grow
  cylinder.low = at.low - at.reach
  cylinder.high = at.high + at.reach
  for (let k = 0; k < at.sunCount; k++)
    if (bladeShadowCylinderBox(told, at.suns[k]!, cylinder))
      changes.worldChanged(toldLo, toldHi, moving)
}

/**
 * The box in the world of the terrain's local box `local` (`[x0, z0, x1, z1, y0, y1]`) under its
 * matrix `m`, grown by `local[6]` metres, into `told`: the eight corners carried. Read from
 * `local`: a double handed to a call the optimiser leaves in place is boxed, at each image.
 */
function worldBoxOf(m: ArrayLike<number>) {
  const x0 = local[0]!,
    z0 = local[1]!,
    x1 = local[2]!,
    z1 = local[3]!,
    y0 = local[4]!,
    y1 = local[5]!,
    grow = local[6]!
  told.fill(Infinity, 0, 3)
  told.fill(-Infinity, 3, 6)
  for (let c = 0; c < 8; c++) {
    const x = c & 1 ? x1 : x0,
      y = c & 2 ? y1 : y0,
      z = c & 4 ? z1 : z0
    for (let r = 0; r < 3; r++) {
      const w = m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!
      told[r] = Math.min(told[r]!, w - grow)
      told[3 + r] = Math.max(told[3 + r]!, w + grow)
    }
  }
}

/** The terrain's components written since `held`'s shadows were drawn over them told the maps'
 *  static layer, each the box of its quads (`[low, high]` its heights): a brush's stroke draws the
 *  pages over the ground it wrote again, never every page of the variety. */
function followWrites(held: VarietyShadows, sown: BladeShadowSown, changes: BladeShadowChanges) {
  const samples = sown.entry.samples
  const { drawn, redrawn } = sown.ground
  if (samples.revision === held.revision && redrawn === held.redrawn) return
  held.revision = samples.revision
  held.redrawn = redrawn
  const { grid, revisions } = samples,
    side = grid.grain * grid.quad,
    m = sown.entry.land.matrixWorld.elements
  for (let k = 0; k < revisions.length; k++) {
    if (revisions[k] === held.seen[k] && drawn[k] === held.drawn[k]) continue
    held.seen[k] = revisions[k]!
    held.drawn[k] = drawn[k]!
    const cx = k % grid.componentsX,
      cz = (k - cx) / grid.componentsX
    local[0] = cx * side
    local[1] = cz * side
    local[2] = (cx + 1) * side
    local[3] = (cz + 1) * side
    worldBoxOf(m)
    changes.worldChanged(toldLo, toldHi, false)
  }
}

/** The ground clipmap `held` is sown over followed: one other than its shadows were drawn over lets
 *  its key go, its static layer told whole once; else whether a level's window moved since, the
 *  origins before kept (`tellGround`). */
function followGround(held: VarietyShadows, clip: GroundClipmap) {
  const now = clip.origins,
    origins = held.origins
  if (clip !== held.ground) {
    held.ground = clip
    held.drawn.set(clip.drawn)
    held.redrawn = clip.redrawn
    origins.set(now)
    held.follow.key.fill(NaN)
    return false
  }
  for (let k = 0; k < origins.length; k++)
    if (origins[k] !== now[k]) {
      held.was.set(origins)
      origins.set(now)
      return true
    }
  return false
}

/**
 * The ground under the blades whose level changed as the clipmap's windows moved (`followGround`)
 * told the maps' static layer: the blades are sown over the finest level whose window holds their
 * root (`groundPlaceAt`), a coarser level weighing and raising them otherwise, so a page drawn
 * while a window lay elsewhere holds the shadows of other blades than the drawn ones. Each level
 * moved tells the strips its window left and entered — both windows where they lie apart —, each
 * held to the terrain and to the light's cylinder its blades cast within (`tellTexels`): a step
 * of the eye draws again the pages over its windows' edges within the blades' reach alone.
 */
function tellGround(
  held: VarietyShadows,
  sown: BladeShadowSown,
  at: VarietyShadows['image'],
  changes: BladeShadowChanges,
) {
  const was = held.was,
    now = held.origins
  strip.held = held
  strip.sown = sown
  strip.at = at
  strip.changes = changes
  for (let l = 0; l < GROUND_CLIPMAP_LEVELS; l++) {
    const ox = was[2 * l]!,
      oz = was[2 * l + 1]!,
      nx = now[2 * l]!,
      nz = now[2 * l + 1]!
    if (ox === nx && oz === nz) continue
    const x0 = Math.min(ox, nx),
      x1 = Math.max(ox, nx),
      z0 = Math.min(oz, nz),
      z1 = Math.max(oz, nz)
    if (x1 - x0 >= SPAN || z1 - z0 >= SPAN) {
      tellTexels(l, ox, oz, ox + SPAN, oz + SPAN)
      tellTexels(l, nx, nz, nx + SPAN, nz + SPAN)
      continue
    }
    if (x0 !== x1) {
      tellTexels(l, x0, z0, x1, z1 + SPAN)
      tellTexels(l, x0 + SPAN, z0, x1 + SPAN, z1 + SPAN)
    }
    if (z0 !== z1) {
      tellTexels(l, x0, z0, x1 + SPAN, z1)
      tellTexels(l, x0, z0 + SPAN, x1 + SPAN, z1 + SPAN)
    }
  }
  forgetStrip()
}

/** The texels a side of a level's window the roots it holds lie within: `groundPlaceAt` reads the
 *  four about a root, so its last texel holds none. */
const SPAN = GROUND_CLIPMAP_SIDE - 1

/** What `tellTexels` tells for, written in place by `tellGround` — every argument it takes a whole
 *  number, none boxed —, let go after. */
const strip = frameRecord({
  held: undefined as unknown as VarietyShadows,
  sown: undefined as unknown as BladeShadowSown,
  at: undefined as unknown as VarietyShadows['image'],
  changes: undefined as unknown as BladeShadowChanges,
})
function forgetStrip() {
  strip.held = undefined as unknown as VarietyShadows
  strip.sown = undefined as unknown as BladeShadowSown
  strip.at = undefined as unknown as VarietyShadows['image']
  strip.changes = undefined as unknown as BladeShadowChanges
}

/** The texels `[u0, u1] × [v0, v1]` of level `l`, in the terrain's local metres held to the
 *  terrain, told the maps' static layer, held about each sun to the light's cylinder the blades
 *  cast within (`strip.held`'s reach): nothing where it lies off the terrain or out of it. */
function tellTexels(l: number, u0: number, v0: number, u1: number, v1: number) {
  const { held, sown, at, changes } = strip,
    grid = sown.entry.samples.grid,
    s = grid.quad * 2 ** l
  local[0] = Math.max(u0 * s, 0)
  local[1] = Math.max(v0 * s, 0)
  local[2] = Math.min(u1 * s, (grid.samplesX - 1) * grid.quad)
  local[3] = Math.min(v1 * s, (grid.samplesZ - 1) * grid.quad)
  if (local[0]! > local[2]! || local[1]! > local[3]!) return
  worldBoxOf(sown.entry.land.matrixWorld.elements)
  bentExtent[0] = told[0]!
  bentExtent[1] = told[2]!
  bentExtent[2] = told[3]!
  bentExtent[3] = told[5]!
  cylinder.radius = held.follow.reach
  cylinder.low = told[1]!
  cylinder.high = told[4]!
  for (let k = 0; k < at.sunCount; k++)
    if (bladeShadowCylinderBox(told, at.suns[k]!, cylinder))
      changes.worldChanged(toldLo, toldHi, false)
}

/** How many times `held`'s terrain moved in the world: its version read, its matrix compared
 *  where the version moved — a pose written again in place, a parent worked again, moves no page. */
function followPlace(held: VarietyShadows, land: GrassBladesEntry['land']) {
  const version = land._worldVersion
  if (version === held.version) return held.moves
  held.version = version
  const m = land.matrixWorld.elements
  if (!sameElements(held.matrix, m)) {
    held.matrix.set(m)
    held.moves++
  }
  return held.moves
}

/**
 * The map of the undersides `held` is sown over followed at the view's image `stamped.stamp`, its sends read
 * whatever the variety casts: a map other than the one its shadows were drawn over — the first, one
 * made again —, or one whose sends it missed — of images it was not noted at, or not of this one
 * (`UndersideMap.sentImage`) —, lets its key go, its static layer told whole once; the sends of
 * this image alone are told by their boxes after (`tellUnderside`).
 */
function followUnderside(
  held: VarietyShadows,
  under: UndersideSends | undefined,
  stamped: { readonly stamp: number },
) {
  const map = under?.sends === undefined ? undefined : under
  held.sent = false
  if (map !== held.under) {
    held.under = map
    held.sends = map?.sends ?? 0
    held.follow.key.fill(NaN)
    return
  }
  if (!map || map.sends === held.sends) return
  const missed = map.sentImage !== stamped.stamp || held.sends < map.sentFrom!
  held.sends = map.sends!
  if (missed) held.follow.key.fill(NaN)
  else held.sent = true
}

/** What the map of the undersides `held` is sown over sent at this image told the maps' static
 *  layer (`followUnderside`): the box its texels sent cover and, apart, the windows it left. */
function tellUnderside(held: VarietyShadows, sown: BladeShadowSown, changes: BladeShadowChanges) {
  if (!held.sent) return
  const map = sown.underside!,
    boxes = map.sentBoxes!
  for (let k = 0; k < map.sentCount!; k++) tellLocal(boxes, 4 * k, sown, changes)
}

/** The terrain's local box of `boxes` from `at` (`[x0, z0, x1, z1]`) told the maps' static layer,
 *  over the ground's heights and reach `local` holds. */
function tellLocal(
  boxes: Float64Array,
  at: number,
  sown: BladeShadowSown,
  changes: BladeShadowChanges,
) {
  local[0] = boxes[at]!
  local[1] = boxes[at + 1]!
  local[2] = boxes[at + 2]!
  local[3] = boxes[at + 3]!
  worldBoxOf(sown.entry.land.matrixWorld.elements)
  changes.worldChanged(toldLo, toldHi, false)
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
 * cleared (`shadowPagesCleared`), on `encoder`: their lists kept while asked (`ensureBladeSideLists`). The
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
  else for (let k = 0; k < view.count; k++) followLists(view, rt.gpu, view.cast[k]!.key)
  // Noted again at the next image: none cast from an image that sowed none.
  view.count = 0
  emptyCast(view)
  view.image.wind = view.image.field = undefined
  return cast
}

/** What `encodeBladeShadows` reads of the image, written in place for its call. */
const shadowImage = frameRecord({
  wind: undefined as unknown as GPUBuffer,
  field: undefined as unknown as PushField,
})

/** A variety's static layer told again at the next image that notes it. */
const staleHeld = (held: VarietyShadows) => void held.follow.key.fill(NaN)

/**
 * The lists the variety `key` of `view` was cast into at this image followed: lists other than the
 * ones it cast into before — those let go at an image that did not cast it (a sun under the
 * horizon lists no page, its shadows not encoded), made again at zero (`fitRecords`) — lost the
 * records of its pages in the maps' cache, each held page recorded moving lacking the blades of its
 * static layer: that layer told whole at the next image (`staleHeld`). Its first lists lose none.
 */
function followLists(view: ViewShadows, gpu: { viewKey?: object }, key: object) {
  const held = view.varieties.get(key as GrassBladesEntry)!,
    made = bladeShadowCastOf(gpu, key)!.made
  if (made === held.lists) return
  if (held.lists !== 0) staleHeld(held)
  held.lists = made
}

/** A variety's shadows taken out of the static layer of its pages about the suns the view planned
 *  last (`forgetBladeShadows`). */
function forgetHeld(this: ViewShadows, held: VarietyShadows) {
  held.image.sunCount = this.sunCount
  if (this.changes) forgetBladeShadows(held.follow, held.image, this.changes)
}

/** @internal The keys of the varieties the view of `gpu` follows the shadows of, their lists' keys
 *  (`ensureBladeShadowLists`): what a proof reads their counters back by. */
export const bladeShadowKeys = (gpu: { viewKey?: object }): object[] => [
  ...(views.get(gpu)?.varieties.keys() ?? []),
]

/** What the view of `gpu` holds of the blades' shadows let go — the world grows no blade any more,
 *  the view or the session ends —, the static layer of the pages they lay in drawn again without
 *  them, once: whether it held any. */
export function releaseBladeShadowFrameView(gpu: { viewKey?: object }) {
  const view = views.get(gpu)
  view?.varieties.forEach(forgetHeld, view)
  // Its lists are the varieties' of the view, let go with them (`releaseBladeListsView`).
  return views.release(gpu)
}
