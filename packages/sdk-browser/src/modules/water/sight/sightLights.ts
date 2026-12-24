import type { Light } from '../../../../../sdk-core/src/world/light/light.ts'
import { lampCasts } from '../../../../../sdk-core/src/world/light/lightRecord.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { isLightNode } from '../../../scene/host/graph/kinds.ts'
import { rootedUnder } from '../../../scene/host/world/rooted.ts'
import type { Engine } from '../../../session/engine/types.ts'
import type { LightsAhead } from '../../../session/world/lights.ts'

/** Calls `read` on each shown lamp that casts shadows, the scene's then the sky module's, as they
 *  stand ahead of the lights' sync, until it answers true; whether it did. */
function someCasting(lights: LightsAhead, read: (light: Light) => boolean) {
  for (const node of lights.holders)
    if (isLightNode(node) && lampCasts(node) && rootedUnder(node, null, true) && read(node))
      return true
  for (const light of lights.moduleSky().lights) if (lampCasts(light) && read(light)) return true
  return false
}

const anyLight = () => true

/** Whether a shown light casts shadows. */
export const lightCasts = (lights: LightsAhead) => someCasting(lights, anyLight)

const eye = new Vector3(),
  aim = new Vector3()

/** How far the light of a directional light falls, a metre of its way (the `direction` of its
 *  record, `lampRecord`). */
function fallOf(light: Light) {
  light.getWorldPosition(eye)
  const way = light.target.getWorldPosition(aim).sub(eye).length()
  return way > 0 ? -aim.y / way : 1
}

/**
 * Reads how far the light of the sun the light patterns of the water are planned for falls, a metre
 * of its way: the first the session's store holds of those that cast (`planImageCaustics`), `engine`
 * the one of that session, none before it; 0 without one. One the store does not hold yet
 * comes after those it holds. A read allocates nothing.
 */
export function createSunFall(engine: () => Pick<Engine, 'lightSlot'> | undefined) {
  let lights: LightsAhead, sun: Light | undefined, first: number
  const read = (light: Light) => {
    if (light.kind !== 'directional') return false
    const held = lights.stored.get(light),
      slot = (held && engine()?.lightSlot(held.id)) ?? -1,
      at = slot < 0 ? Infinity : slot
    if (!sun || at < first) {
      sun = light
      first = at
    }
    return false
  }
  return (of: LightsAhead) => {
    lights = of
    sun = undefined
    someCasting(of, read)
    const fall = sun ? fallOf(sun) : 0
    sun = undefined // holds no light of the page's
    return fall
  }
}
