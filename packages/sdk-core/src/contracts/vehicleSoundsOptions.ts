import {
  nonNegativeSetting,
  positiveSetting,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The vehicles' sounds' settings (`../modules/vehicleSounds/`, `world.vehicleSounds`): the level of
 * every vehicle sound of the world, and of its engines, its tyres and its knocks apart; the speed
 * change a knock is heard from and the one it is heard at full from; the metres a vehicle is heard
 * over; how strongly the vehicles' pitch follows their speed along the line to the listener. Run-time
 * settings, as `./settingRules.ts` says, read live by the next physics tick; the quality levels
 * write none of them. The vehicle sounds module (`world.modules`, `vehicleSounds`, on by default)
 * is a switch over them: off, no vehicle is heard, whatever these say.
 */
export const VEHICLE_SOUNDS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The level of every vehicle sound of the world, its engines', tyres' and knocks' together.
     *  Takes a finite number of at least 0. @defaultValue 1 */
    vehicleSoundsVolume: nonNegativeSetting('vehicleSoundsVolume', 1),
    /** The level of the vehicles' engines. Takes a finite number of at least 0. @defaultValue 1 */
    vehicleSoundsEngineVolume: nonNegativeSetting('vehicleSoundsEngineVolume', 1),
    /** The level of the vehicles' tyres: their squeal as they slide and their roll on the ground.
     *  Takes a finite number of at least 0. @defaultValue 1 */
    vehicleSoundsTyreVolume: nonNegativeSetting('vehicleSoundsTyreVolume', 1),
    /** The level of the knocks of the vehicles' bodies against what they strike. Takes a finite
     *  number of at least 0. @defaultValue 1 */
    vehicleSoundsImpactVolume: nonNegativeSetting('vehicleSoundsImpactVolume', 1),
    /** Metres per second a contact changes a vehicle's body's speed by (its impulse over the
     *  body's mass) under which no knock is heard: 0.15 m/s, a tenth of a walking pace, declared
     *  as a game's choice (no measure of the quietest knock heard over an idling engine is at
     *  hand), so a body resting on a kerb is silent. Takes a finite number above 0.
     *  @defaultValue 0.15 */
    vehicleSoundsImpactMinSpeed: positiveSetting('vehicleSoundsImpactMinSpeed', 0.15),
    /** Metres per second a contact changes a vehicle's body's speed by at which its knock is heard
     *  at full level, a smaller one the more quietly, the knock's pressure growing with the blow's
     *  speed: 15.6 m/s, the 56 km/h of a frontal crash test. Read at
     *  vehicleSoundsImpactMinSpeed at least. Takes a finite number above 0. @defaultValue 15.6 */
    vehicleSoundsImpactFullSpeed: positiveSetting('vehicleSoundsImpactFullSpeed', 15.6),
    /** Metres from a vehicle past which it is no longer heard, its level falling by the inverse
     *  distance law (6 dB each time the distance doubles) from its body out to there: 240 m, where a
     *  car passing at the 70 dB(A) at 7.5 m a pass-by test allows falls to the 40 dB(A) of a quiet
     *  street. Takes a finite number above 0. @defaultValue 240 */
    vehicleSoundsDistance: positiveSetting('vehicleSoundsDistance', 240),
    /** How strongly the vehicles' pitch follows their speed and the listener's along the line
     *  between them (the Doppler effect): 1 as the air does, 0 not at all. Takes a finite number of
     *  at least 0. @defaultValue 1 */
    vehicleSoundsDoppler: nonNegativeSetting('vehicleSoundsDoppler', 1),
  }))()

/** The field of one setting of the vehicles' sounds. */
export type VehicleSoundsField = keyof typeof VEHICLE_SOUNDS_RULES
/** The vehicles' sounds' settings as a host writes them, by their fields: each its value, or
 *  nothing for its default. */
export type VehicleSoundsOptions = SettingOptions<typeof VEHICLE_SOUNDS_RULES>
