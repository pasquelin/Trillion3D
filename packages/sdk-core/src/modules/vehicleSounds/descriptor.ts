import { defineModule } from '../descriptor.ts'

/**
 * The vehicle sounds module: what the world's vehicles are heard making — each engine by its
 * revolutions and its load, its limiter's cut, each tyre's squeal as it slides and its roll on the
 * ground, and each knock of its body —, drawn by the engine from no file and played after each
 * physics tick through the audio module's sounds, placed on the vehicle, so the world's listener
 * hears them fade, turn and shift with the distance and the speed (`./voicing/voiceVehicle.ts`).
 * On unless a source switches it off, so a page that says nothing hears its vehicles; heard through
 * the audio module, which holds them silent while it is off, as every sound. Off, it holds nothing:
 * no sound on any vehicle, no knock listened for. It has no parts.
 */
export const VEHICLE_SOUNDS_MODULE = defineModule({
  name: 'vehicleSounds',
  summary:
    "The sounds of the world's vehicles: each engine by its revolutions and load, its tyres' squeal and roll, its body's knocks, drawn by the engine and played on the vehicle after each physics tick.",
  enabledByDefault: true,
  requires: [],
  parts: [],
})
