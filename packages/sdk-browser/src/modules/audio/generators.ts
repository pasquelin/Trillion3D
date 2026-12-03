/** What the build's generators read of the audio, in the browser: the rules of a class's mix, the
 *  reverb's distances and the reading of a sound's settings against their defaults, which the
 *  objects' defaults read (`scripts/build/shared-rules/objectMakers.ts`). Only a file under
 *  `scripts/build/` imports it, and no bundle reaches it (`check:module-borders`). */
export { MIX_RULES } from './listener.ts'
export { reverbDistances } from './attenuation.ts'
export * as audioDefaults from './defaults.ts'
