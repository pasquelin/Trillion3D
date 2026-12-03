import type { SceneEnvironment } from '../core/environment.ts'
import type { ResolvedAtmosphere } from '../core/atmosphere.ts'
import type { Rgb } from '../core/atmosphereOptics.ts'
import { createAtmosphereBlock, createSunHold } from './atmosphereSun.ts'
import type { SceneLight } from './contracts.ts'
import { LIGHT_FIELD, baseOf } from './fields.ts'
import { createForwardHeader } from './forwardLight.ts'
import { packFogSun } from './fogSun.ts'

/** What the sun's blocks read of the light store, and how they write a light into it. */
type SunSources = {
  ids: readonly string[]
  records: ReadonlyMap<string, SceneLight>
  indexOf: ReadonlyMap<string, number>
  /** A light's rank, the order of adding (`lightRanks.ts`): what settles equals. */
  rankOf: (id: string) => number
  /** The packed lights: a new array when the table grows. */
  packed: () => Float32Array<ArrayBuffer>
  /** The buffer's header, over the packed lights' first words: a new view when the table grows. */
  header: () => Uint32Array<ArrayBuffer>
  /** The scene's environment, none until it is set. */
  environment: () => SceneEnvironment | undefined
  /** The air the lights go through: the environment's atmosphere, none where it is off
   *  (`SceneLightStore.setAirOn`). */
  atmosphere: () => ResolvedAtmosphere | undefined
  /** The environment's block, which holds the fog's sun. */
  environmentPacked: Float32Array<ArrayBuffer>
  /** Writes a light's declared fields into its slot. */
  write: (slot: number, light: SceneLight) => void
}

/** What `map` holds for `id`, none for none. */
const heldBy = <T>(map: ReadonlyMap<string, T>, id: string | undefined) =>
  id === undefined ? undefined : map.get(id)

/** Multiplies the colour of the light in `slot` of the packed lights by `tint`, per channel. */
function tintSlot(packed: Float32Array, slot: number, tint: Rgb) {
  const at = baseOf(slot) + LIGHT_FIELD.color
  for (let c = 0; c < 3; c++) packed[at + c] *= tint[c]
}

/**
 * THE COLOUR OF EACH LIGHT OF THE AIR THROUGH IT: the atmosphere's block written again and the
 * packed colour of each light held multiplied by the air's transmittance toward it, where there is
 * air. The lights tinted are kept, by index of the air, to be written again as declared when they
 * are no longer held, or the air is gone. With no air the block holds the lights of the air only
 * where `airless` says (the clouds light a medium by them).
 */
function createTints(
  sources: SunSources,
  air: ReturnType<typeof createAtmosphereBlock>,
  hold: ReturnType<typeof createSunHold>,
  airless: () => boolean,
) {
  const { records, indexOf, write } = sources
  let tinted: (string | undefined)[] = []
  return {
    /** Whether a light's colour carries the air's tint. */
    get any() {
      return tinted.some((id) => id !== undefined)
    },
    /** Writes the atmosphere's block and the tint of each light held. */
    apply() {
      const atmosphere = sources.atmosphere()
      for (const id of tinted) {
        const previous = heldBy(indexOf, id)
        if (previous !== undefined) write(previous, heldBy(records, id)!)
      }
      tinted = atmosphere ? [...hold.suns] : []
      const lit = !!atmosphere || airless()
      air.update(
        atmosphere,
        hold.suns.map((id) => (lit ? heldBy(records, id) : undefined)),
        hold.suns.map((id) => (lit ? heldBy(indexOf, id) : undefined)),
      )
      const packed = sources.packed()
      tinted.forEach((id, index) => {
        const slot = heldBy(indexOf, id)
        if (slot !== undefined) tintSlot(packed, slot, air.tints[index])
      })
    },
  }
}

/**
 * THE BLOCKS THE SUNS DECIDE: the atmosphere's block and the colour of each of the air's lights
 * through the air (`atmosphereSun.ts`), and the fog's sun in the environment's block
 * (`fogSun.ts`). The lights are held as lights are added, changed and removed, air or none; both
 * blocks are written again where a directional light or the environment changed — the atmosphere's
 * holds the lights of the air even with no air (`packAtmosphere`), the clouds read them there. The
 * directional light the forward readers take (`forwardLight.ts`) is chosen beside them.
 */
export function createSunBlocks(sources: SunSources) {
  const { records } = sources
  const air = createAtmosphereBlock()
  const hold = createSunHold(sources.ids, records, sources.rankOf)
  let airless = false
  const tints = createTints(sources, air, hold, () => airless)
  const forward = createForwardHeader(sources)
  /** The sun may have changed: the atmosphere's block and the fog's sun in the environment's follow. */
  const settle = () => {
    tints.apply()
    if (sources.environment()?.fog)
      packFogSun(heldBy(records, hold.fogSun), sources.environmentPacked)
  }
  /** Whether a capture of the sky reads the light `id`, its record and its slot: a light held for
   *  an index of the air — the atmosphere's block, the clouds it lights and shades, the air its
   *  maps and the clouds' shade —, or the sun the fog scatters where there is fog. */
  const reads = (id: string) =>
    hold.suns.includes(id) || (hold.fogSun === id && !!sources.environment()?.fog)
  return {
    /** The atmosphere's block as the GPU reads it, and its versions. */
    air,
    /** The record of the light held for the air's light `index` (0 or 1), none where there is none. */
    held: (index: number) => heldBy(records, hold.suns[index]),
    /** The slot of the directional light the forward readers take (`forwardLight.ts`), −1 without
     *  one. */
    get forwardSlot() {
      return forward.slot
    },
    /** Whether the block holds the lights of the air where there is no air: off until the clouds
     *  ask (`SceneLightStore.setAirlessSuns`). False where it was as asked. */
    setAirless(on: boolean) {
      if (on === airless) return false
      airless = on
      tints.apply()
      return true
    },
    reads,
    ...lightEvents(hold, forward, tints, settle, reads),
    /** The environment was set: the atmosphere follows where it is or was the sun's, the fog's sun
     *  always. */
    environmentChanged: settle,
  }
}

/** A light the store added, changed or removed, as the sun's blocks follow it (`createSunBlocks`):
 *  the lights held for the air (`hold`) and the forward readers' directional light (`forward`)
 *  told, both blocks written again (`settle`) where a directional light changed or a light moved
 *  into a tinted slot; each says whether a capture of the sky reads the light (`reads`). */
function lightEvents(
  hold: ReturnType<typeof createSunHold>,
  forward: ReturnType<typeof createForwardHeader>,
  tints: { readonly any: boolean },
  settle: () => void,
  reads: (id: string) => boolean,
) {
  return {
    /** A light was added, held in the store: whether a capture of the sky reads it (`reads`). */
    added(light: SceneLight) {
      hold.added(light)
      if (light.kind === 'directional') {
        forward.changed()
        settle()
      }
      return reads(light.id)
    },
    /** A light was changed (`previous` as it was, `next` held now): whether a capture of the sky
     *  read it or reads it now (`reads`) — whatever field changed, one added to a light later too. */
    changed(previous: SceneLight, next: SceneLight) {
      const read = reads(next.id)
      hold.changed(next)
      if (previous.kind === 'directional' || next.kind === 'directional') {
        forward.changed()
        settle()
      }
      return read || reads(next.id)
    },
    /** A light was removed from the store: whether a capture of the sky read it (`reads`). The last
     *  light taking its slot is none of that: it holds the same numbers in another place. */
    removed(light: SceneLight) {
      const read = reads(light.id)
      hold.removed(light.id)
      // The slots moved, the forward light's perhaps among them.
      if (light.kind === 'directional') forward.changed()
      else forward.moved()
      // A light that moved into the tinted slot overwrote its tint.
      if (light.kind === 'directional' || tints.any) settle()
      return read
    },
  }
}
