/**
 * THE RAGDOLL OF A SKELETON, as a page and the editor hold it (`ragdoll.make()`, `model.ragdoll()`):
 * types alone, its code a family of its own fetched on first use (`ragdollCode.ts`), so a page with
 * no ragdoll downloads none of it.
 */
import type {
  CollisionChannel,
  CollisionOptions,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type { WaterSpec } from '../../../../sdk-core/src/fluids/buoyancy.ts'
import type { Joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { RagdollActName } from '../../../../sdk-core/src/physics/ragdoll/ragdollActs.ts'
import type {
  RagdollBehaviourId,
  RagdollNeed,
  RagdollState,
  RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import type { RagdollStagingPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import type {
  RagdollAsset,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type {
  RAGDOLL_EVENTS,
  RagdollMode,
  RagdollShotArms,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type {
  RagdollBodyMeasures,
  RagdollTuningPatch,
  RagdollTuningValues,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/engine.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type * as catalogueCode from './catalogueCode.ts'

/** The ragdoll's catalogue, loaded (`ragdoll.catalogue()`): its 33 tables and helpers by the names
 *  the package exports them under — the behaviours (`RAGDOLL_BEHAVIOURS`, `ragdollBehaviour`) and
 *  the closed lists their rows name, the acts (`RAGDOLL_ACTS`), the asset's closed lists and
 *  controls (`RAGDOLL_ROLES`, `RAGDOLL_CONTROLS`), the staging of a showing (`RAGDOLL_STAGING`,
 *  `stagingValues`) and the tuning (`RAGDOLL_TUNING`, `defaultTuning`, `scaledTuning`) —, each the
 *  very object the synchronous export is — the closed lists the main entry's, the tables and
 *  their helpers the LLM kit's (`trillion3d/llm`) —, so a gallery, an editor or a form reads the
 *  same rows either way.
 *  @property RAGDOLL_ACT_NAMES - The names of the acts, in the module's order.
 *  @property RAGDOLL_ACTS - Every act a ragdoll takes, by name: what it does, whether it is held or over by itself, what it is about and its own number.
 *  @property RAGDOLL_BEHAVIOURS - Every behaviour a ragdoll has, by family.
 *  @property RAGDOLL_CALLS - The calls a behaviour row starts by, which are methods of `Ragdoll`.
 *  @property RAGDOLL_FAMILIES - The families the behaviours are grouped in.
 *  @property RAGDOLL_NEEDS - Every kind of thing a behaviour row's scene holds.
 *  @property RAGDOLL_SETTINGS - What a behaviour row sets on a ragdoll: its mode, muscles, hold, damping, limits, poses and collision.
 *  @property RAGDOLL_STARTS - The states a behaviour row's showing starts from.
 *  @property RAGDOLL_STATES - The states a ragdoll may be in, several at once.
 *  @property RAGDOLL_STIMULI - Every kind of thing done to the body for a behaviour row to show.
 *  @property RAGDOLL_TRIGGERS - Every kind of trigger a behaviour row starts by.
 *  @property RAGDOLL_WAYS - The ways across the ground in the body's own frame: front, back, left and right.
 *  @property ragdollBehaviour - The behaviour row of an id; throws `RangeError` for none.
 *  @property RAGDOLL_CONTROLS - The controls of a ragdoll, each with its default and bounds.
 *  @property RAGDOLL_DAMPING - The damping of the parts and of the whole body's tumble, each with its default and bounds.
 *  @property RAGDOLL_EVENTS - Every event a ragdoll tells (`Ragdoll.on`).
 *  @property RAGDOLL_GRIP - A grip's controls: the pull past which a hand lets go and how far the gripping arms bend to lift the body.
 *  @property RAGDOLL_MODES - Every mode a ragdoll has: animated, active or limp.
 *  @property RAGDOLL_REFLEXES - The reflexes of a ragdoll, each with its default and bounds.
 *  @property RAGDOLL_ROLES - Every role a part may have, 'other' last.
 *  @property RAGDOLL_SHOT - The controls of how a shot body reacts, each with its default and bounds.
 *  @property RAGDOLL_SHOT_ARM_MODES - Every mode a shot body's arms have.
 *  @property RAGDOLL_STAGING - Every value of a staging by group, then by name, with its default and bounds.
 *  @property stagingValues - A staging's values: each of the staging table at its default, a patch's over them.
 *  @property defaultTuning - Every value of the tuning table at its default, a new object the caller may change.
 *  @property patchTuning - Sets in a tuning each value a patch names, held within its bounds; returns whether any value changed.
 *  @property RAGDOLL_PROPORTIONS - A leg and an arm as shares of the height, for a body with none.
 *  @property RAGDOLL_REFERENCE_BODY - The adult body the tuning table is scaled for, in metres.
 *  @property RAGDOLL_TUNING - Every tuning value by behaviour group and name, with its unit, default and bounds.
 *  @property RAGDOLL_TUNING_NAMES - Every tuning value's `group.name`, in the order the module holds them.
 *  @property scaledTuning - A tuning's values scaled to a body's measures, written into an array of floats for the module.
 *  @property tuningScale - The factor that turns a tuning value of a unit into the module's for a body's measures.
 *  @property tuningSpec - The entry of the tuning table for a `group.name`.
 */
export type RagdollCatalogue = typeof catalogueCode

/** What a ragdoll tells (`Ragdoll.on`): a step taken to catch its balance (`'stumbled'`, once a
 *  stagger), its balance lost (`'lostBalance'`), a hand braced on a surface in its fall
 *  (`'braced'`, again after its hands left it a moment), its root dropped below half its standing height under where the animation holds
 *  it (`'fallen'`), every part at rest while simulated (`'settled'`), and up again after its
 *  get-up (`'gotUp'`); held back at a drop's edge (`'teetering'`), going over a low wall
 *  (`'overWall'`), a hand gripping what `grab` reached for (`'grabbed'`, once until all let go) and
 *  the last hand letting go — released, or pulled past the grip's strength — (`'released'`),
 *  down on its knees after a shot (`'kneeled'`), a part torn off for good (`'torn'`, told that
 *  part, once a tear: `tuning.tear`), and a moving body's blow its reflexes answered (`'struck'`,
 *  told the part struck and what struck it, each blow: `struckBy`, `tuning.bump`). */
export type RagdollEvent = (typeof RAGDOLL_EVENTS)[number]

/**
 * A ragdoll's reflexes, a body that reacts by itself: each a strength from 0 (off) to
 * 1, several at once, run by the physics each step (`RAGDOLL_SCHEMA.reflexes` says each control
 * law). All at 0, a ragdoll is driven as plainly as before them, at the same cost.
 */
export interface RagdollReflexes {
  /** `'active'`: keeps its centre of mass over its feet — ankles, hips, then a step to where its
   *  momentum carries it, onto the ground it finds there (down a kerb, up one), a reaction time
   *  (`tuning.body.reaction`) after its feet no longer hold it —; past what a step catches, it
   *  loses its balance and falls. Its legs simulated (a blend above 0). @defaultValue 1 */
  balance: number
  /** Falling: reaches its hands for where it will strike, elbows soft; braced (`'braced'`) while
   *  a hand is down on a surface, until it lies. A body hanging by a grip braces with no arm.
   *  @defaultValue 1 */
  brace: number
  /** Falling head first, or a reaction time (`tuning.body.reaction`) after a hit on the head —
   *  by `hit`, or by a moving body striking it —: arms beside the head, chin down; standing, its
   *  arms rise there and go back down, never thrown. @defaultValue 1 */
  protectHead: number
  /** Lying after its fall: weak motion about where it fell — each joint swinging up to
   *  `tuning.writhe.angle`, the slowest every `tuning.writhe.period`, at `tuning.writhe.tone` of
   *  its muscle —, fading over `writhe` of `tuning.writhe.time` (3 s), then it relaxes.
   *  @defaultValue 0.5 */
  writhe: number
  /** `'active'`, at rest after a fall of its own: gets up after `1 - getUp` of
   *  `tuning.getUp.wait` (2 s) — through `getUpClips`, its pose blended into the animation over
   *  `tuning.getUp.blend`, and is `'active'` again; with no clip for the side it lies on, by its own
   *  muscles where it lies (`act('rise')`, `tuning.rise`) — with no two arms to push on, by the
   *  blend into its animation —, and lain back too weak, it rests and tries again after
   *  `tuning.getUp.wait`, `tuning.getUp.retry` times longer for each try lain back in a row
   *  (stirred meanwhile, after its plain wait). An act that keeps it down held — curled, knocked
   *  out, against its wall, crawling, carried, riding, strapped (`belt`) — it waits for that act to
   *  be let go of. @defaultValue 1 */
  getUp: number
  /** A hit makes the part struck and those hanging from it yield — fully under a blow that would
   *  move it at `tuning.stagger.speed` (2 m/s on an adult), gathered again over
   *  `tuning.stagger.time` —, and the balance steps to catch the push; a hard hit alone fells it.
   *  A moving body or vehicle striking a part is a hit too, once its blow would move what it
   *  struck at `tuning.stagger.struck` of `tuning.stagger.speed` (a quarter: 0.5 m/s on an
   *  adult). @defaultValue 1 */
  stagger: number
  /** Balancing at the edge of a drop deeper than half a leg: no step lands past the edge; held
   *  back, it leans away from it, arms out (circling with `windmill`), until it steadies or its
   *  momentum carries it over. Needs `balance`. @defaultValue 1 */
  teeter: number
  /** Its balance lost against a low wall — a rail, a parapet, a car's bonnet, between its knees
   *  and its chest —: it goes over, trunk bent across it, legs lifted after. @defaultValue 1 */
  overWall: number
  /** Falling with more than 1.15 times a standing fall's time before its chest lands —
   *  √(2h/g), h its chest's height: some 0.6 s for an adult —, or held back at an edge: its arms
   *  circle the way its body turns — at an edge, the way it would tip over it —, taking its spin,
   *  until the brace takes them (`tuning.windmill`). @defaultValue 1 */
  windmill: number
}

/**
 * A ragdoll's damping (`Ragdoll.damping`): the linear and angular damping of each body, and
 * the damping of a body spinning whole.
 */
export interface RagdollDamping {
  /** The share of its speed each part's body loses a second. From 0 to 100. @defaultValue 0.05 */
  linear: number
  /** The share of its spin each part's body loses a second. From 0 to 100. @defaultValue 0.05 */
  angular: number
  /** The share a second the whole body loses of its spin about its centre of mass — a
   *  somersault, a cartwheel — past `tumbleAbove`; 0 lets it tumble freely. From 0 to 100.
   *  @defaultValue 0 */
  tumble: number
  /** The spin, rad/s, a tumble is damped above. From 0 to 100. @defaultValue 0 */
  tumbleAbove: number
}

/** A ragdoll's tuning as it reads (`Ragdoll.tuning`): every value of `RAGDOLL_TUNING`, by
 *  behaviour then by name, in its unit, read only. */
export type RagdollTuning = {
  readonly [G in keyof RagdollTuningValues]: Readonly<RagdollTuningValues[G]>
}

/** What a bullet makes a body do (`Ragdoll.shot`), each from 0 (off) to 1: a shot's
 *  behaviours. Its muscles' — all but `snap` and `spin` — are an `'active'` ragdoll's. */
export interface RagdollShotReactions {
  /** The flinch as the bullet lands: the struck part's joint twitches away from the shot — some
   *  ten degrees at its peak, a twentieth of a second in (`tuning.shot.snapAngle`, `snapTime`) —,
   *  each joint up to the pelvis less, the other way; its muscles' alone, no momentum added.
   *  @defaultValue 1 */
  snap: number
  /** A hit off the body's axis turns it about its height, more the farther off — its balance off
   *  as well —: the turn its legs give it through a foot on the ground, its stance turned back to
   *  the animation's heading after at `tuning.shot.turnBack` at most. In the air the bullet's own
   *  push alone turns it. @defaultValue 0.5 */
  spin: number
  /** A hit in the belly — the pelvis or the spine, from the front — doubles it over: spine and
   *  neck bent forward, knees giving. @defaultValue 1 */
  guts: number
  /** A moment after the shot (`tuning.shot.kneesAfter`), or as it loses its balance, an
   *  `'active'` one on its feet drops to its knees and stays there a moment, held by its hips and
   *  knees against the ground — a hard shove topples it —, then goes limp and falls on
   *  (`'kneeled'`). Made `'limp'` or `'animated'`, it kneels no more. @defaultValue 0 */
  knees: number
  /** Its head turns to the wound, then to where the shot came from: below 1, that share of the way
   *  there from where the page's look holds it (`lookAt`), else from the animation's.
   *  @defaultValue 1 */
  look: number
  /** Its arms: `'wound'`, the nearer free hand pressed on the wound — none for a wound on the
   *  back of its trunk —; `'brace'`, both held out at arm's length toward where it falls — the
   *  bullet's push while it is not yet moving — and down; `'windmill'`, circling; `'aim'`, kept
   *  on their aim (`aim`); `'none'`, the animation's. They come a reaction time after the bullet
   *  (`tuning.body.reaction`), in and out over a moment; a hand that holds a weapon, grips,
   *  reaches for a grab or is held by a joint the page made keeps to it, and falling they give
   *  way to the brace as the impact nears.
   *  @defaultValue "wound" */
  arms: RagdollShotArms
}

/** What a hand aims with (`Ragdoll.weapon`), its registered weapon: a simulated object the
 *  page jointed to the hand (`joint.fixed(ragdoll.part('hand', 1), object)`), and its line of
 *  fire in the object's own frame. */
export interface RagdollWeapon {
  /** The object held: a body of the simulation, jointed to the hand's part. Its contacts with
   *  the ragdoll's own parts are passed over. */
  object: Object3D
  /** Where its line of fire leaves it, in its frame, metres. @defaultValue [0, 0, 0] */
  muzzle?: XYZLike
  /** The way its line of fire goes, in its frame. @defaultValue [0, 0, 1] */
  direction?: XYZLike
  /** Where the other hand holds it, in its frame, metres — a rifle's fore-end —; left out, one
   *  hand alone holds it. */
  support?: XYZLike
}

/** How a ragdoll grabs (`Ragdoll.grab`). */
export interface RagdollGrabOptions {
  /** The body the point is on, which carries it: a simulated object. Left out, the point stays
   *  where it is in the world: the hand closes on the static scenery it touches there — a bar, a
   *  ledge —, or on the point itself in the open. The hand lays its end on what it reaches for —
   *  on the surface its way from the shoulder to the point meets, slowing onto it — and grips
   *  where its end touches it: anywhere on `object`; on the static scenery, within its hand's
   *  length, its end's radius and `tuning.grab.near` of the point. Gripping, its end passes into
   *  what it grips, closed around it. */
  object?: Object3D
  /** The hand that reaches: -1 the left, 1 the right, 0 both. @defaultValue 0 */
  hands?: -1 | 0 | 1
  /** The pull, newtons, past which a gripping hand lets go — as given while `tuning.grip.load` is
   *  0, the default; with a load set, less as the body's strength and the hand's endurance leave
   *  it —; 0 sets none: the hand holds what `tuning.grip` lets it (as made, whatever it grips). A
   *  grab on a free body heavier than the ragdoll hangs from it; only the acts that bear a load
   *  (`carry`, `pushPull`, `catchObject`, `carryBody`, `grabAndThrow`, `holdHands`) hold fast at
   *  any weight. From 0 to 5000. @defaultValue 0 */
  strength?: number
  /** How far the gripping arms bend to lift the body: at 0 each keeps the shape it gripped
   *  with and gives under the body's weight — it hangs at arm's length —; at 1 it brings the
   *  shoulder most of the way to the hand, a pull-up, its muscles `tuning.grab.hang` of the page's.
   *  @defaultValue 0 */
  pull?: number
}

/** How a ragdoll is asked an act (`Ragdoll.act`): each act reads the options its entry of
 *  `RAGDOLL_ACTS` takes (`takes`, `value`), and refuses another. */
export interface RagdollActOptions {
  /** How much of it: its share among the acts and reflexes at work. From 0 to 1.
   *  @defaultValue 1 */
  weight?: number
  /** The way it goes, in the world: any length but none, its direction alone read. */
  toward?: XYZLike
  /** The point it is about, in the world, metres — with `object`, where the object carries it
   *  from then on. */
  at?: XYZLike
  /** The object it is about, followed as it moves: its origin, or `at` on it — or another
   *  ragdoll's part (`ragdoll.part`), what an act with another body is about: the hand it takes, the
   *  body it carries or throws. */
  object?: Object3D | RagdollPartControl
  /** The part it is on, or its rank; left out, its chest. A pull's rope is tied where one is put
   *  on a limb: the wrist of a hand or a forearm, the ankle of a foot or a calf; on another part,
   *  its middle. */
  part?: RagdollPartControl | number
  /** Whether it is on that part's twin too, the same part of the other side: both wrists, both
   *  ankles. A part with no twin is on alone. @defaultValue false */
  twin?: boolean
  /** The side it is asked of: -1 the left, 1 the right, 0 both. @defaultValue 0 */
  side?: -1 | 0 | 1
  /** A way of its own, which wanders: instead of `toward`, `at` and `object`. */
  random?: boolean
  /** The act's own number, in its unit and bounds (`RAGDOLL_ACTS[name].value`): a speed in the
   *  body's legs a second, a share of its weight, seconds. Left out, its default. */
  value?: number
}

/** What `Ragdoll.perform` and `Ragdoll.show` are given for a behaviour of the catalogue
 *  (`RAGDOLL_BEHAVIOURS`): its params by name — a number, an option, a point of the world —, the
 *  `object` its scene holds for it (a weapon, what an anchor is on; another ragdoll's part for a
 *  row about another body), and, for a row that strikes the body (a hit, a shot), the point `at`
 *  it strikes, in the world, metres: the part nearest it there, as `hit` strikes. */
export type RagdollPerformParams = Readonly<
  Record<string, number | string | XYZLike | Object3D | RagdollPartControl | undefined>
> & {
  /** The behaviour's scene object: a weapon, what an anchor is on, or another ragdoll's part for a
   *  row about another body. */
  readonly object?: Object3D | RagdollPartControl
  /** For a row that strikes the body, the point it strikes, in the world, metres. */
  readonly at?: XYZLike
}

/** The world a row is staged in (`Ragdoll.show` given one): what of it the staging reads — the
 *  world itself (`createWorld`'s) is one. */
export interface RagdollStageWorld {
  /** Its physics (`world.physics`): what a scene's joint — a trampoline's spring — and its
   *  vehicle are added to and taken from, its gravity, m/s², and its water — a pool's, a pool of
   *  mud's —, set while the row's scene holds one and given back after. */
  readonly physics: {
    add(item: Joint | Vehicle): void
    remove(item: Joint | Vehicle): void
    readonly gravity: XYZLike
    water: WaterSpec | null
  }
  /** Runs `hook` after each frame with its seconds (`world.onFrame`); returns its remover: what a
   *  staging waits by, and what drives a platform that sets off or a car. */
  onFrame(hook: (frame: { readonly delta: number }) => void): () => void
  /** Asks a frame (`world.invalidate`): a staging keeps frames coming while it goes on, a body at
   *  rest included. */
  invalidate(): void
}

/** How a row is staged (`Ragdoll.show` given a world). */
export interface RagdollStageOptions {
  /** The staging's values (`RAGDOLL_STAGING`) by group then by name — its waits, its starts'
   *  amounts, the sizes of its scenery —, the others at their defaults. @defaultValue {} */
  readonly staging?: RagdollStagingPatch
  /** Makes the figure each other body of a row (`RagdollNeed` `'character'`) is made on: a node
   *  of the body's own skeleton — another placement of its model, as `scene.load` gives one, at
   *  once or once loaded —, in no scene and with no ragdoll, which the staging places, turns as the
   *  body's model stands and makes a ragdoll of with the body's asset. A row with other bodies is
   *  refused without it. */
  readonly another?: () => Object3D | Promise<Object3D>
  /** What each thing its scene builds is drawn with, by the need that asks it: a ledge's, a
   *  crate's, a car's, the water's surface (`'water'`), a pool's mud (`'mud'` — its bank is a
   *  `'ledge'`'s) —; a need left out, its default: a plain standard material, the water a
   *  translucent blue, the mud a dark brown. What is built casts its shadow but a surface.
   *  @defaultValue {} */
  readonly look?: Readonly<Partial<Record<RagdollNeed['kind'], Material>>>
  /** Aborting it stops a staging going on: what it built taken away, its promise rejected with
   *  the signal's reason. Once staged, it changes nothing: `dispose` takes the scene away. */
  readonly signal?: AbortSignal
}

/**
 * A row staged about a ragdoll (`Ragdoll.show` given a world): the scene its `needs` hold, built in
 * the body's own frame at its place — its front the way its hips face, its place where its model
 * stands — and sized by its measures (`Ragdoll.measures`) and the staging's values
 * (`RAGDOLL_STAGING`), in the scene its model is in; the body put on it — on its ledge, its stand,
 * in the air over its drop — and brought into the state its row starts from (`from`): on its feet,
 * lying at rest after a fall of its own, gripping, aiming, hanging by both hands — what it stood
 * on taken away once both grip —, carrying its object up, seated in its vehicle, or let go in the
 * air — tilted by turning its model, its run and its spin given by pushes on its parts, as a
 * showing's shove is given (`hit`) —; then what its scene starts: a platform setting off, the
 * water laid, the other bodies asked their act, the car driven.
 */
export interface RagdollStaged {
  /** The object the row is about: its crate, its thing within reach, its weapon, its car's body —
   *  what `show` is given as `object` unless the page gives one. */
  readonly object?: Object3D
  /** The part of the first other body its act is about (`RagdollNeed` `'character'`'s `about`). */
  readonly about?: RagdollPartControl
  /** The other bodies its scene holds, made with the body's asset. */
  readonly others: readonly Ragdoll[]
  /** What it built, by the need that asked it: a ladder's rungs, a crate and its stand, a bar. */
  readonly nodes: ReadonlyMap<RagdollNeed['kind'], readonly Object3D[]>
  /** The part the showing's blow struck (`show`'s return), once shown. */
  readonly part?: RagdollPartControl
  /** Takes its scene away: what it built, its joints and its vehicle, the other bodies, its water
   *  given back to what the world had, what drove its platform or its car stopped. The acts about
   *  its scene are let go of — the body's ride, its carry, its grips on a bar or an edge, its
   *  row's act about the scene's object —, and its model put back where the staging found it,
   *  unless moved since; the body is left otherwise as it is. */
  dispose(): void
}

/** The clips a ragdoll gets up by (`Ragdoll.getUpClips`), each played once from its first frame,
 *  which lies as the body does: from lying on its back, and from lying on its front. */
export interface RagdollGetUpClips {
  /** The clip it gets up by from lying on its back; none: by its own muscles. */
  faceUp?: Clip
  /** The clip it gets up by from lying on its front; none: by its own muscles. */
  faceDown?: Clip
}

/** The colours of a ragdoll's guides. */
export interface RagdollHelperColours {
  /** The capsules, orange by default. @defaultValue "#ff8800" */
  capsule?: ColorInput
  /** The joints' cones, sky blue by default. @defaultValue "#00ccff" */
  joint?: ColorInput
  /** The capsule or cone shown selected (`RagdollGuides.select`). @defaultValue "#18a0fb" */
  selected?: ColorInput
  /** The capsule or cone under the pointer (`RagdollGuides.hover`), not selected: the yellow of a
   *  hovered handle by default. @defaultValue "#ffff00" */
  hovered?: ColorInput
}

/** What a ragdoll's guides are made of: a part's capsule — its body —, or the cone of its joint to
 *  its parent part — its constraint. */
export type RagdollPickKind = 'capsule' | 'cone'

/** A part of a ragdoll's guides a ray met (`RagdollGuides.pick`), or the one shown selected or
 *  hovered. */
export interface RagdollPick {
  /** The part's rank in the asset. */
  readonly part: number
  /** Its capsule, or its joint's cone. */
  readonly kind: RagdollPickKind
  /** How far along the ray it was met, metres. */
  readonly distance: number
}

/** A ragdoll's guides (`helper.ragdoll`): the group the page adds to its scene, placed at each
 *  `update()` where the parts stand, picked and lit as the Physics Asset editor's are. */
export type RagdollGuides = Group & {
  /** Places each capsule and cone where its part stands now; a ragdoll's guides made again first
   *  when its asset changed (`setAsset`), its selection and hover kept where their parts are. */
  update(): void
  /** The capsule or cone `ray` (world) meets first — each capsule met exactly, a cone by its drawn
   *  surface, open at its base, a hidden one passed by —; `null` for none, and until the ragdoll family has arrived. */
  pick(ray: Ray): RagdollPick | null
  /** Shows `pick`'s capsule or cone selected (`colours.selected`), the one before given its colour
   *  back; `null` selects none. */
  select(pick: Pick<RagdollPick, 'part' | 'kind'> | null): void
  /** Shows `pick`'s capsule or cone under the pointer (`colours.hovered`) unless it is the one
   *  selected; `null` hovers none. */
  hover(pick: Pick<RagdollPick, 'part' | 'kind'> | null): void
}

/** How a ragdoll is made (`ragdoll.make(root, asset, options)`, `model.ragdoll(asset, options)`). */
export interface RagdollOptions {
  /** What its parts are to the other bodies and the scene queries; the `Ragdoll` profile by
   *  default: the physics body channel, the avatar and the visibility channel ignored. @defaultValue {"profile": "Ragdoll"} */
  collision?: CollisionOptions
}

/** A part's own pose (`RagdollPartControl.pose`): its turns about its joint's own axes
 *  (`RagdollJoint`), radians, each from -π to π, none left out — one swing about the plane axis and
 *  the normal, then the twist, as its joint's limits are read. */
export interface RagdollJointPose {
  /** About its joint's `planeAxis` — the turn `planeHalfCone` bounds —: the way a compiled asset's
   *  part flexes, an elbow, a hip and a spine forward, a knee back. @defaultValue 0 */
  plane?: number
  /** About its joint's normal, `twistAxis × planeAxis` — the turn `normalHalfCone` bounds —: its
   *  twist axis toward `planeAxis`. @defaultValue 0 */
  normal?: number
  /** About its joint's `twistAxis`, along the part — from `twistMin` to `twistMax`. @defaultValue 0 */
  twist?: number
}

/** One part of a ragdoll: what drives it and how much of it is drawn, and where it stands. */
export interface RagdollPartControl {
  /** Its rank in `ragdoll.parts` and the asset's. */
  readonly index: number
  /** The rank of the bone it moves (`ModelBone.index`, `Skeleton.ranks`). */
  readonly bone: number
  /** What it is in the body: its part's role, as the asset's check took it. */
  readonly role: RagdollRole
  /** Its part's side: -1 on the body's left, 1 on its right, 0 on its middle. */
  readonly side: -1 | 0 | 1
  /** Its muscle in `'active'`: its joint's motor toward the animated pose — 1 holds its limb out
   *  against three times its weight —, and its share of the ragdoll's `hold`; 0 lets it hang.
   *  From 0 to 4. @defaultValue 1 */
  strength: number
  /** How much of its simulation is drawn, from 0 (the animation alone, exactly) to 1 (its body
   *  alone). In `'active'`, a part of blend 0 is moved by the animation, kinematic, and holds its
   *  children, which alone react to a hit. @defaultValue 1 */
  blend: number
  /** Its own pose: its joint turned so much more than its animation turns it — the animation its
   *  muscles, its hold, its balance and its acts then take, every part hanging from it carried
   *  along —; `null` gives it back. Standing, the balance holds it on every part it takes from the
   *  animation — trunk, head, arms, a leg off the ground —, and a leg that carries the body yields
   *  it to its plant: its sole stays where it stands, its hip and knee reaching it, its knee
   *  bending the way the posed leg bends — how far, its plant decides. Its joint's limits hold what it adds,
   *  never a knee bent backward; it turns there no faster than `tuning.pose.speed`. A simulated part's: one the animation
   *  moves (`'animated'`, a blend of 0) takes none. Kept over `setAsset`, written to the
   *  simulation only when it changes. Read, a copy of what was set. Throws `RangeError` for the
   *  root part, which no joint holds, or a turn not a number from -π to π. @defaultValue null */
  pose: RagdollJointPose | null
  /** Where its body stands in the world now, at the frame's time — the animation's place for an
   *  `'animated'` ragdoll —: its bone's frame without its scale. Read only, rewritten each frame.
   */
  readonly position: Readonly<Vector3>
  /** How its body is turned in the world now, at the frame's time — the animation's turn for an
   *  `'animated'` ragdoll, a part torn off's own body's in every mode —. Read only, rewritten each
   *  frame. */
  readonly quaternion: Readonly<Quaternion>
  /** Whether its joint to its parent is broken, as the simulation last told (`tuning.fracture`,
   *  `is('broken')`): it turns past its limits and hangs loose, with all below it, until
   *  `fracture.strength` is set to 0. A part past the 32nd tells none. */
  readonly broken: boolean
  /** Whether it is torn off its body for good, it or a part it hangs from, as the simulation last
   *  told (`tuning.tear`, `is('torn')`, `on('torn')`): a free body of its own mass, drawn where it
   *  went, which no law nor act of its ragdoll reads — its arm, its leg, its head lost to them —
   *  until its ragdoll is made again. A part past the 32nd tells none. */
  readonly torn: boolean
  /** What its body is to the other bodies and the scene queries, over its ragdoll's
   *  (`Ragdoll.collision`) — a limb that passes through what the body meets —; `null`, its
   *  ragdoll's. Set, from the next step; an `EngineError` for a profile, a channel or a response
   *  that does not exist, nothing changed. @defaultValue null */
  collision: CollisionOptions | null
  /** Its body's id in the simulation while its ragdoll is made there, else -1: what a joint
   *  connects (`joint.fixed(part, object)`). */
  readonly _engine: number
}

declare module '../../../../sdk-core/src/physics/objectPhysics.ts' {
  interface ContactEvent {
    /** The ragdoll's part the contact met, when the object touched is a ragdoll's (`other` its
     *  model): what `ragdoll.hit` and `ragdoll.shot` take, as a scene query's hit names it. */
    part?: RagdollPartControl
  }
}

/**
 * A skeleton's ragdoll: one capsule body a part (`RagdollAsset`), one swing-twist joint between a
 * part and its parent, in the world's physics while its root is in a world whose physics runs.
 * Its bones are posed through their own nodes, as a clip poses them: a clip keeps playing under
 * it, and what it draws is the clip's pose blended with the simulation, part by part; every
 * skinned mesh they bend follows on the GPU.
 */
export interface Ragdoll {
  /** The node it was made on: a compiled model, or the root of skinned meshes
   *  (`ragdoll.make`). Its contacts and the scene queries name it. */
  readonly model: Object3D
  /** The parts it is made of (`setAsset` swaps them), bound to its skeleton: each one's `bone` the
   *  rank there of the bone it names (`boneName`), or the one it gave. A copy of the asset it was
   *  given, frozen whole: a change to that one changes nothing of it. */
  readonly asset: RagdollAsset
  /** `'animated'`: kinematic, its parts follow the animation and push what they meet; `'active'`:
   *  driven toward the animation by its muscles and its `hold`, it reacts to hits and still looks
   *  animated; `'limp'`: a plain ragdoll. Set `'animated'` from another, it is back on the
   *  animation at once — its bodies put on the animated pose, still, its bones the animation's,
   *  neither fallen nor settled, a paused world's included —, as the Physics Asset editor's
   *  simulation stops (`recover` eases it back instead). Set during a `recover` or a get-up, any
   *  mode ends it at once. @defaultValue "animated" */
  mode: RagdollMode
  /** Every part's muscle at once, a multiple of each one's `strength`. From 0 to 4. @defaultValue 1 */
  strength: number
  /** In `'active'`, how firmly its parts are held at the animation's place in the world: 1 stands
   *  as animated; 0 leaves the muscles alone, which keep
   *  its shape but not its balance. Its `balance` reflex on, they are held about its own centre of
   *  mass instead, its feet carrying it. From 0 to 1. @defaultValue 1 */
  hold: number
  /** Its reflexes, live: `ragdoll.reflexes.balance = 0.5`; set whole, the fields given replace
   *  theirs (`ragdoll.reflexes = { getUp: 0 }`). Each from 0 to 1, a `RangeError` past it. */
  get reflexes(): RagdollReflexes
  set reflexes(values: Partial<RagdollReflexes>)
  /** Its damping, live: `ragdoll.damping.tumble = 2`; set whole, the fields given replace theirs.
   *  A `RangeError` past a bound. */
  get damping(): RagdollDamping
  set damping(values: Partial<RagdollDamping>)
  /** What fits its behaviours to its body (`RAGDOLL_TUNING`, its per-character
   *  parameters), each value in its unit — a length in its own legs, arms or heights
   *  (`measures`) —: the defaults, its asset's `tuning` over them, then what the page set, read
   *  only. Set, the values given replace theirs, kept over an asset swapped
   *  (`ragdoll.tuning = { teeter: { drop: 0.6 } }`); a `RangeError` for a behaviour or a value the
   *  table lacks, or a value past its bounds, none set. */
  get tuning(): RagdollTuning
  set tuning(patch: RagdollTuningPatch)
  /** Forgets every value the page set of its tuning: the defaults and its asset's `tuning` over
   *  them again, written at the next frame; nothing to forget, nothing is sent. */
  resetTuning(): void
  /** Sets every reflex back to its default (`RAGDOLL_REFLEXES`) — what a showing's row set
   *  (`show`) undone —, written at the next frame; all at theirs already, nothing is sent. */
  resetReflexes(): void
  /** Sets its damping back to its defaults (`RAGDOLL_DAMPING`), written at the next frame; all
   *  at theirs already, nothing is sent. */
  resetDamping(): void
  /** What its parts are to the other bodies and the scene queries, while it lives — made with
   *  `RagdollOptions.collision` —: set, every part not given its own (`RagdollPartControl.collision`)
   *  collides so from the next step, what it now passes through or lay on it woken; set as it stands, nothing is
   *  sent. An `EngineError` for a profile, a channel or a response that does not exist, nothing
   *  changed. Read, what was set. @defaultValue {"profile": "Ragdoll"} */
  collision: CollisionOptions
  /** Whether its parts meet each other — each but its parent and those it overlaps at rest, as it
   *  is made (`partsApart`) —; `false`, none of them does: a body folded, carried or crowded
   *  through itself. Either way, a part torn off is a body of its own: it meets every part it no
   *  longer hangs from — the body lies on its own lost limb —, and the body's own casts (its
   *  ground, a grab) meet it. @defaultValue true */
  selfCollision: boolean
  /** The pairs of its parts that never meet each other: with `selfCollision`, each part and its
   *  parent and each two whose capsules touch or overlap at rest — what its make keeps apart, as a
   *  physics asset keeps its jointed and overlapping bodies apart —; without, every pair; but a
   *  pair of a part torn off and one it left (`torn`), which meet. Read from its asset on its
   *  skeleton at rest, made or not, and its tears; a new list each read. A part meeting another
   *  part of the same body is told to no listener: no contact event names both sides of one body. */
  readonly partsApart: readonly (readonly [RagdollPartControl, RagdollPartControl])[]
  /** The object types (`CollisionChannel`, by name or number) of the moving bodies whose blows its
   *  stagger answers as hits — a thrown crate, a car (`tuning.bump`), each told (`on('struck')`)
   *  —; `null`, every moving body's; `[]`, none: no moving body's blow counts, its parts still
   *  colliding as `collision` says. A static body's never is. Read, what was set.
   *  @defaultValue null */
  struckBy: readonly (CollisionChannel | number)[] | null
  /** Its body's own measures at rest, metres: what its tuning's lengths are counted in, and where
   *  its soles stand from its root part (`stand` under it, `toe` ahead of it) — what a page stages a
   *  scene by about it —, measured each time it is made, at its root's scale then. */
  readonly measures: RagdollBodyMeasures
  /** The clips its get-up plays, by the side it lies on; `null`, or a side without one, gets up
   *  by its own muscles, no clip (`act('rise')`) — a body with two arms —: what to set to ask for
   *  that. @defaultValue null */
  getUpClips: RagdollGetUpClips | null
  /** Its parts, by rank: made again by `setAsset`. A part held from before is still its bone's
   *  part while its rank holds it — the very one, framed each frame, its role and side the new
   *  asset's —; else any use of it throws `RangeError`, and a joint on it holds no body. */
  readonly parts: readonly RagdollPartControl[]
  /** The part of rank `index`, or the first of `role` on `side` (any side when left out); throws
   *  `RangeError` for none. */
  part(index: number): RagdollPartControl
  part(role: RagdollRole, side?: -1 | 0 | 1): RagdollPartControl
  /** `part` and every part that hangs from it, it first. */
  below(part: number | RagdollPartControl, includeSelf?: boolean): RagdollPartControl[]
  /** Pushes the part nearest `point` (world) — or `part`, named — by `impulse` (N·s, world) at
   *  that point; returns that part. A part moved by the animation takes none: an `'animated'` ragdoll is set `'active'` or
   *  `'limp'` first — in the same frame too: the push lands once its bodies are simulated, as it
   *  does on a ragdoll not made yet, which keeps the last 16 it is given —; one let go by the level
   *  of detail (`demoted`) takes none. Throws `RangeError` for a point or an impulse not finite,
   *  or a part not its own.
   *  @param point - Where it strikes, in the world, metres.
   *  @param impulse - Its push, N·s, in the world.
   *  @param part - The part struck, or its rank; left out, the one nearest `point`.
   *  @returns The part struck. */
  hit(point: XYZLike, impulse: XYZLike, part?: RagdollPartControl | number): RagdollPartControl
  /** A bullet: pushes the part nearest `point` (world) — or `part`, one of its own, wherever the
   *  point is nearest — by `impulse` (N·s, world) there, as `hit` does, and the body reacts as a
   *  shot one — `reactions`, the fields given replacing the
   *  defaults (`RagdollShotReactions`) —; returns that part. Asked before the ragdoll is made, or
   *  in the frame its mode changes — the very frame of the `fall()` that lets it go —, it lands
   *  once its bodies are simulated, the last 16 asked before it is made; one `'animated'`, or let
   *  go by the level of detail (`demoted`), takes none. Dropped to its knees (`knees`), it stays
   *  `'active'` a moment (`is('kneeling')`), then goes limp and falls on; its get-up then raises
   *  it as after any fall. Throws `RangeError` for a point or an impulse not finite, a reaction past
   *  0 to 1 or none of a shot's, arms none of its modes, or a part not its own.
   *  @param point - Where the bullet strikes, in the world, metres.
   *  @param impulse - Its push, N·s, in the world.
   *  @param reactions - How the body reacts; left out, the defaults.
   *  @param part - The part struck, or its rank; left out, the one nearest `point`.
   *  @returns The part struck. */
  shot(
    point: XYZLike,
    impulse: XYZLike,
    reactions?: Partial<RagdollShotReactions>,
    part?: RagdollPartControl | number,
  ): RagdollPartControl
  /** Turns its head toward `point` (world) as a neck turns it — aside at most `tuning.look.most`,
   *  up or down `tuning.look.pitch` of that, a point within `tuning.look.behind` of straight
   *  behind keeping the side it turned to —, as far as its neck's limits let it, until `null`:
   *  its head look. An `'active'` ragdoll's; called again as the point moves, each frame
   *  if need be: a call makes nothing, and one asking the point it has changes nothing. Throws
   *  `RangeError` for a point not finite.
   *  @param point - Where it looks, in the world, metres; `null` gives its head back to the
   *  animation. */
  lookAt(point: XYZLike | null): void
  /** What the hand on `side` aims with (`RagdollWeapon`), `null` for nothing: its
   *  registered weapon and weapon mode — one hand, both hands on one (`support`), one in each,
   *  each arm aiming its own (`aim`). Until its object's body is simulated, the hand waits for it;
   *  given what the hand holds already, nothing changes. Throws `RangeError` for a side that is
   *  not -1 or 1, a number not finite, or a direction of no length.
   *  @param side - The hand: -1 the left, 1 the right.
   *  @param weapon - What it holds and its line of fire; `null`: a bare hand. */
  weapon(side: -1 | 1, weapon: RagdollWeapon | null): void
  /** Points the arm on `side` — both for 0, the default — at `point` (world), until `null`, each
   *  arm at its own point (`aim(p, -1)` then `aim(q, 1)`): its weapon's line of fire through the
   *  point, the other hand on its support; a bare arm points its hand, sweeping there at
   *  `tuning.aim.speed`, up to it and slowing over `tuning.aim.rise`. A point nearer than the
   *  hand draws it in, and the arm turns no further round than a shoulder points: never behind
   *  the back. An `'active'` ragdoll's; called again as the point moves, each frame if need be: a
   *  call makes nothing, and one asking the point an arm has changes nothing; a side with no arm
   *  takes none. Throws `RangeError` for a side none of -1, 0 and 1, or a point not finite.
   *  @param point - What it aims at, in the world, metres; `null` lets the arm go.
   *  @param side - The arm: -1 the left, 1 the right, 0 both. */
  aim(point: XYZLike | null, side?: -1 | 0 | 1): void
  /** Reaches for `point` (world) with its hands and grips it once one touches: held there by a
   *  joint until `release`, or until pulled past `strength` or what the hand holds
   *  (`tuning.grip`: as made, whatever it grips, never tiring; with `grip.load` set, less as its
   *  body's strength and its endurance leave it) (`'grabbed'`, `'released'`) — asked again then,
   *  the hand reaches for it anew. A free body heavier than the ragdoll it grips, it hangs from. Each hand has its own grip: one call a hand
   *  reaches for two points, and a call asking what a hand grips already changes nothing — on an
   *  object, a point within a micrometre of its grip in the object's frame, so a page may name
   *  each frame where the object carries it —; a gripping hand asked anew on what it grips,
   *  within `tuning.grab.near` of its grip, keeps it, the strength and pull asked taken. A point
   *  deeper inside a body than its hand's length and `tuning.grab.near` is never gripped. An
   *  `'active'` or `'limp'` ragdoll's: a falling one catches a
   *  ledge and hangs, its free arm neither braced nor circling. On an object, the point is
   *  carried by it, and the reach waits for its body to be simulated — again for a body made
   *  again —: a free body, held by no joint of the page's, is gripped fast whatever it weighs, its
   *  turn in the hand kept, carried and weighed in the balance as far as the arms' strength bears
   *  it; the world, a static or animated body, or one a page's joint holds, by a point the hand
   *  turns about. A
   *  side with no arm takes none, and a ragdoll moved at once to another place lets go and
   *  reaches again. Throws `RangeError` for a point not finite or an option past its bound.
   *  @param point - What it reaches for, in the world, metres.
   *  @param options - The object it is on, the hands, the grip's strength and pull. */
  grab(point: XYZLike, options?: RagdollGrabOptions): void
  /** Lets go of what the hand on `side` grips or reaches for — both for 0, the default. Throws
   *  `RangeError` for a side none of -1, 0 and 1.
   *  @param side - The hand: -1 the left, 1 the right, 0 both. */
  release(side?: -1 | 0 | 1): void
  /** Whether a hand grips (`'grabbed'`), until the last lets go (`'released'`). */
  readonly gripping: boolean
  /** Asks the act `name` (`RAGDOLL_ACTS`: a lean, a crouch, a curl, a shiver, a pull on a part, a
   *  blast…), or lets go of it (`null`): a body's doing beyond its reflexes, several at once, each
   *  by its `weight` and eased in and out. One that lasts is held until let go of — asked again as
   *  it stands, nothing changes: a page may ask it each frame, its point or its object moved —;
   *  one over by itself (`lasts: 'once'`: a flinch, a blast) starts anew each time it is asked.
   *  An `'active'` ragdoll's; a `'limp'` one takes what asks no balance of it — its poses: it
   *  curls up or crawls where it lies, trembles, floats, is pushed, pulled or blown —, as it takes
   *  its fall's reflexes. Asked before it is made, it starts with its bodies, and one held is kept
   *  over `setAsset`. On an `object`, it follows the object; one about that object's body itself
   *  (`'object'`, `'ragdoll'` among its takes: what it carries, pushes, catches, rides or is
   *  strapped to, another's hand) waits for that body to be simulated. A rise (`'rise'`) is its
   *  get-up's own: let go of once it stands, its model set where it stands, `'gotUp'` told. Throws
   *  `RangeError` for a name `RAGDOLL_ACTS` lacks, an option the act does not take, one past its
   *  bounds, a side none of -1, 0 and 1, a part not one of its own, a point or a way not finite,
   *  none of what the act cannot do without, or a node or a part of its own for an act about
   *  another ragdoll, the ragdoll left as it was.
   *  @param name - One of `RAGDOLL_ACTS`.
   *  @param options - What the act is about; `null` lets go of it. */
  act(name: RagdollActName, options?: RagdollActOptions | null): void
  /** Whether the act `name` is held: asked, and neither let go of nor over by itself — false for
   *  one over by itself once it is written; `is('acting')` tells any act at work. Throws
   *  `RangeError` for a name `RAGDOLL_ACTS` lacks.
   *  @param name - One of `RAGDOLL_ACTS`. */
  acting(name: RagdollActName): boolean
  /** Lets go: `'limp'`, its muscles slack, every part drawn as its blend asks — but for its fall's
   *  reflexes (`brace`, `protectHead`, `writhe`, `windmill`, `overWall`), which set to 0 leave a
   *  plain ragdoll. It stays down: only an `'active'` one gets up. */
  fall(): void
  /** Back to the animation over `seconds` (`'animated'`): the pose drawn now blends into the
   *  animation's, eased, and is the animation's exactly at the end. Where the model stands: a page
   *  getting up where the body lies moves its model there first (`parts[0].position`).
   *  @defaultValue 0.5 */
  recover(seconds?: number): void
  /** Whether it has fallen (`'fallen'`): its root dropped below half its height, or come to lie
   *  after a fall — across a wall or a rail as on the ground —, until it stands within a quarter of
   *  its height again, no longer lying, or is `'animated'`. */
  readonly fallen: boolean
  /** Whether every part rests (`'settled'`), until one moves again or it gets up: asked what may
   *  wake it since — its drive, an act, a reach, a strike —, it is not, until the simulation
   *  answers. */
  readonly settled: boolean
  /** Whether it is in `state` (`RAGDOLL_STATES`) as the simulation last told: `'standing'` — on
   *  its feet: neither `'limp'`, fallen, its balance lost, on its knees, carried, seated nor
   *  hanging —, `'animated'` — the animation's alone: its mode `'animated'` and no
   *  `recover` still blending —, or one its reflexes tell, as `'stumbling'`, `'teetering'`,
   *  `'braced'`, `'kneeling'`, `'overWall'`, `'faceDown'`, `'gripping'` — `'gripLeft'`,
   *  `'gripRight'` each hand's own grip —, `'settled'` (as `settled`), `'carried'` while
   *  `act('carried')` bears it, or its acts: `'acting'` while one is at work, `'floating'` with
   *  no weight, `'hanging'` off its feet — lifted, by its grips, held by a belt's straps, letting
   *  itself down into a seat —, `'pulled'` while a rope of a `yank`, a `drag` or
   *  a `lift` holds a part of it — a yank's until its time is over, another's until the act is let
   *  go —, `'broken'` while a joint of it is (`tuning.fracture`: forced past its limits harder
   *  than `strength` lets it stand, it turns loose past them and all below it hangs limp, until
   *  `strength` is set to 0), `'passive'` for a body with nothing to stand on — no thigh and calf
   *  on a side: a quadruped, a bird, a tail —, which never balances nor gets up, each reflex and
   *  act driving the parts it has: a look its head, an aim or a grab its arms; `'seated'` while
   *  `act('ride')` has its pelvis in its seat — never fallen then, nor standing —, `'torn'` once a
   *  part of it is torn off (`tuning.tear`, `RagdollPartControl.torn`). What a behaviour of the catalogue ends in (`ends`). Throws `RangeError` for a state none
   *  of `RAGDOLL_STATES`.
   *  @param state - One of `RAGDOLL_STATES`. */
  is(state: RagdollState): boolean
  /** Starts the behaviour `id` of the catalogue (`RAGDOLL_BEHAVIOURS`) by its trigger — a
   *  reflex's weight, a shot with one reaction, a call, a setting, an act (`act`), a group of its
   *  tuning —, each of its params at the
   *  row's default unless given: a push counted in the body's legs a second, a point by the body
   *  where none of the world is given, so a row does the same on any body; its hit or shot strikes
   *  the part of its role, on its capsule's side the push comes from, and its joints' limits are
   *  scaled from the asset the page last gave (`setAsset`), however often, and set with its soft
   *  limits on its joints in place — its bodies and their motion, its grips and the hits asked
   *  kept, on a live character; a body at rest stays at rest, the
   *  limits holding once it wakes; asked again as they stand, nothing is sent.
   *  A row that strikes the body (a hit, a shot) given a point (`params.at`) strikes the part
   *  nearest it there, as `hit` does. A row of a group of its tuning sets the values given and
   *  those the row sets of its own (a person's), the others left as the asset and the page hold
   *  them; a row that sets its tuning, its reflexes or its damping leaves them set (`resetTuning`,
   *  `resetReflexes`, `resetDamping`); a row of a held act is not stopped at its `within`:
   *  `act(name, null)` ends it. Returns the part its blow strikes, for a row that strikes the body.
   *  Throws `RangeError` for an id the catalogue lacks, a param the row lacks, one past its
   *  bounds, or the row a joint of the world's makes (`'attach'`:
   *  `joint.fixed(ragdoll.part('hand', 1), object)`), the ragdoll left as it was.
   *  @param id - A row's id, as `'catchStep'`.
   *  @param params - Its params by name, and the `object` its scene holds for it. */
  perform(id: RagdollBehaviourId, params?: RagdollPerformParams): RagdollPartControl | undefined
  /** Plays the behaviour `id` on the body as it stands — what a gallery or an editor's preview
   *  plays once it has staged the row: the reflexes its row sets, its trigger as `perform` starts
   *  it, then what its row does to the body (`stimulus`: a shove on its trunk — a tip, one sized
   *  to carry its weight a set way past its soles —, a hit on a part, its `object` thrown at its
   *  chest) — or `stimulus`, given in its place: another way, a harder shove, none. The state the
   *  row starts from (`from`) and the scene it needs (`needs`) are the caller's to stage first —
   *  given a world, `show` stages them itself —: `show` plays from the frame the body is in them.
   *  Returns the part its trigger's blow strikes, else its stimulus's hit or bullet's. Throws as
   *  `perform` does, and for a stimulus none of `RAGDOLL_STIMULI`, a way none of `RAGDOLL_WAYS`, a
   *  number not finite or below 0 — a throw's none —, a role the body lacks, a throw with no
   *  `object` the world simulates, or a tip on a body with no foot or calf under its centre of
   *  mass, the ragdoll left as it was.
   *  @param id - A row's id.
   *  @param params - As `perform`'s.
   *  @param stimulus - What is done to the body, in place of the row's. */
  show(
    id: RagdollBehaviourId,
    params?: RagdollPerformParams,
    stimulus?: RagdollStimulus,
  ): RagdollPartControl | undefined
  /** Stages the behaviour `id` about the body in `world` first (`RagdollStaged`: its scene, the
   *  state it starts from), then shows it as above, its `object` the staging's unless `params`
   *  gives one, a tip and a throw sized for `world`'s gravity and a throw aimed as the staging's
   *  `start.throwAt` — given no world, the engine's gravity and that value's default —; its code
   *  fetched on first use — a page that stages nothing downloads none of it,
   *  and nothing runs a frame once the staging is over but what drives its scene. Resolves once
   *  shown, with what the staging built and the part struck; rejects with a `RangeError` for an id
   *  the catalogue lacks, a staging value past its bounds (`RAGDOLL_STAGING`), a model in no scene,
   *  a row with other bodies given no `another`, a creature's row (`'creature'`) on a body with no
   *  fore or hind legs, a start the body did not reach within its wait — its scene taken away —, or
   *  as `show` throws; with `options.signal`'s reason once aborted, its scene taken away.
   *  @param id - A row's id.
   *  @param params - As `perform`'s.
   *  @param stimulus - What is done to the body, in place of the row's.
   *  @param world - The world the body is in.
   *  @param options - The staging's values, the maker of other bodies, what its scene is drawn
   *  with, and the signal that stops it. */
  show(
    id: RagdollBehaviourId,
    params: RagdollPerformParams | undefined,
    stimulus: RagdollStimulus | undefined,
    world: RagdollStageWorld,
    options?: RagdollStageOptions,
  ): Promise<RagdollStaged>
  /** Whether the physics' level of detail let it go (`world.budget.physics.ragdolls`, beyond
   *  `world.physics.simulationRange`): an `'active'` one is then moved by the animation, a
   *  `'limp'` one lies still, asleep, until it is among the nearest again. */
  readonly demoted: boolean
  /** Hears a part torn off (`tuning.tear`), told the part; returns what stops it. */
  on(event: 'torn', listener: (part: RagdollPartControl) => void): () => void
  /** Hears each blow of a moving body its reflexes answer — a body of a type it is struck by
   *  (`struckBy`), hard enough to count (`tuning.bump`, `tuning.stagger.struck`): a crate thrown,
   *  a cart —, told the part struck and what struck it, as a contact names it (`null` once it left
   *  the scene); a touch too light, a static body, a page's `hit` or a shot is none. While none
   *  listens, the physics writes none of them. Returns what stops it. */
  on(event: 'struck', listener: (part: RagdollPartControl, by: Object3D | null) => void): () => void
  /** Hears `event`; returns what stops it. */
  on(event: RagdollEvent, listener: () => void): () => void
  /** Swaps its whole asset and makes it again where it stands — the Physics Asset editor's live
   *  edit, one call an undoable edit: its bodies and joints made again, each part on a bone a part
   *  moved before keeping that part's frame, strength, blend and pose, a part on another bone hanging
   *  from the part above it as the animation holds it, and its mode, strength and hold kept. In
   *  motion — in mid-fall —, it goes on as it moved: each part at its body's speed and spin (one on
   *  another bone as its parent there), its reflexes' phase and status kept, nothing told again.
   *  Throws `RangeError` as `ragdoll.make` does, the ragdoll left as it was. */
  setAsset(asset: RagdollAsset): void
  /** Leaves the physics, its bones given back to the animation; it is never made again. Its root
   *  destroyed, it is disposed with it. */
  dispose(): void
}
