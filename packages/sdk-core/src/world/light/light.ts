import type { AtmosphereSunIndex, LightMobility } from '../../scene/light/contracts.ts'
import type { LightUnits } from '../../scene/light/lightUnits.ts'
import type { LightParameters } from './lightParameters.ts'
import { Object3D } from '../object/object3d.ts'
import { Color } from '../math/color.ts'
import { Vector3, readVec3 } from '../math/vector3.ts'
import { listen, unlisten } from '../observed.ts'
import { noteNodeWrite } from '../../scene/core/nodeEdits.ts'
import {
  copySwitches,
  copyTint,
  defineSwitches,
  takeSwitches,
  takeTint,
  tintOf,
} from './lightAirSettings.ts'
import * as lightPattern from './lightPatternSettings.ts'
import * as lightShaft from './lightShaftSettings.ts'
import * as lightCloudShadow from './lightCloudShadowSettings.ts'
import * as lightShadow from './lightShadowSettings.ts'
import * as lightContactShadow from './lightContactShadowSettings.ts'
import {
  defineWritable,
  initialNumbers,
  lightChanged,
  NUMBERS,
  type LightNumber,
} from './lightNumbers.ts'
import { copyLamp, defineLampSettings, takeLamp } from './lightLampSettings.ts'
import { lightFlag } from './lightFlags.ts'
import { lightMobility } from './lightMobility.ts'
import { defineLightGroups } from './lightChannels.ts'
import {
  copySource,
  defineSourceSettings,
  hearPicture,
  takeSource,
  wearProfile,
  wornProfileId,
} from './lightSourceSettings.ts'
import type { Texture } from '../texture/texture.ts'
import type { LightProfile } from './lightProfile.ts'
import type { LightGroups } from '../../contracts/lightGroupsAbi.ts'
import { defineRenamedFields } from '../../contracts/renamedNames.ts'
import { checkerOf, checkOptions, defineStore, storeOf } from '../fields/fieldCheck.ts'

export type { LightParameters }

/** The checks of the fields a light's own accessors below hold, each kind read once
 *  (`fieldCheck.ts`). */
const checkProfile = checkerOf('Light', 'iesProfile'),
  checkSunIndex = checkerOf('Light', 'atmosphereSunIndex'),
  checkFogShadow = checkerOf('Light', 'shadowsFog')

/** The kinds placed by a direction: a sky's is its position seen from the origin. */
const AIMED = new Set(['directional', 'spot', 'hemisphere'])
const point = new Vector3()
/** Whether a light may be the sun of the atmosphere, on by default (`Light.atmosphereSun`). */
const atmosphereSun = lightFlag('atmosphereSun', true)
/** Whether translucent surfaces may cast into the light's classic shadow maps, on by default (`Light.castTranslucentShadows`). */
const castTranslucentShadows = lightFlag('castTranslucentShadows', true)
/** The lights a page set to the atmosphere's second light (`Light.atmosphereSunIndex`): few, as the
 *  lights left out of the candidates. */
const SUN_INDEX = new WeakMap<Light, AtmosphereSunIndex>()
/** The lights set against their kind's default `shadowsFog`. */
const FOG_SHADOW = new WeakMap<Light, boolean>()

/**
 * A light placed in the scene. Its numbers are accessors: a write reaches the world's light
 * store at once. Directional and spot lights aim at `target`, a node of its own that the page
 * may move or parent like any other; `lookAt` moves it.
 */
export class Light extends Object3D {
  /** Always `true`: tells a light apart from any other object. */
  get isLight(): true {
    return true
  }
  /** Whether the light casts shadows: on unless set `false`. @defaultValue true */
  override get castShadow() {
    return super.castShadow
  }
  override set castShadow(value: boolean) {
    super.castShadow = value
  }
  /** The light's colour, white by default; change it in place with `set`, or announce channels
   *  written straight with `needsUpdate = true`. @defaultValue [1, 1, 1] */
  readonly color: Color
  /** A hemisphere light's colour from below, black by default. @defaultValue [0, 0, 0] */
  readonly groundColor: Color
  /** The node a directional or spot light shines at; move it to aim the light. */
  readonly target = new Object3D()
  /** A probe's coefficients (`LightParameters.sh`); written in place, then `needsUpdate`. */
  sh: number[] | null = null
  readonly _values: Record<LightNumber, number>
  /** How strong the light is, a write reaching the world at once: lux for a directional light, a
   *  number in `intensityUnits` for a point, spot or rectangle light. Absent from the parameters,
   *  10 lux for a directional light, 5000 unitless for a lamp, the light of 8 candelas written in
   *  its unit (`defaultIntensityOf`: an EV of 3, 8 candelas over its area in nits), 1 for the
   *  others.
   *  @defaultValue 5000 */
  declare intensity: number
  /** The unit a point, spot or rectangle light's `intensity` is written in (`LIGHT_UNITS`):
   *  `'unitless'` by default; any other value is refused with the `TypeError` of `Fields.set`, the
   *  light unchanged. A write reaches the world at once and keeps the number: the light's strength changes with it.
   *  @defaultValue "unitless" */
  declare intensityUnits: LightUnits
  /** How far a point or spot light reaches; 0, the default, means no limit. @defaultValue 0 */
  declare distance: number
  /** Half the opening of a spot light's inner cone, in radians, where the light is whole; 0 by
   *  default, the light fades across the whole cone. Held a milliradian short of the outer cone.
   *  @defaultValue 0 @unit radians */
  declare innerConeAngle: number
  /** Half the opening of a spot light's outer cone, in radians, where the light fades to nothing;
   *  44° by default. @defaultValue 0.767944870877505 @unit radians */
  declare outerConeAngle: number
  /** Width of a rectangle light, in metres; 0.64 by default. @defaultValue 0.64 @unit metres */
  declare width: number
  /** Height of a rectangle light, in metres; 0.64 by default. @defaultValue 0.64 @unit metres */
  declare height: number
  /** Radius of the emitting sphere, 0 by default, a point; `emitterRadius` in the engine's store.
   *  @defaultValue 0 */
  declare radius: number
  /** Length of the tube along the light's local y, in metres, 0 by default, a sphere or a point;
   *  `emitterLength` in the store. @defaultValue 0 @unit metres */
  declare tubeLength: number
  /** Soft radius of the source, in metres, none by default; `emitterSoftRadius` in the store.
   *  @defaultValue 0 @unit metres */
  declare softRadius: number
  /** The exponent of a point or spot light's fall-off where `inverseSquared` is off; 8.
   *  @defaultValue 8 */
  declare radialExponent: number
  /** The share of its diffuse light the light gives, from 0 to 1; 1. @defaultValue 1 */
  declare diffuseShare: number
  /** The share of its specular light the light gives, from 0 to 1; 1. @defaultValue 1 */
  declare specularShare: number
  /** Point, spot and rect only: how much the light's strength is divided by the image's exposure, from 0 to 1; 0, the
   *  light keeps its strength whatever the exposure (`SceneLight.inverseExposureBlend`).
   *  @defaultValue 0 */
  declare inverseExposureBlend: number
  /** Point, spot and rect only: the distance from a perspective view, in metres, past which the light is left out of the image, its lighting and
   *  its shadow (`SceneLight.maxDrawDistance`); 0, the default, no limit. @defaultValue 0
   *  @unit metres */
  declare maxDrawDistance: number
  /** Whether a point or spot light falls off as the inverse square of the distance, windowed by its
   *  `distance`; `true` by default. A write reaches the world at once. @defaultValue true */
  declare inverseSquared: boolean
  /** Angular radius of a directional light's disk, in radians: its soft shadow's size; 0 gives hard
   *  shadows. A sun defaults to the solar disk, 0.5357° across (`LIGHT_SETTINGS.sunAngularRadius`),
   *  every other kind to 0. @defaultValue 0 @unit radians */
  declare angularRadius: number
  /** Directional only: the soft angle of the source's disk, in degrees from 0 up to 180 (`SceneLight.softAngle`); 0 by default.
   *  @defaultValue 0 @unit degrees */
  declare softAngle: number
  /** How the four layers of the light's hair deep shadow are spread, from 0 (evenly) to 1 (near the front) (`SceneLight.hairDeepShadowLayerDistribution`); 0.5 by default.
   *  @defaultValue 0.5 */
  declare hairDeepShadowLayerDistribution: number
  /** How much of the light the volumetric fog and the clouds scatter: 0 leaves it out of both; 1.
   *  @defaultValue 1 */
  declare fogScattering: number
  /** The factor on the resolution a point, spot or rectangle light's shadow is given
   *  (`SceneLight.shadowResolutionScale`); 1 by default, 0 takes the shadow away.
   *  @defaultValue 1 */
  declare shadowResolutionScale: number
  /** The temperature, in kelvin, of the black body the light's colour follows when `useTemperature`
   *  is on (`SceneLight.temperatureKelvin`); 6500, white, by default. @defaultValue 6500
   *  @unit kelvin */
  declare temperatureKelvin: number
  /** Directional only: the light's priority for the one directional light the forward readers take
   *  — the translucent surfaces' cloud shade, the volumetric fog (`SceneLight.forwardShadingPriority`):
   *  a whole number of at least 0, the highest chosen, equals going to the brightest; 0 by default.
   *  A write reaches the world at once; any other value is refused with the `TypeError` of `Fields.set`.
   *  @defaultValue 0 */
  declare forwardShadingPriority: number
  /** Whether the light's colour is multiplied by the colour of a black body at `temperatureKelvin`;
   *  off by default. A write reaches the world at once. @defaultValue false */
  declare useTemperature: boolean
  /** Directional only: whether the light's shadow also shades the air, the haze and the sky's
   *  march reading it along their rays (`SceneLight.shadowsAir`); off by default.
   *  @defaultValue false */
  declare shadowsAir: boolean
  /** Directional only: whether the air's transmittance toward the light is read for each surface
   *  point (`SceneLight.transmittancePerPixel`); off by default. @defaultValue false */
  declare transmittancePerPixel: boolean
  /** Whether the light shines through the subsurface-profile surfaces it shadows (`SceneLight.transmission`);
   *  off by default, and acting on a light that casts a shadow and is not `'static'` alone.
   *  @defaultValue false */
  declare transmission: boolean
  /** Whether the light draws a deep shadow of the hair strands it reaches (`SceneLight.castHairDeepShadow`); off by default.
   *  @defaultValue false */
  declare castHairDeepShadow: boolean
  /** The factor on the constant depth bias of the light's classic shadow (`shadowVirtualEnable` off), from 0 to 4 (`SceneLight.shadowBias`):
   *  more pushes the shadow off its casters, against a surface shadowing itself; the paged shadow maps place their own. A write reaches
   *  the world at once. @defaultValue 0.5 */
  declare shadowBias: number
  /** The factor on the slope depth bias of the light's classic shadow, from 0 to 4 (`SceneLight.shadowSlopeBias`): the bias a surface
   *  grazing the light takes. @defaultValue 0.5 */
  declare shadowSlopeBias: number
  /** How much the filter of the light's classic shadow is sharpened, from 0 to 1 (`SceneLight.shadowSharpen`): its penumbra is narrowed
   *  around its middle, eight times at 1; 0 leaves it as filtered. @defaultValue 0 */
  declare shadowSharpen: number
  /** Rect only: the angle, in degrees from 0 to 90, its four barn doors open away from the face's normal (`SceneLight.barnDoorAngle`):
   *  the doors shade the face from the points they stand between it and, 0 narrowing the beam the most; from 88 up they lie flat and
   *  shade nothing. @defaultValue 88 @unit degrees */
  declare barnDoorAngle: number
  /** Rect only: the length of each barn door, in metres, at least 0 (`SceneLight.barnDoorLength`); 0 shades nothing.
   *  @defaultValue 0.2 @unit metres */
  declare barnDoorLength: number
  /** Point, spot and rect only, beside a `maxDrawDistance`: the distance, in metres, before it over which the light and its shadow fade
   *  out as the view nears it (`SceneLight.maxDistanceFadeRange`); 0 cuts the light whole at its draw distance. @defaultValue 0
   *  @unit metres */
  declare maxDistanceFadeRange: number
  /** The light groups the light is in (`{ channel0, channel1, channel2 }`, each true or false):
   *  it lights the surfaces of an object, and its shadow holds the object, only where the two share a
   *  channel (`Object3D.lightGroups`). Channel 0 alone by default; written whole, it reaches the
   *  world at once. @defaultValue {"channel0": true, "channel1": false, "channel2": false} */
  declare lightGroups: Readonly<LightGroups>
  /** Point and spot only: the light profile that shapes its light, read toward its `target` and round its node's own up. Written, a
   *  profile a page read from an IES file (`loader.lightProfile`), or the id of one a cache holds (`SceneLight.iesProfile`: an
   *  imported light's is the profile file its cache holds); read, the id of the one it wears, a profile read's own
   *  (`LightProfile.id`). A read profile's id written to any lamp makes it wear that profile; `null` for none. An id of no
   *  character is refused with the `TypeError` of `Fields.set`, written or given to its maker. @defaultValue null */
  get iesProfile(): string | null {
    return wornProfileId(this)
  }
  set iesProfile(profile: string | LightProfile | null) {
    wearProfile(this, checkProfile(profile))
  }
  /** Beside an `iesProfile`: whether the light's intensity is its profile's brightness (`iesBrightness`) times `iesBrightnessScale`, in
   *  its unit, in place of `intensity` (`SceneLight.useIesBrightness`). @defaultValue false */
  declare useIesBrightness: boolean
  /** Beside an `iesProfile` and `useIesBrightness`: the factor on the profile's brightness, at least 0. @defaultValue 1 */
  declare iesBrightnessScale: number
  /** Beside an `iesProfile` id: the profile's brightness, its greatest candela, as its cache's lights carry it; 0 for none, the light
   *  then keeps its `intensity`. A profile read carries its own (`LightProfile.brightness`). @defaultValue 0
   *  @unit candela */
  declare iesBrightness: number
  /** Rect only: the texture whose picture the rectangle's light is multiplied by where it lights (`SceneLight.sourceTexture`): a window,
   *  a screen, a gobo; its left-to-right axis runs along the node's x, its top edge toward its y. Its image is drawn into the world's
   *  atlas of the rectangles' pictures, again at each write of the texture (`needsUpdate`); `null` for none. @defaultValue null */
  declare sourceTexture: Texture | null

  /** Which kind of light this is: `'point'`, `'spot'`, `'directional'`… */
  readonly kind: string
  /** The kind of node, its light's kind and `Light`: `'pointLight'`, `'directionalLight'`…
   *  @defaultValue "pointLight" */
  declare readonly type: string
  /** What its colours and its target's place call while it is in a world; made on its first entry. */
  declare private _heard?: () => void
  /**
   * @param kind - The kind it is made as: `'point'`, `'spot'`, `'directional'`…
   * @param parameters - Its values by name, each field checked as a write by name checks it, with
   *   its very error, before anything is made, not even the node's slot; one of none (`undefined`,
   *   `null`) left out, at its default.
   */
  constructor(kind: string, parameters: LightParameters = {}) {
    const p = checkOptions('Light', parameters)
    super()
    this.kind = kind
    this.type = `${kind}Light`
    this.color = new Color(p.color ?? 0xffffff)
    this.groundColor = new Color(p.groundColor ?? 0x000000)
    // A colour written is noted on the light, in a world or not: a watch reads the light it names,
    // not the colour.
    const noted = () => noteNodeWrite(this)
    listen(this.color, noted)
    listen(this.groundColor, noted)
    this._values = initialNumbers(kind, p)
    takeSwitches(this, p)
    takeLamp(this, p)
    takeTint(this, p.sunDiskTint)
    lightPattern.take(this, p)
    lightShaft.take(this, p)
    lightCloudShadow.take(this, p)
    lightShadow.take(this, p)
    lightContactShadow.take(this, p)
    takeSource(this, p)
    if (p.shadowsFog !== undefined) this.setFogShadow(p.shadowsFog)
    atmosphereSun.take(this, p.atmosphereSun)
    castTranslucentShadows.take(this, p.castTranslucentShadows)
    lightMobility.take(this, p.mobility)
    // Checked with every option above (`checkOptions`): held through the fields' stores.
    if (p.lightGroups) storeOf(this, 'lightGroups')!.call(this, p.lightGroups as never)
    if (p.atmosphereSunIndex !== undefined) this.setSunIndex(p.atmosphereSunIndex)
    if (p.position) this.position.set(...readVec3(p.position))
    else if (AIMED.has(kind)) this.position.set(0, 1, 0)
    if (p.sh) this.sh = Array.from(p.sh)
    if (p.target) this.target.position.set(...readVec3(p.target))
    storeOf(this, 'castShadow')!.call(this, (p.castShadow ?? true) as never)
  }
  /** How the light is meant to move and be lit: `'static'` (baked, it casts no dynamic shadow),
   *  `'stationary'` (it does not move; its colour and intensity may change) or `'movable'` (fully
   *  dynamic); `'stationary'` by default, every kind's. Any other value is refused with the
   *  `TypeError` of `Fields.set`. A write reaches the world at once. @defaultValue "stationary" */
  declare mobility: LightMobility
  /** Whether a directional light may be the sun of the sky module's atmosphere (`scene.sky`): of
   *  the lights that may, the brightest is; `true` by default. A write reaches the world at once.
   *  @defaultValue true */
  declare atmosphereSun: boolean
  /** Whether translucent objects that cast a volumetric translucent shadow (`Object3D.castVolumetricTranslucentShadow`) cast it into this light's
   *  classic shadow maps (`shadowVirtualEnable` off, `translucentObjectShadows` on); `true` by default. A write reaches the world at once.
   *  @defaultValue true */
  declare castTranslucentShadows: boolean
  /** Which of the atmosphere's two lights this directional light may be, 0 or 1 (a sun and a moon,
   *  or two suns): of the lights that may be one, the brightest is held for each index; 0 by
   *  default. Any other value is refused with the `TypeError` of `Fields.set`. A write reaches the
   *  world at once. @defaultValue 0 */
  get atmosphereSunIndex(): AtmosphereSunIndex {
    return SUN_INDEX.get(this) ?? 0
  }
  set atmosphereSunIndex(value: AtmosphereSunIndex) {
    this.setSunIndex(checkSunIndex(value) as AtmosphereSunIndex)
    lightChanged(this)
  }
  /** Directional only: the colour the sun's disk in the sky is multiplied by, linear; white by
   *  default. Change it in place with `set`. @defaultValue [1, 1, 1] */
  get sunDiskTint(): Color {
    return tintOf(this)
  }
  /** Whether the light's shadow also shadows the volumetric fog; a directional light's does by
   *  default, the other kinds' do not. @defaultValue false */
  get shadowsFog() {
    return FOG_SHADOW.get(this) ?? this.kind === 'directional'
  }
  set shadowsFog(value: boolean) {
    this.setFogShadow(checkFogShadow(value) as boolean)
    lightChanged(this)
  }
  /** Holds `value`, checked already: by its accessor, by its maker (`fieldCheck.ts`), by the light
   *  it is copied from or when its animation was bound. */
  private setFogShadow(value: boolean) {
    if (value === (this.kind === 'directional')) FOG_SHADOW.delete(this)
    else FOG_SHADOW.set(this, value)
  }
  /** Holds `value`, checked already. */
  private setSunIndex(value: AtmosphereSunIndex) {
    if (value === 0) SUN_INDEX.delete(this)
    else SUN_INDEX.set(this, value)
  }
  // The unchecked stores of the fields its own accessors above hold (`defineStore`).
  static {
    const proto = Light.prototype
    defineStore(proto, 'iesProfile', function (this: Light, profile: string | LightProfile | null) {
      wearProfile(this, profile)
    })
    defineStore(proto, 'atmosphereSunIndex', function (this: Light, value: AtmosphereSunIndex) {
      this.setSunIndex(value)
      lightChanged(this)
    })
    defineStore(proto, 'shadowsFog', function (this: Light, value: boolean) {
      this.setFogShadow(value)
      lightChanged(this)
    })
  }
  /** Only a light in a world hears its colours and its target's place: out of one, they hold no
   *  reference to it, and a write reaches nothing. */
  protected override linked(inWorld: boolean) {
    const heard = (this._heard ??= () => this._link?.content(this))
    lightPattern.hear(this, inWorld)
    hearPicture(this, inWorld)
    for (const value of [this.color, this.groundColor, this.target.position])
      if (inWorld) listen(value, heard)
      else unlisten(value, heard)
  }
  protected override get looksDownNegativeZ() {
    return true
  }
  protected override blank(): this {
    return new Light(this.kind) as this
  }
  /** Takes `source`'s node values and, from a light, its numbers, colours, coefficients and aim;
   *  its own `kind` stays. */
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    if (!(source instanceof Light)) return this
    ;(this as { _values: Light['_values'] })._values = { ...source._values }
    atmosphereSun.copy(this, source)
    castTranslucentShadows.copy(this, source)
    lightMobility.copy(this, source)
    this.setSunIndex(source.atmosphereSunIndex)
    this.setFogShadow(source.shadowsFog)
    copySwitches(this, source)
    copyLamp(this, source)
    copyTint(this, source)
    lightPattern.copy(this, source)
    lightShaft.copy(this, source)
    lightCloudShadow.copy(this, source)
    lightShadow.copy(this, source)
    lightContactShadow.copy(this, source)
    copySource(this, source)
    this.color.copy(source.color)
    this.groundColor.copy(source.groundColor)
    this.sh = source.sh && [...source.sh]
    this.target.position.copy(source.target.position)
    this._link?.content(this)
    return this
  }
  /** `light.needsUpdate = true` after writing `sh` in place, or a colour's `r`, `g`, `b` straight:
   *  the write is counted (`nodeWrites`), and the world and the scene watch read it again. Only a
   *  write of `true` is heard; it always reads `false`. @defaultValue false */
  set needsUpdate(_value: boolean) {
    lightChanged(this)
  }
  get needsUpdate() {
    return false
  }
  /** Aims the light at a world point: a directional or spot light moves its `target` there — its
   *  direction reads from it —, and the node turns too, which is what a rectangle faces by. */
  override lookAt(x: number | { x: number; y: number; z: number }, y = 0, z = 0) {
    super.lookAt(x, y, z)
    if (typeof x === 'number') point.set(x, y, z)
    else point.set(x.x, x.y, x.z)
    this.target.parent?.worldToLocal(point)
    this.target.position.copy(point)
  }
}

defineSwitches(Light.prototype)
defineLampSettings(Light.prototype)
atmosphereSun.define(Light.prototype)
castTranslucentShadows.define(Light.prototype)
lightMobility.define(Light.prototype)
defineLightGroups(Light.prototype)
lightPattern.define(Light.prototype)
lightShaft.define(Light.prototype)
lightCloudShadow.define(Light.prototype)
lightShadow.define(Light.prototype)
lightContactShadow.define(Light.prototype)
defineSourceSettings(Light.prototype)
defineWritable(Light.prototype, NUMBERS, (light) => light._values)
// A light's field written under the name it had before it was renamed (`light.lightPattern`) is its
// field under the new one, said once; a node's old names it inherits (`defineRenamedFields`).
defineRenamedFields(Light.prototype)

/** A member building one kind of light. */
const kind = (name: string) => (p?: LightParameters) => new Light(name, p)
/** The `light` family: each kind placed as a node of the scene. Each member checks the options it
 *  is given as a write by name checks them (`Fields.set`), and refuses one with its `TypeError`
 *  before it makes anything (`light.spot({ outerConeAngle: -1 })`: `light.outerConeAngle: must be a
 *  finite number above 0, got -1`), as a typed write of the field is refused
 *  (`spot.outerConeAngle = -1`); an option of none is its default. */
export const light = {
  /** A light that reaches everything evenly, from no direction. */
  ambient: kind('ambient'),
  /** A light from very far away, like the sun: every ray goes the same way. */
  directional: kind('directional'),
  /** A light from one point, like a bulb, shining every way. */
  point: kind('point'),
  /** A light from one point, shining through a cone, like a torch. */
  spot: kind('spot'),
  /** A sky colour from above and a ground colour from below. */
  hemisphere: kind('hemisphere'),
  /** A glowing rectangle, like a lit panel or a screen. */
  rectArea: kind('rectArea'),
  /** Light measured around a point and given back to what is near it. */
  probe: kind('probe'),
}
