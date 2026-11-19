/**
 * The audio's light door to the rest of the engine, in the core: the module's descriptor, which the
 * engine's table of modules lists (`../table.ts`), the sound's two nodes, which the page's `object`
 * makes (`world/object/index.ts`), the types they are made with, and the filing of a world's sounds
 * with its listener (`playSoundsThrough`), which the world's methods call. Its files are in the
 * base download already; the voices, the mix and the rooms load behind the audio family
 * (`check:module-borders`).
 */
export { AUDIO_MODULE } from './descriptor.ts'
export { AudioVolume } from './audioVolume.ts'
export { playSoundsThrough, Sound, type SoundBuffer, type SoundOptions } from './sound.ts'
export type { SoundAmbientZone, SoundAttenuation, SoundReverb } from './soundSettings.ts'
