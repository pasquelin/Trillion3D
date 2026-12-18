import type { PhysicsMaterialPreset } from '../../physics/body/engine.ts'
import type { MaterialParameters } from './materialParameters.ts'
import { alphaModeOf, type Material as EngineMaterial } from '../../contracts/material.ts'
import {
  resolveVolumeMaterial,
  VOLUME_MATERIAL_KIND,
  type MaterialDomain,
  type VolumeMaterial,
} from '../../contracts/volumeMaterial.ts'
import { Color, type ColorInput } from '../math/color.ts'
import { listen, Observed, unlisten } from '../observed.ts'
import { Vector2 } from '../math/vector2.ts'
import { createListeners, type Listeners } from '../../runtime/listeners.ts'
import {
  DEFAULT_LIT_FROM,
  type Blending,
  type Side,
  type LitFrom,
  type TranslucencyPass,
} from '../constants/index.ts'
import { forgetLightPatternMaterial, LIGHT_PATTERN_MATERIAL_KIND } from './lightPatternMaterial.ts'
import {
  MATERIAL_TRANSLUCENT_SHADOW_RULES,
  TRANSLUCENT_MULTIPLE_SCATTERING_EXTINCTION_DEFAULT,
} from '../../contracts/translucentObjectShadowOptions.ts'
import { POST_PROCESS_MATERIAL_KIND } from './postProcessMaterial.ts'
import { DECAL_MATERIAL_KIND } from './decalMaterial.ts'
import { MaterialGraph } from './graph/api.ts'
import type { GraphData } from './graph/graph.ts'
import { graphError } from './graph/valueType.ts'
import { EngineError } from '../../contracts/cache.ts'
import { DECLARED_MAPS, KIND_FAMILIES, unreadMapRefusal } from './surfaceFamily.ts'
import { checkedColour, checkValue, defineStore, fieldKind } from '../fields/fieldCheck.ts'
import { FIELD_KINDS } from '../fields/fieldTables.ts'
import { startsOf } from './materialKinds.ts'
import {
  currentKeys,
  defineRenamedFields,
  renamed,
  renamedValue,
} from '../../contracts/renamedNames.ts'

/** The family a kind is drawn as, for the maps it reads: a kind outside `KIND_FAMILIES` is a standard
 *  or physical surface, both read every map. */
const familyOfKind = (kind: string) => KIND_FAMILIES[kind] ?? 'standard'

/** The material each graph was last given to: what a refusal of the graph's program names and is
 *  said once for (`graphWearer`). */
const wearers = new WeakMap<MaterialGraph, Material>()

/** Makes `material` the one `graph` stands for: the material wearing it, or the one a world's copy
 *  of a material copies (`heldMaterialCopy`). */
export const wearGraph = (graph: MaterialGraph, material: Material) =>
  void wearers.set(graph, material)

/** The material `graph` was last given to (`wearGraph`); none for a graph no material wears. */
export const graphWearer = (graph: MaterialGraph) => wearers.get(graph)

/** The fields whose value is a colour: written through `Color`, whatever the page passes. Every
 *  surface and table that carries a colour reads this list. */
export const MATERIAL_COLOURS: ReadonlySet<string> = new Set([
  'color',
  'emissive',
  'albedo',
  'specular',
  'sheenColor',
  'specularColor',
  'attenuationColor',
  'subsurfaceColor',
])
/** The colours a material may leave unset (`UNSET_FIELDS.Material`'s, a test holding the two to one
 *  another): `null` releases one. Any other colour is never unset: `null` refused as `Color`
 *  refuses it, the colour kept. */
const UNSET_COLOURS: ReadonlySet<string> = new Set(['albedo', 'sheenColor'])
/** The texture fields that hold a colour: the only ones whose sRGB image is decoded. The others
 *  hold data — a direction, a roughness, an occlusion — read as stored whatever the image
 *  declares, as the WebGPU path reads them. */
export const COLOUR_MAPS: ReadonlySet<string> = new Set([
  'map',
  'emissiveMap',
  'matcap',
  'subsurfaceMap',
  'sheenColorMap',
  'specularColorMap',
])
/** A value a material holds, as another material holds it: a colour, a vector or a graph copied,
 *  so that a write in place of the one is never a write of the other; anything else as it is. */
export const ownCopy = (value: unknown) =>
  value instanceof Color || value instanceof Vector2 || value instanceof MaterialGraph
    ? value.clone()
    : value
/** A value that may be heard: a texture keeps its hearers in `_listeners`. */
type Heard = { isTexture?: boolean; _listeners?: Listeners }
/** The fields that are a material's bookkeeping, never one of its parameters. */
export const MATERIAL_BOOKKEEPING: ReadonlySet<string> = new Set([
  'isMaterial',
  'version',
  '_listeners',
  'heard',
])

/** Whether a write of the field `key` of `target` stores a value — a field, or a getter with its
 *  setter —: not a getter alone, whose write is refused even of the value it reads. A material's
 *  own fields are data — its class's, those it holds unset from the start and those `assign`
 *  writes; its accessors live on its class —, so one of its own is answered with no descriptor
 *  made: a page writing it each tick allocates nothing. */
function storesPlainly(target: object, key: PropertyKey) {
  if (Object.hasOwn(target, key)) return true
  for (let at: object | null = Object.getPrototypeOf(target); at; at = Object.getPrototypeOf(at)) {
    const field = Object.getOwnPropertyDescriptor(at, key)
    if (field) return !field.get || !!field.set
  }
  return true
}

/** The fields a material takes by name (`FIELD_KINDS.Material`, the one table of its fields) that
 *  its class does not start — its kinds' parameters (`ior`, `size`), the fields it only declares
 *  (`density`) —: read off the first material made, each later one holding every one of them unset
 *  from the start. */
let unheld: readonly string[] | undefined

/** The material itself behind the proxy its constructor gives back: what a held write
 *  (`Material[HOLD]`) writes, past the check of a page's write. */
const SELF: unique symbol = Symbol('material')

/** The key of a material's held write (`Material[HOLD]`), the engine's alone: what a copy, a
 *  world's repaint and an animation write past the check every write of a page passes. */
export const HOLD: unique symbol = Symbol('hold')

/** The key of a material's own letting go of what its fields hold (`Material[FORGET_FIELDS]`), the
 *  engine's alone. */
export const FORGET_FIELDS: unique symbol = Symbol('forget fields')

/** Each parameter `material` has, as `[name, value]`: its own fields but its kind and its
 *  bookkeeping, one it leaves unset too (every material has each field it takes by name from the
 *  start). What its copy and a repaint read. */
export function* materialParameters(material: Material): Generator<[name: string, value: unknown]> {
  for (const name of Object.keys(material))
    if (name !== 'kind' && !MATERIAL_BOOKKEEPING.has(name)) yield [name, material[name]]
}

/** Each parameter `material` holds (`materialParameters`), none it leaves unset: `undefined`, or a
 *  map or any field outside the check written `null`, which holds none as a field of none does.
 *  What its key and its save read: one made with `{ map: null }`, one made bare and one whose map
 *  was written `null` are one material. */
export function* heldParameters(material: Material): Generator<[name: string, value: unknown]> {
  for (const parameter of materialParameters(material)) if (parameter[1] != null) yield parameter
}

/**
 * The matter alone: the parameters of one material kind. The engine lights every kind with its
 * one surface model (`contracts/material.ts`); `surface()` is how a kind reads in that model. Any
 * write — a field, a colour, `needsUpdate` — reaches the meshes that wear it.
 */
export class Material {
  /** Always `true`: tells a material apart from anything else. */
  readonly isMaterial = true as const
  /** The base colour, white by default; change it in place with `set`. @defaultValue [1, 1, 1] */
  color = new Color(0xffffff)
  /** The colour the surface gives off by itself, black by default. @defaultValue [0, 0, 0] */
  emissive = new Color(0x000000)
  /** How strongly the surface glows. @defaultValue 1 */
  emissiveIntensity = 1
  /** Diffuse transmission tint of thin double-sided matter; black, the default, disables it.
   *  @defaultValue [0, 0, 0] */
  subsurfaceColor = new Color(0x000000)
  /** How much the surface is metal, 0 to 1. @defaultValue 0 */
  metalness = 0
  /** How rough the surface is, 0 (mirror) to 1 (matte). @defaultValue 1 */
  roughness = 1
  /** How opaque the surface is, 0 to 1. @defaultValue 1 */
  opacity = 1
  /** Whether `opacity` lets what is behind show through; a sprite, a decal and a shadow material
   *  start with it on. @defaultValue false */
  transparent = false
  /** Which faces are drawn: `'front'`, `'back'` or `'double'`. @defaultValue "front" */
  side: Side = 'front'
  /** How the surface mixes with what is behind it. @defaultValue "normal" */
  blending: Blending = 'normal'
  /** Pixels less opaque than this are dropped. @defaultValue 0 */
  alphaTest = 0
  /** Whether the geometry's per-vertex colours tint the surface. @defaultValue false */
  vertexColors = false
  /** Whether the `emissive` output of the material's graph may be negative: held at zero unless it is. @defaultValue false */ allowNegativeEmissive = false
  /** The value the `opacityMask` output of the material's graph must reach for a pixel to be drawn: unset, the `alphaTest` where above 0, else 0.3333. @defaultValue null */ declare opacityMaskClipValue?: number
  /** Whether the `opacityMask` output of the material's graph cuts by a dither of the output instead of a hard threshold. @defaultValue false */ ditherOpacityMask = false
  /** Whether a see-through (`transparent`, normal blending) surface casts a shadow as dark as it is opaque: opacity 0.5 casts half a shadow, grey. @defaultValue false */ transparentShadow = false
  /** The scale on the opacity of the shadow the surface casts when its object casts a volumetric translucent shadow (`castVolumetricTranslucentShadow`): above 1 darker than the opacity says, below 1 lighter; 0.5 by default; none (`undefined`) is drawn at the default. @defaultValue 0.5 */ translucentShadowDensityScale:
    number | undefined = MATERIAL_TRANSLUCENT_SHADOW_RULES.translucentShadowDensityScale
    .default as number
  /** Where the shadow the surface casts as a translucent object shadow starts along the light, in centimetres; 100 by default; none (`undefined`) is drawn at the default. @defaultValue 100 @unit centimetres */ translucentShadowStartOffset:
    number | undefined = MATERIAL_TRANSLUCENT_SHADOW_RULES.translucentShadowStartOffset
    .default as number
  /** The scale on the density of its object's shadow a surface reads of the sun's, when it lights from the translucent light volume; 2 by default; none (`undefined`) is drawn at the default. @defaultValue 2 */ translucentSelfShadowDensityScale:
    number | undefined = MATERIAL_TRANSLUCENT_SHADOW_RULES.translucentSelfShadowDensityScale
    .default as number
  /** The scale of the second gradient laid in the shadowed part of its self shadow; 10 by default; none (`undefined`) is drawn at the default. @defaultValue 10 */ translucentSelfShadowSecondDensityScale:
    number | undefined = MATERIAL_TRANSLUCENT_SHADOW_RULES.translucentSelfShadowSecondDensityScale
    .default as number
  /** The weight of that second gradient, 0 to 1; 0 by default; none (`undefined`) is drawn at the default. @defaultValue 0 */ translucentSelfShadowSecondOpacity:
    number | undefined = MATERIAL_TRANSLUCENT_SHADOW_RULES.translucentSelfShadowSecondOpacity
    .default as number
  /** The exponent of the lobe a subsurface surface scatters the sun back by, tighter and brighter as it grows; 30 by default; none (`undefined`) is drawn at the default. @defaultValue 30 */ translucentBackscatteringExponent:
    number | undefined = MATERIAL_TRANSLUCENT_SHADOW_RULES.translucentBackscatteringExponent
    .default as number
  /** The extinction, per channel, the density its self shadow crosses is divided by; (1, 0.833, 0.588) by default. @defaultValue [1, 0.833, 0.588] */ translucentMultipleScatteringExtinction: readonly [
    number,
    number,
    number,
  ] = [...TRANSLUCENT_MULTIPLE_SCATTERING_EXTINCTION_DEFAULT]
  /** Whether a double-sided see-through surface is drawn in two passes, its back faces then its front faces. @defaultValue false */ twoSidedPasses = false
  /** Whether the roughness is raised to at least the one the change of the vertex normal across the pixel gives it. @defaultValue false */ normalCurvatureToRoughness = false
  /** The greatest distance in metres along each axis the `worldPositionOffset` output may move a vertex, which also grows the bounds of the surface's clusters; 0 holds nothing and grows nothing. @defaultValue 0 @unit metres */ maxWorldPositionOffset = 0
  /** Whether the `worldPositionOffset` output is evaluated whatever the object's switch (`Object3D.evaluateWorldPositionOffset`) and its distance (`worldPositionOffsetDisableDistance`) say. @defaultValue false */ alwaysEvaluateWorldPositionOffset = false
  /** How far, in metres, the height of the surface — its graph's `displacement` output, or its
   *  `displacementMap` — moves it along its normal where it is 1 above where it is
   *  `displacementCenter`: the displaced height is `(height - displacementCenter) *
   *  displacementMagnitude`. @defaultValue 4 @unit metres */
  displacementMagnitude = 4
  /** The height (`displacement` output or `displacementMap`) that leaves the surface where it is,
   *  from 0 to 1. @defaultValue 0.5 */
  displacementCenter = 0.5
  /** Where the displacement of the surface fades out with distance, as the on-screen size in pixels of its largest displacement: whole above `displacementFadeStart`, gone below `displacementFadeEnd` (which is the smaller). Both unset, it never fades. @defaultValue null */ declare displacementFadeStart?: number
  /** See `displacementFadeStart`; unset, the displacement never fades. @defaultValue null */ declare displacementFadeEnd?: number
  /** Whether the surface is a sky, the dome a picture or a video is shown on: drawn after the opaque surfaces and before the atmosphere, the fog and the clouds, which lie over it, as its base colour and its map whatever its kind (no light reaches it, and it casts no shadow), and shown by the sky light's real-time capture. @example material.meshBasic({ sky: true, map, side: 'back' }) @defaultValue false */ sky = false
  /** Whether a see-through surface receives the clouds in front of it as part of its fog: a rough approximation that can help where it lies behind a cloud. It needs the fog (`fog`). @defaultValue false */ cloudFog = false
  /** Whether the fog of a see-through surface is worked out for each pixel instead of each vertex and interpolated: the exact fog, at the cost of a fog computed in every pixel of the surface. A surface of a large triangle, or one close enough to the fog's start to show its steps, wants it. @defaultValue false */ computeFogPerPixel = false
  /** Whether the lights cast contact shadows on a see-through surface lit with `litFrom: 'lights'` or a transmissive one: a short ray from each pixel toward each light through the opaque scene's depth (never a water's), a ray a light in every pixel.
   *  @example material.meshStandard({ transparent: true, opacity: 0.3, litFrom: 'lights', contactShadows: true }) @defaultValue false */ contactShadows = false
  /** How the lights light a see-through surface: `'volumeAmbient'` (the default), read from the translucent light volume (`translucentLightVolume`, a field of the light around the camera) as a medium with no direction; `'volumeMedium'`, as a medium; `'volumeSurface'`, as a surface; `'lights'`, each light evaluated for the pixel. A material imported from a scene file is given `'volumeSurface'`, or `'lights'` where it transmits. @defaultValue "volumeAmbient" */ litFrom: LitFrom =
    DEFAULT_LIT_FROM
  /** The pass of the image a see-through surface is drawn in: `'afterDepthOfField'` (the default), apart from the scene and laid over the image once the depth of field has read it, so that no blur reaches it; `'beforeDepthOfField'`, into the scene, blurred with it; `'afterMotionBlur'`, laid over the image after the temporal anti-aliasing and the motion blur, so neither smears it. @defaultValue "afterDepthOfField" */ translucencyPass: TranslucencyPass =
    'afterDepthOfField'
  /** Whether the shadow of a point, spot or rectangle light reaches a see-through surface even where the project switch `shadowTranslucentLocalLights` is off. It is read as `translucentLocalLightShadowQuality` says. @defaultValue false */ translucentLocalLightShadow = false
  /** How a see-through surface reads the shadow of the local lights that reach it, from 0 to 1: above 0 the full trace the opaque surfaces get, at 0 one sample of the light's map (unless the project switch `shadowTranslucentQuality` traces every translucent surface). Needs `translucentLocalLightShadow`, or the project switch `shadowTranslucentLocalLights`, for the lights to be shadowed at all. @defaultValue 0 */ translucentLocalLightShadowQuality = 0
  /** How a see-through surface reads the sun's shadow, from 0 to 1: above 0 the full trace the opaque surfaces get, at 0 one sample of the sun's map (unless the project switch `shadowTranslucentQuality` traces every translucent surface). Left unset, a transmissive surface takes the trace, a blended one the sample. @defaultValue null */ declare translucentDirectionalLightShadowQuality?: number
  /** Physics matter preset of the bodies wearing it; unset, the default matter: 1000 kg/m³, friction 0.7, restitution 0.3. @defaultValue null */ declare physics?: PhysicsMaterialPreset
  /** kg/m³, for a body's mass; unset, the preset's, else 1000. @defaultValue null @unit kilogramsPerCubicMetre */ declare density?: number
  /** Physics friction; unset, the preset's, else 0.7. @defaultValue null */ declare friction?: number
  /** Physics restitution; unset, the preset's, else 0.3. @defaultValue null */ declare restitution?: number
  /** The share of a sliding tyre's rubber the bodies wearing it keep (the tyre marks, `world.marks`), 0 to 1; unset, the preset's, else 1. Read live, by the next step's marks. @defaultValue null */ declare rubber?: number
  /** The share of print a loaded tyre or track presses into the bodies wearing it, 0 to 1; unset, the preset's, else 0. Read live, by the next step's marks. @defaultValue null */ declare print?: number
  /** The graph wired into this material's outputs (`material.graph(domain)`), or none: its
   *  outputs replace the parameters they stand for. A graph of another domain than the material's is
   *  refused. */
  declare graph?: MaterialGraph
  /** Bumped by every write: what the world compares to repaint. @defaultValue 0 */
  version = 0
  /** Who wears this material: every mesh holding it hears its writes, told whether only the values
   *  written to its graph's parameters moved (`GraphStore.set`). */
  readonly _listeners = createListeners<[values?: boolean]>();
  [param: string]: unknown
  /** Tells every wearer this material changed: `values` where its graph tells only its values moved. */
  private readonly heard = (values = false) => {
    this.version++
    this._listeners.emit(values)
  }

  /** The material itself, behind the proxy its constructor gives back. */
  private readonly [SELF] = this
  /** The kind the material was made as: `'meshStandard'`, `'meshBasic'`… */
  readonly kind: string
  /**
   * @param kind - The kind it is made as: `'meshStandard'`, `'meshBasic'`…; it starts from the
   *   values of its kind (`material.meshPhysical()`'s `ior` of 1.5), as its member makes it.
   * @param parameters - Its values by name, each field checked as a write by name checks it, with its
   *   very error, before anything is made (`material.roughness: must be a finite number, got NaN`); a
   *   field of none (`undefined`, `null`) left out, at its default for the kind.
   * A kind, a field or a value named as it was before it was renamed — a saved scene's, a page's —
   * is taken under its new name (`renamed`, `currentKeys`).
   */
  constructor(kind: string, parameters: MaterialParameters = {}) {
    this.kind = renamed('materialDomain', kind)
    unheld ??= Object.keys(FIELD_KINDS.Material).filter((field) => !(field in this))
    for (const field of unheld) this[field] = undefined
    const changed = this.heard
    listen(this.color, changed)
    listen(this.emissive, changed)
    listen(this.subsurfaceColor, changed)
    const given = currentKeys(parameters) as Readonly<Record<string, unknown>>
    const starts = startsOf(this.kind)
    if (starts)
      for (const key of Object.keys(starts)) if (given[key] == null) this.assign(key, starts[key])
    // A page's values are checked first, by the check of a write by name, nothing outside the
    // material hearing it until all are.
    const kept = this.checked(given)
    for (const key of Object.keys(kept)) this.assign(key, kept[key])
    // Every field written from here on is a change the meshes wearing it must see; a number, a flag
    // or a name written as the field holds it is none, and no wearer is told. An object — a colour,
    // a texture, a graph — is told as ever: its contents may have been written in place. A field or
    // a value under its old name is compared under its new one: written the same each tick, it is
    // no change either.
    return new Proxy(this, {
      set(target, given, written) {
        const key = typeof given === 'string' ? renamed('key', given) : given
        const value = typeof key === 'string' ? renamedValue(key, written) : written
        if (
          (value === null || typeof value !== 'object') &&
          Object.is(Reflect.get(target, key), value) &&
          storesPlainly(target, key)
        )
          return true
        if (typeof key === 'string' && key !== 'version') target.write(key, value)
        else Reflect.set(target, key, value)
        if (key !== 'version') changed()
        return true
      },
    })
  }
  /** The `parameters` a page makes it with that are still to write, each field checked as a write
   *  by name checks it (`checkValue`) and every map its kind never reads refused, before any is held:
   *  a parameter of none left out — a field at its default for the kind, a map none —; a colour written as a value read once,
   *  straight into the material's own. */
  private checked(parameters: Readonly<Record<string, unknown>>) {
    for (const key of DECLARED_MAPS) this.refuseUnread(key, parameters[key])
    const kept: Record<string, unknown> = {}
    for (const key of Object.keys(parameters)) {
      const value = parameters[key]
      if (value == null) continue
      const kind = fieldKind('Material', key)
      if (kind === undefined) kept[key] = value
      else {
        const held = checkValue('Material', key, kind, value)
        if (kind === 'color' && !(value instanceof Color)) this.assign(key, value, true)
        else kept[key] = held
      }
    }
    return kept
  }
  /** A map the kind's surface never reads, refused naming it: never by the world that would draw
   *  it. */
  private refuseUnread(key: string, value: unknown) {
    const unread = value ? unreadMapRefusal(familyOfKind(this.kind), { [key]: value }) : undefined
    if (unread)
      throw new EngineError('INVALID_MATERIAL', unread, { kind: this.kind, parameter: key })
  }
  /** A page's write (`material.roughness = 0.4`), its field and value under their new names: a field
   *  checked as a write by name checks it, with its very error (`checkValue`), a map its kind never
   *  reads refused, the material unchanged; then held. */
  private write(key: string, given: unknown) {
    const kind = fieldKind('Material', key)
    let value = given
    if (kind !== undefined) value = checkValue('Material', key, kind, given)
    else if ((DECLARED_MAPS as readonly string[]).includes(key)) this.refuseUnread(key, given)
    this.assign(key, value, kind === 'color')
  }
  /** @internal Holds `value` as `key` as a copy holds what its material holds: never checked again
   *  — it was when written, or its animation's keys when bound —, a map its kind never reads never
   *  asked of; `heard`, the wearers told, as a page's write tells them. The engine's own write
   *  (`HOLD`): a copy's (`copyMaterial`), a world's repaint of its own copy, an animation's. */
  [HOLD](key: string, value: unknown, heard = true) {
    const self = this[SELF]
    self.assign(key, value)
    if (heard) self.heard()
  }
  /** Holds `value` as `key`, heard where it may change in place; `read` where the check just read
   *  it as a colour (`checkedColour`), copied from there. */
  private assign(key: string, value: unknown, read = false) {
    if (key === 'graph') return this.assignGraph(value)
    const current = this[key]
    if (
      MATERIAL_COLOURS.has(key) &&
      !(value instanceof Color) &&
      (value != null || !UNSET_COLOURS.has(key))
    ) {
      // A colour written as a value: into the held `Color`, or a new one heard like the others;
      // none clears one that may be unset, the held one released below.
      const colour = (read ? checkedColour : value) as ColorInput
      if (current instanceof Color) current.set(colour)
      else listen((this[key] = new Color(colour)), this.heard)
      return
    }
    if (current !== value) this.release(key, current)
    this[key] = value
    // A colour, a vector (a normal map's `normalScale`) or a texture this material holds is heard
    // like the material itself: a write in place is a write of the material.
    if (value instanceof Observed) listen(value, this.heard)
    const sampled = value as Heard | null
    if (sampled?.isTexture) sampled._listeners?.subscribe(this.heard)
  }
  /** Holds the graph `value` (a `MaterialGraph`, or its saved data), heard like a texture, and
   *  stands for it where its program is refused (`wearGraph`); none clears it. */
  private assignGraph(value: unknown) {
    const next =
      value === undefined || value === null
        ? undefined
        : value instanceof MaterialGraph
          ? value
          : MaterialGraph.fromJSON(value as GraphData)
    if (next && next.domain !== this.domain)
      throw graphError(`a ${next.domain} graph cannot be worn by a ${this.domain} material`)
    this.graph?._listeners.unsubscribe(this.heard)
    next?._listeners.subscribe(this.heard)
    if (next) {
      wearGraph(next, this)
      this.graph = next
    } else delete this.graph
  }
  /** Stops hearing what `key` held, unless another field of this material still holds it. */
  private release(key: string, held: unknown) {
    const texture = (held as Heard | null)?.isTexture
    if (!(held instanceof Observed) && !texture) return
    for (const other in this) if (other !== key && this[other] === held) return
    this.unhear(held)
  }
  /** Stops hearing `held`, a colour, a vector or a texture; anything else is left. */
  private unhear(held: unknown) {
    if (held instanceof Observed) unlisten(held, this.heard)
    else if ((held as Heard | null)?.isTexture) (held as Heard)._listeners?.unsubscribe(this.heard)
  }
  /** `material.needsUpdate = true`: the meshes wearing it are repainted. Only a write of `true`
   *  is heard; it always reads `false`. @defaultValue false */
  set needsUpdate(_value: boolean) {}
  get needsUpdate() {
    return false
  }
  /** The domain the material is authored in: a volume material (`material.volume`) is voxelised
   *  into the fog's volume where its mesh stands and draws no surface, a decal material
   *  (`material.deferredDecal`) is projected from its mesh's box onto the surfaces it holds. A
   *  volume, light pattern, post-process or decal material is of its own; every other kind of
   *  `'surface'`. @defaultValue "surface" */
  get domain(): MaterialDomain {
    if (this.kind === LIGHT_PATTERN_MATERIAL_KIND) return 'lightPattern'
    if (this.kind === POST_PROCESS_MATERIAL_KIND) return 'postProcess'
    if (this.kind === DECAL_MATERIAL_KIND) return 'deferredDecal'
    return this.kind === VOLUME_MATERIAL_KIND ? 'volume' : 'surface'
  }
  /** The emissive colour times its intensity, as three numbers. */
  private emitted() {
    return this.emissive.toArray().map((c) => c * this.emissiveIntensity)
  }
  /** The outputs of a material of the volume domain, held to their ranges: its albedo, its
   *  extinction and its emissive light (`emissive` times `emissiveIntensity`). */
  volumeOutputs(): VolumeMaterial {
    const emissive = this.emitted()
    return resolveVolumeMaterial({
      albedo: (this.albedo as Color | undefined)?.toArray(),
      extinction: this.extinction as number | undefined,
      emissive: emissive as [number, number, number],
      emissiveOnly: this.emissiveOnly as boolean | undefined,
    })
  }
  /** The engine's physical surface record of this material (`contracts/material.ts`). A kind
   *  outside the physical family is drawn through the host family of its name, which the engine
   *  maps onto its one lighting model (`surfaceModel.ts`). */
  surface(): EngineMaterial {
    const emitted = this.emitted()
    return {
      baseColor: this.color.toArray(),
      emissive: emitted as [number, number, number],
      opacity: this.opacity,
      metalness: this.metalness,
      roughness: this.roughness,
      side: this.side,
      alphaMode: alphaModeOf(this),
      alphaCutoff: this.alphaTest,
    }
  }
  /** A new material of the same kind, with the same values. */
  clone() {
    return copyMaterial(this)
  }
  /** Forgets the wearers: a disposed material repaints nobody. */
  dispose() {
    forgetLightPatternMaterial(this)
    this.graph?._listeners.unsubscribe(this.heard)
    this._listeners.clear()
  }
  /** @internal Stops hearing what its fields hold — a colour, a vector, a texture shared with other
   *  materials —: a copy the engine made for itself and lets go for good (`grass/groundCover.ts`)
   *  holds no listener on what outlives it. Never a page's: one disposed is worn again as it was. */
  [FORGET_FIELDS]() {
    for (const key in this) this.unhear(this[key])
  }
}

// Each field a material takes by name held, unchecked, by its held write (`HOLD`): what an
// animation whose keys were checked when it was bound writes (`storeOf`).
for (const field of Object.keys(FIELD_KINDS.Material))
  defineStore(Material.prototype, field, function (this: Material, value: unknown) {
    this[HOLD](field, value)
  })
// A field read under the name it had before it was renamed (`material.litFrom`) is its
// field under the new one, said once. Its fields are each material's own, so the old name, on the
// prototype, is reached only when read: a write of it is renamed by the proxy first.
defineRenamedFields(Material.prototype, (name) => Object.hasOwn(FIELD_KINDS.Material, name))

/** A new material of the kind of `material`, each of its parameters made its own by
 *  `copy` (`ownCopy`: what `clone` gives), a field it leaves unset too: what it holds, held as it
 *  is (`HOLD`), never checked as a page's values are — it was when written. */
export function copyMaterial(material: Material, copy: (value: unknown) => unknown = ownCopy) {
  const made = new Material(material.kind)
  const hold = made[HOLD]
  for (const [key, value] of materialParameters(material)) hold.call(made, key, copy(value), false)
  return made
}
