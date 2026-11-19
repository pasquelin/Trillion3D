import { VEHICLE_SOUNDS_RULES, type VehicleSoundsField } from '../contracts/vehicleSoundsOptions.ts'
import { ruleProperties } from './settingProperties.ts'

/** What each setting of the vehicles' sounds means (`../contracts/vehicleSoundsOptions.ts`). */
const VEHICLE_SOUNDS_MEANINGS: Readonly<Record<VehicleSoundsField, string>> = {
  vehicleSoundsVolume:
    "The level of every vehicle sound of the world, its engines', tyres' and knocks' together.",
  vehicleSoundsEngineVolume: "The level of the vehicles' engines.",
  vehicleSoundsTyreVolume:
    "The level of the vehicles' tyres: their squeal as they slide and their roll on the ground.",
  vehicleSoundsImpactVolume:
    "The level of the knocks of the vehicles' bodies against what they strike.",
  vehicleSoundsImpactMinSpeed:
    "Metres per second a contact changes a vehicle's body's speed by (its impulse over the body's mass) under which no knock is heard.",
  vehicleSoundsImpactFullSpeed:
    "Metres per second a contact changes a vehicle's body's speed by at which its knock is heard at full level, a smaller one the more quietly; 15.6 m/s is the 56 km/h of a frontal crash test.",
  vehicleSoundsDistance:
    'Metres from a vehicle past which it is no longer heard, its level falling by the inverse distance law (6 dB each time the distance doubles) out to there.',
  vehicleSoundsDoppler:
    "How strongly the vehicles' pitch follows their speed and the listener's along the line between them (the Doppler effect): 1 as the air does, 0 not at all.",
}

/** The schema of the vehicles' sounds' settings, by their field. */
export const vehicleSoundsProperties = () =>
  ruleProperties(VEHICLE_SOUNDS_RULES, VEHICLE_SOUNDS_MEANINGS)
