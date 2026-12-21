/**
 * The job's per-object settings — whether an object streams on the main grid, whether a skinned
 * object is an instanced one playing a baked clip, the distances an object is drawn at —, their
 * field, flag, keys and defaults, printed into the compiler's Rust like the rest of
 * `compilerAbi.ts` (`objectOptions.ts` reads them).
 */
import { HLOD_INCLUDE_MARK, HLOD_INSTANCE_MARK, type HlodWireMatch } from './hlodAbi.ts'
import { nonNegativeSetting, prioritySetting, rulesOf } from './settingRules.ts'
import { MARKED_DEPTH_STENCIL_VALUE_RULE } from './markedDepthAbi.ts'

/** The job field setting each object's settings (`resolveObjectSettings`): the settings of
 *  `OBJECT_SETTINGS` for every object of the scene, and under `OBJECT_SETTINGS_OBJECTS` the rules
 *  `{ match, …settings }` that set them for the objects a match names — as `meshBuild` names its
 *  objects. For each setting of an object, the first that names it wins: the first rule matching
 *  it, then the scene's setting, then its own node's glTF `extras` under the setting's name, then
 *  its default. The command line's `--object-settings=` flag holds it as JSON. A job leaving it out
 *  keeps its cache key. */
export const OBJECT_SETTINGS_FIELD = 'objectSettings'
/** The command line's flag setting each object's settings, its JSON after the `=`. */
export const OBJECT_SETTINGS_OPTION = '--object-settings='
/** The key of `objectSettings` holding its rules by object, in order. */
export const OBJECT_SETTINGS_OBJECTS = 'objects'
/** Whether an object streams on the partition's main grid — drawn while the view lies within the
 *  grid's loading range of its cell — (`true`, the default for every object), or is
 *  loaded with the scene and always drawn (`false`). An animated object streams too, and no HLOD
 *  stands for it past its cell's range. */
export const SPATIALLY_LOADED_SETTING = 'spatiallyLoaded'
/** Whether a skinned object is an instanced skinned object playing a clip baked into the scene's
 *  animation banks on the GPU (`SkinnedInstanceSettings`): `true` every default, `false` (the
 *  default) a skinned object its host's clips move, or the settings naming its clip and how it
 *  plays (`SKINNED_INSTANCE_SETTINGS`). */
export const SKINNED_INSTANCE_SETTING = 'skinnedInstance'
/** The distances an object is drawn at, in the scene's units (`DRAW_DISTANCE_SETTINGS`): `false`
 *  (the default) none, it is drawn at every distance, or its `min` and `max`. The cut culls an
 *  object outside them, its bounds' sphere's nearest point from the eye under the farthest and its
 *  farthest point over the nearest (`cutDistanceCullToSphereEdge`), or, for an object that names
 *  `perInstance`, its bounds' centre (`cutDrawDistanceCulling`, `cutOptions.ts`). */
export const DRAW_DISTANCE_SETTING = 'drawDistance'
/** The streaming grid an object streams on, by its name (`partitionGrids`, `partitionAbi.ts`): the
 *  first grid when it names none or a grid the job does not hold. An
 *  object attached under another streams on the grid of the topmost object above it. */
export const RUNTIME_GRID_SETTING = 'runtimeGrid'
/** Whether an object is a far-field object — drawn by a view's primed depth, the small coarse draw
 *  its pyramid is built from before its cut (`hizPrime`): `true`, or `false` (the default). */
export const FAR_FIELD_SETTING = 'farField'
/** Whether an object may enter an HLOD layer at all (`HLOD_INCLUDE_MARK`): `true` (the default),
 *  or `false`, which takes it out of every layer whatever a mark, a rule or the default gives it.
 *  Named here, it needs no mark on the node, which a source other than glTF cannot carry. */
export const HLOD_INCLUDE_SETTING = HLOD_INCLUDE_MARK
/** Whether an object stands as itself in every HLOD actor its chain builds (`HLOD_INSTANCE_MARK`):
 *  `true`, or `false` (the default). */
export const HLOD_INSTANCE_SETTING = HLOD_INSTANCE_MARK
/** The settings an object may name, `objectSettings` and each of its rules. */
export const OBJECT_SETTINGS = [
  SPATIALLY_LOADED_SETTING,
  SKINNED_INSTANCE_SETTING,
  DRAW_DISTANCE_SETTING,
  RUNTIME_GRID_SETTING,
  FAR_FIELD_SETTING,
  HLOD_INCLUDE_SETTING,
  HLOD_INSTANCE_SETTING,
] as const
/** The keys of a draw distance: `min`, the distance under which the object is not drawn, and
 *  `max`, the distance past which it is not drawn — 0, the default, no farthest distance —, and
 *  `perInstance`, whether the object is one instance of an instanced mesh, tested at its centre
 *  and drawn only where its farthest distance is above 0 (`false`, the default, an object of its
 *  own: a `min` alone is a distance). */
export const DRAW_DISTANCE_SETTINGS = ['min', 'max', 'perInstance'] as const
/** An object with a draw distance is drawn from the eye on unless its `min` says otherwise. */
export const DEFAULT_DRAW_DISTANCE_MIN = 0
/** An object has no farthest draw distance unless its `max` names one. */
export const DEFAULT_DRAW_DISTANCE_MAX = 0
/** An object's draw distance is that of an object of its own unless it says it is one instance of
 *  an instanced mesh. */
export const DEFAULT_DRAW_DISTANCE_PER_INSTANCE = false
/** The settings of an instanced skinned object: `clip`, the animation it plays — its rank in the
 *  document or its name —; `looping`, whether its track wraps or holds its last pose; `playRate`,
 *  the seconds of the clip a second plays; `position`, the second it starts from; `boundsScale`,
 *  the scale of its sampled bounds about their centre; `animationMinScreenSize`, the screen size
 *  under which it is drawn in its rest pose — 0 the run-time setting `animationMinScreenSize`, a
 *  negative value never —; `mobility`, `static` or `stationary` making it HLOD-relevant, `movable`
 *  not. */
export const SKINNED_INSTANCE_SETTINGS = [
  'clip',
  'looping',
  'playRate',
  'position',
  'boundsScale',
  'animationMinScreenSize',
  'mobility',
] as const
/** An object is not a far-field object unless a setting says so. */
export const DEFAULT_FAR_FIELD = false
/** An object streams on the main grid unless a setting says otherwise. */
export const DEFAULT_SPATIALLY_LOADED = true
/** An instanced skinned object's track loops unless a setting says otherwise. */
export const DEFAULT_BANK_LOOPING = true
/** An instanced skinned object plays its clip at its own pace unless a setting says otherwise. */
export const DEFAULT_BANK_PLAY_RATE = 1
/** An instanced skinned object starts its clip at its first second unless a setting says
 *  otherwise. */
export const DEFAULT_BANK_POSITION = 0
/** An instanced skinned object's sampled bounds are kept as sampled unless a setting scales them. */
export const DEFAULT_BANK_BOUNDS_SCALE = 1
/** An instanced skinned object follows the run-time setting `animationMinScreenSize` unless a
 *  setting names its own: 0. */
export const DEFAULT_OBJECT_ANIMATION_MIN_SCREEN_SIZE = 0
/** The mobilities an instanced skinned object may name: `static` and `stationary` make it
 *  HLOD-relevant — `stationary` taken as `static` —, `movable` keeps it out of every HLOD. */
export const OBJECT_MOBILITIES = ['static', 'stationary', 'movable'] as const
/** An instanced skinned object's mobility. */
export type ObjectMobility = (typeof OBJECT_MOBILITIES)[number]
/** An instanced skinned object is movable unless a setting says otherwise. */
export const DEFAULT_OBJECT_MOBILITY = 'movable' satisfies ObjectMobility
/** What an object does to the grass under it (`Object3D.grassUnder`): `auto` clears it where the
 *  object is fixed and opaque and its grass clears under objects (`clearUnderObjects`), `clear`
 *  always clears it, `keep` never does — the grass shown under it, even in auto. */
export const GRASS_UNDER_MODES = ['auto', 'clear', 'keep'] as const
/** What an object does to the grass under it (`GRASS_UNDER_MODES`). */
export type GrassUnder = (typeof GRASS_UNDER_MODES)[number]
/** The frames a second a bank samples a clip at when its duration fits no usual rate (the compiler's
 *  `rate.rs`); a clip that fits one is sampled at it, which its bake
 *  records (`BankBake.rate`). */
export const ANIMATION_BANK_SAMPLE_RATE = 30
/** An instanced skinned object's settings as the compiler reads them, each left out when not
 *  named; the clip by rank or by name. */
export type SkinnedInstanceWire = {
  /** The animation it plays, by its rank in the document or by its name. */
  clip?: number | string
  /** Whether its track loops (`true` by default) or holds its last pose. */
  looping?: boolean
  /** The seconds of the clip a second plays; 1 by default. */
  playRate?: number
  /** The second of the clip it starts from; 0 by default. */
  position?: number
  /** The scale of its sampled bounds about their centre; 1 by default. */
  boundsScale?: number
  /** The screen size under which it is drawn in its rest pose; 0 follows the run-time setting. */
  animationMinScreenSize?: number
  /** `static` or `stationary` makes it HLOD-relevant; `movable` (the default) keeps it out. */
  mobility?: ObjectMobility
}
/** An object's draw distance as the compiler reads it, each key left out when not named; `min` is
 *  the nearest distance from the eye it is drawn at (0 by default), `max` the farthest. */
export type DrawDistanceWire = {
  /** The nearest distance from the eye it is drawn at, 0 by default. */
  min?: number
  /** The farthest distance from the eye it is drawn at; 0 or left out names none. */
  max?: number
  /** Whether an instance is culled by the centre of its bounds, not by their sphere. */
  perInstance?: boolean
}
/** One source's object settings as the compiler reads them, each left out when not named. */
export type ObjectSettingsWire = {
  /** Whether the object streams on the partition's main grid (`true` by default) or is always
   *  loaded and drawn. */
  spatiallyLoaded?: boolean
  /** Whether the skinned object plays a clip baked into the scene's animation banks on the GPU. */
  skinnedInstance?: boolean | SkinnedInstanceWire
  /** The nearest and farthest distances from the eye it is drawn at, or `false` for none. */
  drawDistance?: false | DrawDistanceWire
  /** The name of the streaming grid the object streams on. */
  runtimeGrid?: string
  /** Whether the object is drawn by a view's primed depth; `false` by default. */
  farField?: boolean
  /** Whether the object may enter an HLOD layer (`true` by default). */
  hlodInclude?: boolean
  /** Whether the object stands as itself in every HLOD actor its chain builds; `false` by
   *  default. */
  hlodInstance?: boolean
}
/** The object settings as the compiler reads them (`resolveObjectSettings` writes them). */
export type ObjectSettingsJobWire = ObjectSettingsWire & {
  /** Rules `{ match, ...settings }`: each sets its settings for the objects its `match` names. */
  objects?: (ObjectSettingsWire & { match: HlodWireMatch })[]
}

/** The rules of a node's numbers whose bounds are fixed, by its property: a world position offset's
 *  disable distance and a draw distance of at least 0 metres, a custom stencil value a whole number
 *  from 0 to 255. Read by
 *  the switches' own checks (`offsetSwitches.ts`) and by the check of a node's fields
 *  (`FIELD_RANGES`, `fieldCheck.ts`), which reads them without the node; the body shadow's own
 *  are its options' (`OBJECT_BODY_SHADOW_RULES`). */
export const OBJECT_SWITCH_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Metres from the camera to the centre of the object's bounds past which its offset stops;
     *  `0`, never. Takes a finite number of at least 0. @defaultValue 0 */
    worldPositionOffsetDisableDistance: nonNegativeSetting('worldPositionOffsetDisableDistance', 0),
    /** The value, from 0 to 255, the object's pixels write into the custom stencil (the
     *  `markedDepth` mode that writes it, 3); 0 by default. Takes a whole number from 0 to 255.
     *  @defaultValue 0 */
    markedDepthStencilValue: MARKED_DEPTH_STENCIL_VALUE_RULE,
    /** Metres from the eye to the object's bounds past which it is not drawn, cast nor traced,
     *  scaled as a compiled object's draw distance (`cutViewDistanceScale`); `0`, the default,
     *  none. Takes a finite number of at least 0. @defaultValue 0 */
    maxDrawDistance: nonNegativeSetting('maxDrawDistance', 0),
    /** Its load priority on the one scale (`LOAD_PRIORITY`), 0 (the highest) to 255 (the
     *  lowest); a word written — `critical` 0, `high` 64, `normal` 128, `low` 192, `deferred` 255 —
     *  is read as its mark. Read by what loads it and what lies under it — a mesh made by code, the
     *  meshes of an imported model — unless they hold one of their own: `critical` loads before
     *  every view band and holds the session's first image wherever it stands (the player, a
     *  vehicle, the world's interface); `deferred` loads after them all and holds nothing; any other
     *  ranks within its band (ahead, beside, behind, past the reach), the lower first.
     *  Takes one of 'critical', 'high', 'normal', 'low', 'deferred', or a whole number from 0 (the
     *  highest) to 255 (the lowest). With no value written — never written, or unset by
     *  `undefined` or `null` — the node follows its parent, read 128 at the root; a 128 written
     *  holds as the node's own, whatever its parent's. @defaultValue 128 */
    loadPriority: prioritySetting('loadPriority'),
  }))()
