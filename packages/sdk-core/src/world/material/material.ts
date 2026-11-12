import type { PhysicsMaterialPreset } from '../../physics/options.ts'
import type { MaterialParameters } from './materialParameters.ts'
import { alphaModeOf, type Material as EngineMaterial } from '../../contracts/material.ts'
import {
  resolveVolumeMaterial,
  VOLUME_MATERIAL_KIND,
  VOLUME_MATERIAL_RULES,
  type MaterialDomain,
  type VolumeMaterial,
} from '../../contracts/volumeMaterial.ts'
import { Color, type ColorInput } from '../math/color.ts'
import { listen, Observed, unlisten } from '../observed.ts'
import { Vector2 } from '../math/vector2.ts'
import { createListeners, type Listeners } from '../../runtime/listeners.ts'
import {
  DEFAULT_TRANSLUCENCY_LIGHTING,
  type Blending,
  type Side,
  type TranslucencyLighting,
  type TranslucencyPass,
} from '../constants/index.ts'
import {
  forgetLightFunctionMaterial,
  LIGHT_FUNCTION_MATERIAL_KIND,
} from './lightFunctionMaterial.ts'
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
import { resolveSetting, type SettingRule } from '../../contracts/settingRules.ts'
import { DECLARED_MAPS, KIND_FAMILIES, unreadMapRefusal } from './surfaceFamily.ts'

/** The rules a material's numbers are held to, by field: its translucent shadow's and a volume's
 *  extinction — the ones its member, a write by name and the LLM kit's schema read
 *  (`FIELD_RANGES.Material`). */
export const MATERIAL_RULES: Readonly<Record<string, SettingRule>> = {
  ...MATERIAL_TRANSLUCENT_SHADOW_RULES,
  ...VOLUME_MATERIAL_RULES,
}

/** The family a kind is drawn as, for the maps it reads: a kind outside `KIND_FAMILIES` is a standard
 *  or physical surface, both read every map. */
const familyOfKind = (kind: string) => KIND_FAMILIES[kind] ?? 'standard'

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
 *  own fields are data — its class's and those `assign` writes; its accessors live on its class —,
 *  so one of its own is answered with no descriptor made: a page writing it each tick allocates
 *  nothing. */
function storesPlainly(target: object, key: PropertyKey) {
  if (Object.hasOwn(target, key)) return true
  for (let at: object | null = Object.getPrototypeOf(target); at; at = Object.getPrototypeOf(at)) {
    const field = Object.getOwnPropertyDescriptor(at, key)
    if (field) return !field.get || !!field.set
  }
  return true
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
  /** The scale on the density of its object's shadow a surface reads of the sun's, when it lights from the translucency volume; 2 by default; none (`undefined`) is drawn at the default. @defaultValue 2 */ translucentSelfShadowDensityScale:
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
  /** Whether the lights cast contact shadows on a see-through surface lit with `translucencyLighting: 'forward'` or a transmissive one: a short ray from each pixel toward each light through the opaque scene's depth (never a water's), a ray a light in every pixel.
   *  @example material.meshStandard({ transparent: true, opacity: 0.3, translucencyLighting: 'forward', contactShadows: true }) @defaultValue false */ contactShadows = false
  /** How the lights light a see-through surface: `'volumetricNonDirectional'` (the default), read from the translucency lighting volume (`translucencyVolume`, a field of the light around the camera) as a medium with no direction; `'volumetric'`, as a medium; `'volume'`, as a surface; `'forward'`, each light evaluated for the pixel. A material imported from a scene file is given `'volume'`, or `'forward'` where it transmits. @defaultValue "volumetricNonDirectional" */ translucencyLighting: TranslucencyLighting =
    DEFAULT_TRANSLUCENCY_LIGHTING
  /** The pass of the image a see-through surface is drawn in: `'afterDepthOfField'` (the default), apart from the scene and laid over the image once the depth of field has read it, so that no blur reaches it; `'beforeDepthOfField'`, into the scene, blurred with it; `'afterMotionBlur'`, laid over the image after the temporal anti-aliasing and the motion blur, so neither smears it. @defaultValue "afterDepthOfField" */ translucencyPass: TranslucencyPass =
    'afterDepthOfField'
  /** Whether the shadow of a point, spot or rectangle light reaches a see-through surface even where the project switch `shadowTranslucentLocalLights` is off. It is read as `translucentLocalLightShadowQuality` says. @defaultValue false */ translucentLocalLightShadow = false
  /** How a see-through surface reads the shadow of the local lights that reach it, from 0 to 1: above 0 the full trace the opaque surfaces get, at 0 one sample of the light's map (unless the project switch `shadowTranslucentQuality` traces every translucent surface). Needs `translucentLocalLightShadow`, or the project switch `shadowTranslucentLocalLights`, for the lights to be shadowed at all. @defaultValue 0 */ translucentLocalLightShadowQuality = 0
  /** How a see-through surface reads the sun's shadow, from 0 to 1: above 0 the full trace the opaque surfaces get, at 0 one sample of the sun's map (unless the project switch `shadowTranslucentQuality` traces every translucent surface). Left unset, a transmissive surface takes the trace, a blended one the sample. @defaultValue null */ declare translucentDirectionalLightShadowQuality?: number
  /** Physics matter preset of the bodies wearing it; unset, the default matter: 1000 kg/m³, friction 0.7, restitution 0.3. @defaultValue null */ declare physics?: PhysicsMaterialPreset
  /** kg/m³, for a body's mass; unset, the preset's, else 1000. @defaultValue null @unit kilogramsPerCubicMetre */ declare density?: number
  /** Physics friction; unset, the preset's, else 0.7. @defaultValue null */ declare friction?: number
  /** Physics restitution; unset, the preset's, else 0.3. @defaultValue null */ declare restitution?: number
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

  /** The kind the material was made as: `'meshStandard'`, `'meshBasic'`… */
  readonly kind: string
  constructor(
    kind: string,
    parameters: MaterialParameters = {},
    defaults: Partial<MaterialParameters> = {},
  ) {
    this.kind = kind
    const changed = this.heard
    listen(this.color, changed)
    listen(this.emissive, changed)
    listen(this.subsurfaceColor, changed)
    for (const [key, value] of Object.entries({ ...defaults, ...parameters }))
      if (value !== undefined) this.assign(key, value)
    // Every field written from here on is a change the meshes wearing it must see; a number, a flag
    // or a name written as the field holds it is none, and no wearer is told. An object — a colour,
    // a texture, a graph — is told as ever: its contents may have been written in place.
    return new Proxy(this, {
      set(target, key, value) {
        if (
          (value === null || typeof value !== 'object') &&
          Object.is(Reflect.get(target, key), value) &&
          storesPlainly(target, key)
        )
          return true
        if (typeof key === 'string' && key !== 'version') target.assign(key, value)
        else Reflect.set(target, key, value)
        if (key !== 'version') changed()
        return true
      },
    })
  }
  private assign(key: string, value: unknown) {
    if (key === 'graph') return this.assignGraph(value)
    // A map the kind's surface never reads is refused here, the material unchanged: never by the
    // world that would draw it. Any other field is no map: nothing asked of it.
    const unread =
      value && (DECLARED_MAPS as readonly string[]).includes(key)
        ? unreadMapRefusal(familyOfKind(this.kind), { [key]: value })
        : undefined
    if (unread)
      throw new EngineError('INVALID_MATERIAL', unread, { kind: this.kind, parameter: key })
    // A number held to a rule is refused past it, naming the field, the material unchanged; none
    // unsets one (`resolveSetting`).
    const rule = MATERIAL_RULES[key]
    if (rule) resolveSetting(rule, value as never)
    const current = this[key]
    if (
      MATERIAL_COLOURS.has(key) &&
      !(value instanceof Color) &&
      (value != null || !UNSET_COLOURS.has(key))
    ) {
      // A colour written as a value: into the held `Color`, or a new one heard like the others;
      // none clears one that may be unset, the held one released below.
      if (current instanceof Color) current.set(value as ColorInput)
      else listen((this[key] = new Color(value as ColorInput)), this.heard)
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
  /** Holds the graph `value` (a `MaterialGraph`, or its saved data), heard like a texture; none
   *  clears it. */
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
    if (next) this.graph = next
    else delete this.graph
  }
  /** Stops hearing what `key` held, unless another field of this material still holds it. */
  private release(key: string, held: unknown) {
    const texture = (held as Heard | null)?.isTexture
    if (!(held instanceof Observed) && !texture) return
    for (const other in this) if (other !== key && this[other] === held) return
    if (held instanceof Observed) unlisten(held, this.heard)
    else (held as Heard)._listeners?.unsubscribe(this.heard)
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
   *  volume, light function, post-process or decal material is of its own; every other kind of
   *  `'surface'`. @defaultValue "surface" */
  get domain(): MaterialDomain {
    if (this.kind === LIGHT_FUNCTION_MATERIAL_KIND) return 'lightFunction'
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
    forgetLightFunctionMaterial(this)
    this.graph?._listeners.unsubscribe(this.heard)
    this._listeners.clear()
  }
}

/** A new material of the kind of `material`, each of its parameters made its own by
 *  `copy` (`ownCopy`: what `clone` gives). */
export function copyMaterial(material: Material, copy: (value: unknown) => unknown = ownCopy) {
  const parameters: MaterialParameters = {}
  for (const [key, value] of Object.entries(material))
    if (key !== 'kind' && !MATERIAL_BOOKKEEPING.has(key)) parameters[key] = copy(value)
  return new Material(material.kind, parameters)
}
