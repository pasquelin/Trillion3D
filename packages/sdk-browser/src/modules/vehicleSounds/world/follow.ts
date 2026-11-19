import { VEHICLE_SOUNDS_RULES } from '../../../../../sdk-core/src/contracts/vehicleSoundsOptions.ts'
import { ruleFields } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { FamilyValues } from '../../../../../sdk-core/src/runtime/settingFamilies.ts'
import {
  holdVehicleSounds,
  writeVehicleSoundsSettings,
  type VehicleSoundsStore,
} from '../../../../../sdk-core/src/modules/vehicleSounds/store/engine.ts'
import type { WorldSettings } from '../../../session/world/settings.ts'

/** The settings the vehicles are voiced by: the family whole. */
const FIELDS = ruleFields(VEHICLE_SOUNDS_RULES)

/**
 * A world's vehicle sounds (`store`) bound to it: found by its scene — a vehicle's tick finds them
 * from its body (`vehicleSoundsOf`) —, read on its clock (`clock`, the world's time in its slot)
 * and voiced by its settings, written again whenever one of them changes
 * (`writeVehicleSoundsSettings`).
 */
export function followWorldVehicleSounds(
  store: VehicleSoundsStore,
  scene: object,
  settings: WorldSettings,
  clock: Float64Array,
) {
  store.clock = clock
  holdVehicleSounds(scene, store)
  const write = () => {
    const values = {} as Record<string, number>
    for (const name of FIELDS) values[name] = settings.get(name)
    writeVehicleSoundsSettings(store, values as FamilyValues<'vehicleSounds'>)
  }
  write()
  for (const name of FIELDS) settings.watch(name, write)
}
