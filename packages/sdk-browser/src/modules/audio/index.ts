// The sound's words a page writes: the nodes, their settings, the listener's types (`docs/sdk/sound.md`).
export {
  Sound,
  type SoundBuffer,
  type SoundFields,
  type SoundOptions,
  type SoundPlayer,
  type SoundStart,
  type SoundVoiceState,
} from '../../../../sdk-core/src/modules/audio/sound.ts'
export { AudioVolume } from '../../../../sdk-core/src/modules/audio/audioVolume.ts'
export type * from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
export type { WorldListener } from './listener.ts'
export type { SoundClassMix } from './mix.ts'
export type { SoundTraceHit, TracePoint } from './trace.ts'
