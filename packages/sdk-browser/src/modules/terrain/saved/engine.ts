/**
 * The terrain's door to the saved scene's reader (`session/saved/read.ts`), which alone reads it: a
 * saved terrain declared while the module is off (`declareTerrain`). Apart from the module's light
 * door (`../engine.ts`), which the core reads, so the checks of a terrain's shape it reaches ride in
 * the reader's chunk and the terrain's own, never in what every page downloads
 * (`scripts/build/not-in-core.ts`).
 */
export { declareTerrain } from './declared.ts'
