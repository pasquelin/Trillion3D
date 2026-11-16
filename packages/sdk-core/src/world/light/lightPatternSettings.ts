import type { SceneLight } from '../../scene/light/contracts.ts'
import { LIGHT_PATTERN_DEFAULTS } from '../../scene/light/lightPattern.ts'
import { lightPatternIdOf } from '../material/lightPatternMaterial.ts'
import type { Material } from '../material/material.ts'
import { Vector3 } from '../math/vector3.ts'
import { listen } from '../observed.ts'
import type { Light } from './light.ts'
import { defineLightField, lightChanged } from './lightNumbers.ts'

/** What a page may pass to a light about its light pattern. */
export interface LightPatternParameters {
  /** The light pattern material the light's colour is multiplied by, point by point. */
  lightPattern?: Material | null
  /** The scale of the projection in metres a tile: `x` along the light's up, `y` along its
   *  right, `z` along its direction; 10.24 on each by default. */
  lightPatternScale?: readonly [number, number, number]
  /** The distance in metres from the eye past which the light pattern has faded, over a fifth of
   *  it, to `lightPatternDisabledBrightness`; 1000 by default. */
  lightPatternFadeDistance?: number
  /** The brightness of the light where its light pattern is faded out; 0.5 by default. */
  lightPatternDisabledBrightness?: number
  /** A rectangle light's light pattern cone, the half-angle in degrees, at most 89; 0, the
   *  default, lays it flat on the face's plane. */
  lightPatternConeAngle?: number
}

declare module './light.ts' {
  interface Light {
    /** The light pattern material the light's colour is multiplied by, point by point, one per
     *  light; none, `null`. A write reaches the world at once. */
    lightPattern: Material | null
    /** The light pattern's scale in metres a tile (`[up, right, along]`); 10.24 on each. Change it
     *  in place with `set`. */
    readonly lightPatternScale: Vector3
    /** The distance in metres from the eye past which the light pattern has faded over a fifth of
     *  it to `lightPatternDisabledBrightness`; 1000. @defaultValue 1000 @unit metres */
    lightPatternFadeDistance: number
    /** The brightness of the light where its light pattern is faded out; 0.5. @defaultValue 0.5 */
    lightPatternDisabledBrightness: number
    /** A rectangle's light pattern cone, its half-angle in degrees, at most 89; 0, the default,
     *  lays it flat on the face's plane. @defaultValue 0 @unit degrees */
    lightPatternConeAngle: number
  }
}

/** What a light holds of its light pattern: few lights hold any, so a map and not fields each
 *  light would carry. */
interface State {
  material: Material | null
  readonly scale: Vector3
  fadeDistance: number
  disabledBrightness: number
  coneAngle: number
  /** Removes the hearing of the material's writes, while the light is in a world. */
  stop?: () => void
}
const STATES = new WeakMap<Light, State>()

/** The state of `light`, made with the reference's defaults on its first use. */
function stateOf(light: Light): State {
  let state = STATES.get(light)
  if (!state) {
    const [x, y, z] = LIGHT_PATTERN_DEFAULTS.scale
    state = {
      material: null,
      scale: new Vector3(x, y, z),
      fadeDistance: LIGHT_PATTERN_DEFAULTS.fadeDistance,
      disabledBrightness: LIGHT_PATTERN_DEFAULTS.disabledBrightness,
      coneAngle: LIGHT_PATTERN_DEFAULTS.coneAngle,
    }
    STATES.set(light, state)
    listen(state.scale, () => lightChanged(light))
  }
  return state
}

/** Writes into `record` the light pattern `light` wears: the material's id, and each setting that
 *  differs from its default (`LIGHT_PATTERN_DEFAULTS`), as the record holds them. A light that wears
 *  none adds nothing. */
export function record(light: Light, into: SceneLight) {
  const state = STATES.get(light)
  if (!state?.material) return
  const { scale, fadeDistance, coneAngle, disabledBrightness } = LIGHT_PATTERN_DEFAULTS
  into.lightPattern = lightPatternIdOf(state.material)
  if (!state.scale.equals({ x: scale[0], y: scale[1], z: scale[2] }))
    into.lightPatternScale = state.scale.toArray()
  if (state.fadeDistance !== fadeDistance) into.lightPatternFadeDistance = state.fadeDistance
  if (state.disabledBrightness !== disabledBrightness)
    into.lightPatternDisabledBrightness = state.disabledBrightness
  if (light.kind === 'rectArea' && state.coneAngle !== coneAngle)
    into.lightPatternConeAngle = state.coneAngle
}

/** Hears the writes of the material `light` wears while it is in a world (`on`), else not: out of
 *  one, a material holds no reference to the light. */
export function hear(light: Light, on: boolean) {
  const state = STATES.get(light)
  if (!state) return
  state.stop?.()
  state.stop = on ? state.material?._listeners.subscribe(() => lightChanged(light)) : undefined
}

/** Gives `light` the material `material`. */
function wear(light: Light, material: Material | null) {
  const state = stateOf(light)
  if (material) lightPatternIdOf(material)
  if (state.material === material) return
  state.material = material
  hear(light, !!light._link)
}

/** Gives `light` the light pattern settings `p` names; the others stay at their defaults. */
export function take(light: Light, p: LightPatternParameters) {
  if (p.lightPattern) wear(light, p.lightPattern)
  if (p.lightPatternScale) stateOf(light).scale.set(...p.lightPatternScale)
  if (p.lightPatternFadeDistance !== undefined)
    stateOf(light).fadeDistance = p.lightPatternFadeDistance
  if (p.lightPatternDisabledBrightness !== undefined)
    stateOf(light).disabledBrightness = p.lightPatternDisabledBrightness
  if (p.lightPatternConeAngle !== undefined) stateOf(light).coneAngle = p.lightPatternConeAngle
}

/** Gives `light` the light pattern settings `source` has. */
export function copy(light: Light, source: Light) {
  const from = stateOf(source)
  wear(light, from.material)
  stateOf(light).scale.copy(from.scale)
  Object.assign(stateOf(light), {
    fadeDistance: from.fadeDistance,
    disabledBrightness: from.disabledBrightness,
    coneAngle: from.coneAngle,
  })
}

const SCALARS = [
  'lightPatternFadeDistance',
  'lightPatternDisabledBrightness',
  'lightPatternConeAngle',
] as const
const FIELD_OF = {
  lightPatternFadeDistance: 'fadeDistance',
  lightPatternDisabledBrightness: 'disabledBrightness',
  lightPatternConeAngle: 'coneAngle',
} as const

/** Defines the light pattern settings as accessors of `proto`: a write is noted on the light and
 *  reaches the world at once. */
export function define(proto: Light) {
  Object.defineProperty(proto, 'lightPattern', {
    get(this: Light) {
      return STATES.get(this)?.material ?? null
    },
    set(this: Light, value: Material | null) {
      wear(this, value ?? null)
      lightChanged(this)
    },
  })
  Object.defineProperty(proto, 'lightPatternScale', {
    get(this: Light) {
      return stateOf(this).scale
    },
  })
  for (const name of SCALARS)
    defineLightField(
      proto,
      name,
      (light) => stateOf(light)[FIELD_OF[name]],
      (light, value: number) => (stateOf(light)[FIELD_OF[name]] = value),
    )
}
