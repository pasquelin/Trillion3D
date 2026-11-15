/**
 * The bench's page kit, served to a page the bench plays as `../runtime/kit.js`: what a scene page
 * needs beside the engine and nothing drawn, each piece the headless twin of the site's kit
 * (`site/examples/kit/`), which builds the same world. A seeded sequence, so every run builds the
 * same scene; its settings read at their declared start, each pressed by its name by a scenario
 * (`controls.ts`); a click told from a drag; the room a feature is staged in.
 */
export { ease, language, opening, readout, viewModes, words } from './headless.ts'
export { controls, type ControlSpec, type ControlValues } from './controls.ts'
export { onClick, pointerOnPlane } from './pointer.ts'
export { stage } from './stage.ts'
// The site's pages draw from `seeded`, the bench's scenes from `lcgRandom`: one sequence.
export { lcgRandom, lcgRandom as seeded } from '../../packages/math/src/sequence/random.ts'
