import { noteNodeWrite } from '../../scene/core/nodeEdits.ts'
import { settingFits, settingTakes, type SettingRule } from '../../contracts/settingRules.ts'
import {
  NO_SHADOW_CAPSULES,
  OBJECT_BODY_SHADOW_RULES,
  SHADOW_CAPSULES_EXPECTED,
  isShadowCapsules,
  type ShadowCapsuleBody,
} from '../../contracts/bodyShadowOptions.ts'
import {
  isMarkedDepthStencilWriteMask,
  type MarkedDepthStencilWriteMask,
} from '../../contracts/markedDepthAbi.ts'
import { defineStore, fieldKind, nodeChecker } from '../fields/fieldCheck.ts'
import { priorityValue } from '../../contracts/loadPriority.ts'
import { currentKeys } from '../../contracts/renamedNames.ts'
import { OBJECT_TRANSLUCENT_SHADOW_RULES } from '../../contracts/translucentObjectShadowOptions.ts'
import {
  GRASS_UNDER_MODES,
  OBJECT_MOBILITIES,
  OBJECT_SWITCH_RULES,
  type GrassUnder,
  type ObjectMobility,
} from '../../contracts/objectAbi.ts'
import {
  DEFAULT_LIGHT_GROUPS,
  internLightGroups,
  isLightGroups,
  LIGHT_GROUPS_EXPECTED,
  type LightGroups,
} from '../../contracts/lightGroupsAbi.ts'

/**
 * HOW A SCENE NODE HOLDS ITS WORLD POSITION OFFSET: the four switches of the object whose surfaces'
 * materials move vertices by a `worldPositionOffset` output (`Material.graph`), read by the
 * engine's rasters. `evaluateWorldPositionOffset` (true) turns the offset on for the object,
 * `worldPositionOffsetDisableDistance` (0, never) stops it past that many metres from the camera
 * to the centre of the object's bounds, `worldPositionOffsetWritesVelocity` (true) makes the
 * movement a motion for the temporal antialiasing and the motion blur, and `shadowCacheInvalidation`
 * says how its shadows are kept: `auto` (the default) draws them again while its offset is evaluated or the object
 * moves, `always` every image, `rigid` not for its offset, `static` not for its offset nor its moves.
 * A material's own `alwaysEvaluateWorldPositionOffset` overrides the first two, its
 * `maxWorldPositionOffset` limits how far the vertices go.
 *
 * `mobility` (`static`, `stationary` or `movable`) says whether the object is often moving: a
 * `movable` one is cached in the dynamic layer of the shadow maps from the frame it joins the scene,
 * the others in the static layer until they first move; any goes back to the static layer once still
 * for `shadowCacheFramesStaticThreshold` frames. Its geometry is another matter: rewritten on
 * consecutive frames it turns dynamic itself and is cut static again once unchanged for the world's
 * quiet window, unless it declares `usage: 'dynamic'` (`Geometry.usage`). Left unset (the default,
 * `undefined`) it is the object's own: `movable` for one whose vertices a skin or a morph moves,
 * `static` otherwise; the engine resolves it where it reads the object's shadows (`castFlagsOf`).
 *
 * Two more switches of the object are held beside them, as they are as seldom set:
 * `firstPerson` (false), an object drawn as a first-person one — in the view's space, close to the
 * camera, as the hands and the weapon of a player —, which casts no dynamic shadow of its own, and
 * `firstPersonWorldSpaceRepresentation` (false), the object that stands for a first-person one in the
 * world — the body of the player —, which the owner's view does not see and which casts its shadow
 * apart from the regular maps (`shadowFirstPersonClipmap`). A node is one or the other, never both.
 * Another, `castHiddenShadow` (false), lets an object that is hidden (`visible = false`, or under a
 * hidden node) go on casting its shadow; no view draws it. The world-space representation is hidden
 * from the view that owns it and casts, whatever this says. Another, `holdout` (false), holds
 * the object out of the image's alpha, where the alpha holdout is in effect (`primitiveAlphaHoldout`,
 * `../../contracts/filmOptions.ts`): its pixels draw black, lit by nothing, and punch a hole in the alpha.
 * One more, `castContactShadow` (true), says whether the object stops the contact shadow rays the lights
 * cast from the pixels around it (`../../contracts/contactShadowOptions.ts`); `false` lets them through.
 * `affectDistanceFieldLighting` (true) says whether the object enters the scene of the distance fields — the global field the view probes march and the field shadows —, where it also needs
 * a dynamic shadow (`castShadow`) and a field of its mesh; `false` leaves it out of that scene and out of what is traced against it.
 * `castCapsuleDirectShadow` and `castCapsuleIndirectShadow` (false) say whether the object casts the body shadows of its
 * `shadowCapsules` (none), spheres and capsules fitted to its bones, from the lights and on the sky and the indirect light
 * (`../../contracts/bodyShadowOptions.ts`), `capsuleIndirectShadowMinVisibility` (0.1) the share of the indirect light that
 * stays under that shadow.
 * `castVolumetricTranslucentShadow` (false) makes the object cast a volumetric translucent shadow into the classic shadow maps of the lights that
 * let translucent surfaces cast (`../../contracts/translucentObjectShadowOptions.ts`); it needs the object to cast a dynamic shadow.
 * `lightGroups` (channel 0 alone) says which of the three light groups the object is in: a light
 * lights it, and a light's shadow holds it, only where they share a channel (`../../contracts/lightGroupsAbi.ts`).
 * `renderMarkedDepth` (false) draws the object into the marked depth (`../../contracts/markedDepthOptions.ts`), whatever stands in front
 * of it, with `markedDepthStencilValue` (0, from 0 to 255) written into the custom stencil under `markedDepthStencilWriteMask`
 * (`'default'`, or the bits written, `../../contracts/markedDepthAbi.ts`).
 * Four say what sees the object beyond the views, and cost nothing while they hold their defaults:
 * `visibleInReflections` (true) draws it in the captures of the scene that lights it, the cube
 * captures and the sky light's captured scene; `visibleInRayTracing` (true) lets the rays traced
 * through the scene's triangles meet it (the mirror reflections' walk);
 * `affectIndirectLighting` (true) gives it imprints in the surface atlas, through which it bounces
 * its light and shows in what the rays read of the scene;
 * `maxDrawDistance` (0, none) is the distance in metres from the eye past which it is not drawn,
 * cast nor traced, as a compiled object's `drawDistance.max`.
 * `grassUnder` (`auto`) says what the object does to a terrain's blades of grass under it
 * (`GRASS_UNDER_MODES`): `auto` clears them where the object is fixed — no `movable` mobility, no
 * dynamic nor kinematic body on it or above it — and opaque — no see-through nor cut-out surface —,
 * and the grass clears under objects (`clearUnderObjects`, on by default); `clear` always clears
 * them, `keep` never does. A blade is cleared only where the object comes lower than its tip.
 * `loadPriority` (128, `normal`) ranks what loads it and what lies under it within the view bands
 * (`LOAD_PRIORITY`): a word written is held as its mark. A node that was written none holds
 * `undefined` and loads by the nearest one above it (`loadPriorityOf`); one written `normal` holds
 * its own, whatever lies above it.
 * And two that hide it by who looks: `ownerNoSee` (false) hides the object from the views that belong to
 * its owner, `onlyOwnerSee` (false) from every view but those (`Camera.owner`; a view with no owner
 * belongs to no one). The view that owns the object is the one whose camera's `owner` is the object
 * itself or a node above it; the casting of a world-space representation, until a camera names an owner,
 * keeps its own rule (`firstPersonWorldSpaceRepresentation`).
 *
 * Held in a table of their own, so that a node that sets none costs nothing: a switch is written
 * through the node's property (`defineOffsetSwitches`), and noted as any node field no pose hook
 * hears (`noteNodeWrite`).
 */
export type ShadowCacheInvalidation = 'auto' | 'always' | 'rigid' | 'static'

/** The values of the shadow cache switch. */
const SHADOW_CACHE_INVALIDATIONS: readonly ShadowCacheInvalidation[] = [
  'auto',
  'always',
  'rigid',
  'static',
]

/** The switches of one node, and how many times any was written (`revision`): what a reader compares
 *  to know a node changed. */
export interface OffsetSwitches {
  evaluate: boolean
  disableDistance: number
  writesVelocity: boolean
  shadowCache: ShadowCacheInvalidation
  mobility: ObjectMobility | undefined
  firstPerson: boolean
  worldSpaceRepresentation: boolean
  castHiddenShadow: boolean
  holdout: boolean
  castContactShadow: boolean
  affectDistanceFieldLighting: boolean
  castCapsuleDirectShadow: boolean
  castVolumetricTranslucentShadow: boolean
  castCapsuleIndirectShadow: boolean
  capsuleIndirectShadowMinVisibility: number
  shadowCapsules: readonly ShadowCapsuleBody[]
  lightGroups: Readonly<LightGroups>
  ownerNoSee: boolean
  onlyOwnerSee: boolean
  renderMarkedDepth: boolean
  markedDepthStencilValue: number
  markedDepthStencilWriteMask: MarkedDepthStencilWriteMask
  visibleInReflections: boolean
  visibleInRayTracing: boolean
  affectIndirectLighting: boolean
  maxDrawDistance: number
  grassUnder: GrassUnder
  /** `undefined` where none was written (`loadPriorityOf`); the node's property reads it `normal`. */
  loadPriority: number | undefined
  revision: number
}

const DEFAULTS: Readonly<OffsetSwitches> = {
  evaluate: true,
  disableDistance: 0,
  writesVelocity: true,
  shadowCache: 'auto',
  mobility: undefined,
  firstPerson: false,
  worldSpaceRepresentation: false,
  castHiddenShadow: false,
  holdout: false,
  castContactShadow: true,
  affectDistanceFieldLighting: true,
  castCapsuleDirectShadow: OBJECT_BODY_SHADOW_RULES.castCapsuleDirectShadow.default,
  castVolumetricTranslucentShadow:
    OBJECT_TRANSLUCENT_SHADOW_RULES.castVolumetricTranslucentShadow.default,
  castCapsuleIndirectShadow: OBJECT_BODY_SHADOW_RULES.castCapsuleIndirectShadow.default,
  capsuleIndirectShadowMinVisibility:
    OBJECT_BODY_SHADOW_RULES.capsuleIndirectShadowMinVisibility.default,
  shadowCapsules: NO_SHADOW_CAPSULES,
  lightGroups: DEFAULT_LIGHT_GROUPS,
  ownerNoSee: false,
  onlyOwnerSee: false,
  renderMarkedDepth: false,
  markedDepthStencilValue: 0,
  markedDepthStencilWriteMask: 'default',
  visibleInReflections: true,
  visibleInRayTracing: true,
  affectIndirectLighting: true,
  maxDrawDistance: 0,
  grassUnder: 'auto',
  loadPriority: undefined,
  revision: 0,
}

const held = new WeakMap<object, OffsetSwitches>()
let edits = 0

/** How many times any node's switch was written: a reader that holds what it read under a count reads
 *  it again when the count moves. */
export const offsetSwitchEdits = () => edits

/** A page wrote a field of `node` its rows carry beside its switches, held in a field of its own
 *  (`Object3D.renderOrder`, which an animation plays straight into that field): noted, and the count
 *  of edits moved, as a switch's write notes and moves them — the readers of the rows read it again. */
export function noteRowField(node: { readonly index: number }) {
  noteNodeWrite(node)
  edits++
}

/** The switches of `node`: the defaults for a node that set none. */
export const offsetSwitchesOf = (node: object): Readonly<OffsetSwitches> =>
  held.get(node) ?? DEFAULTS

/** A scene node, whose write the edits count hears (`noteNodeWrite`), and the world it is placed
 *  in, which hears a write of what its placement's row carries (`SceneLink.shadow`). */
type SwitchNode = {
  readonly index: number
  readonly _link?: { shadow?(node: unknown): void } | null
  /** Its rows read every switch of it through objects of their own, which their next write gives
   *  them (a compiled model's placement): its first switch is told to its world as a row's is. */
  readonly _rowsReadSwitches?: boolean
}

/** The switches that hold a value of their own, not counting the revision. */
type SwitchKey = Exclude<keyof OffsetSwitches, 'revision'>

/** The switches a node's placement row carries, as its casting (`nodeCasting`) or its draw
 *  distance: a world that places the node by a row writes them into it, told of each write as it
 *  is of `castShadow`'s. */
const ROW_KEYS: readonly SwitchKey[] = [
  'shadowCache',
  'mobility',
  'firstPerson',
  'worldSpaceRepresentation',
  'castHiddenShadow',
  'affectDistanceFieldLighting',
  'visibleInRayTracing',
  'affectIndirectLighting',
  'maxDrawDistance',
]

/**
 * The rule of one switch, `key` of the node's table: what a value must be (`accepts`, said by `expects` when it is not), how it
 * is held (`normalize`: the value stored for one that was accepted) and how it is read and written, whatever its type. A value is
 * checked once, by `refusal`; `held` and `write` take one that passed.
 */
function switchRule<K extends SwitchKey>(
  key: K,
  accepts: (value: unknown) => value is OffsetSwitches[K],
  expects: string,
  normalize: (value: OffsetSwitches[K]) => OffsetSwitches[K] = (value) => value,
) {
  return {
    /** Why `value` is refused for the node's property `property`, or `undefined`. */
    refusal: (property: string, value: unknown) =>
      accepts(value) ? undefined : `${property} is ${expects}`,
    /** The value held for `value`, one `refusal` passed. */
    held: (value: unknown) => normalize(value as OffsetSwitches[K]),
    /** Writes `value`, one `refusal` passed, into `into`. */
    write(into: OffsetSwitches, value: unknown) {
      into[key] = normalize(value as OffsetSwitches[K])
    },
    /** The value `from` holds, and whether it is the default. */
    read: (from: Readonly<OffsetSwitches>) => from[key],
    isDefault: (from: Readonly<OffsetSwitches>) => from[key] === DEFAULTS[key],
    /** The value the node's property reads of `from`: the one held. */
    shown: (from: Readonly<OffsetSwitches>): unknown => from[key],
  }
}

/** The switch `key` held to `rule`: a value the rule refuses is refused, in its words; one it takes
 *  is held as `normalize` reads it. */
const ruledSwitch = <K extends SwitchKey>(
  key: K,
  rule: SettingRule,
  normalize?: (value: OffsetSwitches[K]) => OffsetSwitches[K],
) =>
  switchRule(
    key,
    (value): value is OffsetSwitches[K] => settingFits(rule, value),
    settingTakes(rule),
    normalize,
  )

/** The load priority's switch (`ruledSwitch` over its rule): a value written held as its number,
 *  `undefined` — none written — taken where a node's own switches are copied or read back, and
 *  read `normal` by the node's property. */
function ownPriority() {
  const rule = ruledSwitch('loadPriority', OBJECT_SWITCH_RULES.loadPriority, (value) =>
    value === undefined ? undefined : priorityValue(value),
  )
  return {
    ...rule,
    refusal: (property: string, value: unknown) =>
      value === undefined ? undefined : rule.refusal(property, value),
    shown: (from: Readonly<OffsetSwitches>): unknown =>
      from.loadPriority ?? OBJECT_SWITCH_RULES.loadPriority.default,
  }
}

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'
const isShadowCache = (value: unknown): value is ShadowCacheInvalidation =>
  SHADOW_CACHE_INVALIDATIONS.some((one) => one === value)
const isGrassUnder = (value: unknown): value is GrassUnder =>
  GRASS_UNDER_MODES.some((one) => one === value)
const isMobility = (value: unknown): value is ObjectMobility | undefined =>
  value === undefined || OBJECT_MOBILITIES.some((one) => one === value)

/** The node property each switch is read and written by, and its rule. */
const SWITCHES = {
  evaluateWorldPositionOffset: switchRule('evaluate', isBoolean, 'true or false'),
  worldPositionOffsetDisableDistance: ruledSwitch(
    'disableDistance',
    OBJECT_SWITCH_RULES.worldPositionOffsetDisableDistance,
  ),
  worldPositionOffsetWritesVelocity: switchRule('writesVelocity', isBoolean, 'true or false'),
  shadowCacheInvalidation: switchRule(
    'shadowCache',
    isShadowCache,
    `one of ${SHADOW_CACHE_INVALIDATIONS.join(', ')}`,
  ),
  mobility: switchRule(
    'mobility',
    isMobility,
    `one of ${OBJECT_MOBILITIES.join(', ')}, or undefined for the object's own`,
  ),
  firstPerson: switchRule('firstPerson', isBoolean, 'true or false'),
  firstPersonWorldSpaceRepresentation: switchRule(
    'worldSpaceRepresentation',
    isBoolean,
    'true or false',
  ),
  castHiddenShadow: switchRule('castHiddenShadow', isBoolean, 'true or false'),
  holdout: switchRule('holdout', isBoolean, 'true or false'),
  castContactShadow: switchRule('castContactShadow', isBoolean, 'true or false'),
  affectDistanceFieldLighting: switchRule(
    'affectDistanceFieldLighting',
    isBoolean,
    'true or false',
  ),
  castCapsuleDirectShadow: switchRule('castCapsuleDirectShadow', isBoolean, 'true or false'),
  castVolumetricTranslucentShadow: switchRule(
    'castVolumetricTranslucentShadow',
    isBoolean,
    'true or false',
  ),
  castCapsuleIndirectShadow: switchRule('castCapsuleIndirectShadow', isBoolean, 'true or false'),
  capsuleIndirectShadowMinVisibility: ruledSwitch(
    'capsuleIndirectShadowMinVisibility',
    OBJECT_BODY_SHADOW_RULES.capsuleIndirectShadowMinVisibility,
  ),
  shadowCapsules: switchRule(
    'shadowCapsules',
    isShadowCapsules,
    SHADOW_CAPSULES_EXPECTED,
    (bodies) => (bodies.length ? Object.freeze([...bodies]) : NO_SHADOW_CAPSULES),
  ),
  // The channels held are the one frozen object of their mask: equal sets are the same value.
  lightGroups: switchRule('lightGroups', isLightGroups, LIGHT_GROUPS_EXPECTED, internLightGroups),
  ownerNoSee: switchRule('ownerNoSee', isBoolean, 'true or false'),
  onlyOwnerSee: switchRule('onlyOwnerSee', isBoolean, 'true or false'),
  renderMarkedDepth: switchRule('renderMarkedDepth', isBoolean, 'true or false'),
  markedDepthStencilValue: ruledSwitch(
    'markedDepthStencilValue',
    OBJECT_SWITCH_RULES.markedDepthStencilValue,
  ),
  markedDepthStencilWriteMask: switchRule(
    'markedDepthStencilWriteMask',
    isMarkedDepthStencilWriteMask,
    "'default', 255, or one bit: 1, 2, 4, 8, 16, 32, 64 or 128",
  ),
  visibleInReflections: switchRule('visibleInReflections', isBoolean, 'true or false'),
  visibleInRayTracing: switchRule('visibleInRayTracing', isBoolean, 'true or false'),
  affectIndirectLighting: switchRule('affectIndirectLighting', isBoolean, 'true or false'),
  maxDrawDistance: ruledSwitch('maxDrawDistance', OBJECT_SWITCH_RULES.maxDrawDistance),
  grassUnder: switchRule('grassUnder', isGrassUnder, `one of ${GRASS_UNDER_MODES.join(', ')}`),
  // A word of the scale is held as its mark: one value, one meaning. None written is held
  // `undefined`, which a copy and a saved node carry as such, and the property reads `normal`.
  loadPriority: ownPriority(),
}

/** The name of a switch as a node's property. */
type OffsetSwitchProperty = keyof typeof SWITCHES

/** The values of some switches, by the node's property: what a saved node holds of the ones not at their defaults. */
export type OffsetSwitchValues = {
  [property in OffsetSwitchProperty]?: ReturnType<(typeof SWITCHES)[property]['read']>
}

const RULES = Object.entries(SWITCHES)
const RULE_OF = new Map(RULES)

const EXCLUSIVE = 'firstPerson and firstPersonWorldSpaceRepresentation exclude each other'

/** Makes `next` the switches of `node`: refused if a first-person object would also be its own world-space representation; its revision and the
 *  count of edits move once, and its world hears it where a switch its row carries changed
 *  (`ROW_KEYS`), or where they are the first of a node whose rows read them all
 *  (`_rowsReadSwitches`). */
function commit(node: SwitchNode, next: OffsetSwitches) {
  if (next.firstPerson && next.worldSpaceRepresentation) throw new RangeError(EXCLUSIVE)
  const first = !held.has(node) && node._rowsReadSwitches === true,
    before = offsetSwitchesOf(node)
  noteNodeWrite(node)
  next.revision++
  held.set(node, next)
  edits++
  if (first || ROW_KEYS.some((key) => before[key] !== next[key])) node._link?.shadow?.(node)
}

/** The refusal of `value` for the node's property `property`, thrown. */
function refuse(property: string, rule: (typeof SWITCHES)[OffsetSwitchProperty], value: unknown) {
  const problem = rule.refusal(property, value)
  if (problem) throw new RangeError(problem)
}

/** Gives `node` the one switch of `rule`, the value written, checked already; nothing if the node
 *  holds it so already.
 *  @throws RangeError where a first-person object would also be its own world-space representation
 *  (`commit`): the one rule across two switches, which no check of one field reads. */
function assignRule(
  node: SwitchNode,
  rule: (typeof SWITCHES)[OffsetSwitchProperty],
  value: unknown,
) {
  const current = offsetSwitchesOf(node)
  if (rule.read(current) === rule.held(value)) return
  const next = { ...current }
  rule.write(next, value)
  commit(node, next)
}

/**
 * Gives `node` the switches of `writes`, each a node property, its rule and the value written: all or none. Every value is checked
 * against its rule before the first is written, and the switches that would result against each other (a first-person object is never
 * also its own world-space representation); the node's table is then written once, its revision and the count of edits moving once,
 * for the switches that changed, and not at all where none did.
 * @throws RangeError naming the first value a switch's own rule refuses — a saved node's, read back
 * (`assignOffsetSwitches`), a copy's —, or a first-person object made its own world-space
 * representation; a page's write is refused by the check of the field instead (`nodeChecker`, the
 * `TypeError` of `Fields.set`).
 */
function assignRules(
  node: SwitchNode,
  writes: readonly (readonly [string, (typeof SWITCHES)[OffsetSwitchProperty], unknown])[],
) {
  for (const [property, rule, value] of writes) refuse(property, rule, value)
  const current = offsetSwitchesOf(node)
  let next: OffsetSwitches | undefined
  for (const [, rule, value] of writes)
    if (rule.read(next ?? current) !== rule.held(value))
      rule.write((next ??= { ...current }), value)
  if (next) commit(node, next)
}

/** Gives `node` the switches `values` names, by their node properties, or none of them
 *  (`assignRules`): a saved node's, read back.
 *  @throws RangeError naming the first value a switch's own rule refuses (`assignRules`). */
export function assignOffsetSwitches(node: SwitchNode, values: OffsetSwitchValues) {
  assignRules(
    node,
    Object.entries(values).flatMap(([property, value]) => {
      const rule = RULE_OF.get(property)
      return rule ? [[property, rule, value] as const] : []
    }),
  )
}

/** Whether `node` has had a switch written: one that has not holds every switch at its default. */
export const holdsOffsetSwitches = (node: object) => held.has(node)

/** The switches of `node` that are not at their defaults, by their node properties: what a saved node holds. */
export function offsetSwitchesSet(node: object): OffsetSwitchValues {
  const own = held.get(node)
  if (!own) return {}
  return Object.fromEntries(
    RULES.filter(([, rule]) => !rule.isDefault(own)).map(([property, rule]) => [
      property,
      rule.read(own),
    ]),
  )
}

/** Every switch of `node`, by its node property: the value `saved` holds, else the default; none (`undefined`) for a node that holds no
 *  switch, given none: it is at its defaults already. A switch saved under the name it had before it was renamed is read under its
 *  new one (`currentKeys`). */
export function offsetSwitchValues(
  node: object,
  saved: OffsetSwitchValues,
): OffsetSwitchValues | undefined {
  const named = new Map(Object.entries(currentKeys(saved)))
  if (!held.has(node) && RULES.every(([property]) => !named.has(property))) return undefined
  return Object.fromEntries(
    RULES.map(([property, rule]) => [property, named.get(property) ?? rule.read(DEFAULTS)]),
  )
}

/** The accessor of the switch `property` held by `rule`: each field a light or a mesh takes by
 *  name checked as a write by name of it checks it, with its very error (`nodeChecker`, its kinds
 *  read once) — any other node's as a mesh's, named `object` —; a switch no write by name takes
 *  (`shadowCapsules`, the stencil mask) by its own rule, with its `RangeError`. */
function switchAccessor(property: string, rule: (typeof SWITCHES)[OffsetSwitchProperty]) {
  const check = fieldKind('Mesh', property) === undefined ? undefined : nodeChecker(property)
  return {
    get(this: object) {
      return rule.shown(offsetSwitchesOf(this))
    },
    set(this: SwitchNode, written: unknown) {
      if (check === undefined) refuse(property, rule, written)
      assignRule(this, rule, check === undefined ? written : check(this, written))
    },
  }
}

/** The accessor of the load priority's switch, for the typed accessors of its class
 *  (`Object3D.loadPriority`: a word or a number written, its number read). */
export const loadPriorityAccessor = () => switchAccessor('loadPriority', SWITCHES.loadPriority)

/** Defines the switches as properties of `proto`, a scene node's prototype (`switchAccessor`),
 *  each held as its unchecked store too (`defineStore`). A switch its class gives typed accessors of
 *  its own keeps them, made enumerable as the others: they call its accessor
 *  (`loadPriorityAccessor`). */
export function defineOffsetSwitches(proto: object) {
  for (const [property, rule] of RULES) {
    defineStore(proto, property, function (this: SwitchNode, value: unknown) {
      assignRule(this, rule, value)
    })
    const typed = Object.getOwnPropertyDescriptor(proto, property)?.get !== undefined
    Object.defineProperty(
      proto,
      property,
      typed
        ? { enumerable: true }
        : { configurable: true, enumerable: true, ...switchAccessor(property, rule) },
    )
  }
}

/** Gives `into` the switches of `source`, as a copy of a node does. */
export function copyOffsetSwitches(into: SwitchNode, source: object) {
  if (!held.has(source) && !held.has(into)) return
  const from = offsetSwitchesOf(source)
  assignRules(
    into,
    RULES.map(([property, rule]) => [property, rule, rule.read(from)] as const),
  )
}

/** A scene node as the load priority walks it up. */
type PriorityNode = { readonly parent?: PriorityNode | null }

/** The load priority `node` loads by (`Object3D.loadPriority`): its own where one was written on
 *  it, `normal` included, else that of the nearest node above it written one — a mesh of a model
 *  the model's —; `normal` where none is. O(depth), no allocation. */
export function loadPriorityOf(node: PriorityNode) {
  for (let at: PriorityNode | null | undefined = node; at; at = at.parent) {
    const own = held.get(at)?.loadPriority
    if (own !== undefined) return own
  }
  return OBJECT_SWITCH_RULES.loadPriority.default
}
