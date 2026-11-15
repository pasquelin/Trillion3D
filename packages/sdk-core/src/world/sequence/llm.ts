// The sequencer's face to the LLM kit (`llm/sequenceSchema.ts`): the closed lists a key, a
// particles track and a section name, and the defaults of a track.
export {
  EXTRAPOLATIONS,
  KEY_INTERPOLATIONS,
  KEY_TANGENT_MODES,
  KEY_WEIGHT_MODES,
} from './keys.ts'
export { MAX_DESYNC, SEQUENCE_LAYER } from './trackDefaults.ts'
export { PARTICLES_AGE_UPDATES, PARTICLES_END_BEHAVIORS } from './particlesTrack.ts'
