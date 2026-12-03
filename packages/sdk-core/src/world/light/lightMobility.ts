import type { Light } from './light.ts'
import { defineLightField } from './lightNumbers.ts'
import { DEFAULT_LIGHT_MOBILITY, type LightMobility } from '../../scene/light/contracts.ts'

/**
 * The mobility of the lights (`Light.mobility`), held as the set of the lights a page set against the
 * default (`DEFAULT_LIGHT_MOBILITY`) — few, so a map and not a field every light would carry.
 */
const SET = new WeakMap<Light, LightMobility>()

function hold(light: Light, value: LightMobility) {
  if (value === DEFAULT_LIGHT_MOBILITY) SET.delete(light)
  else SET.set(light, value)
}

export const lightMobility = {
  /** Takes what a page's parameters name. */
  take(light: Light, value: LightMobility | undefined) {
    if (value !== undefined) hold(light, value)
  },
  /** Gives `light` the mobility `source` has. */
  copy(light: Light, source: Light) {
    hold(light, source.mobility)
  },
  /** Defines `mobility` as an accessor of `proto`: a write is noted on the light and reaches the
   *  world at once. */
  define(proto: Light) {
    defineLightField(proto, 'mobility', (light) => SET.get(light) ?? DEFAULT_LIGHT_MOBILITY, hold)
  },
}
