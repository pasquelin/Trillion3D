/**
 * The thin water's door to the blend program's pipelines (`blend/pipelines.ts`), which
 * alone compile it: the water's stage of that program (`waterWgsl`). Apart from the module's door
 * to the renderer (`../engine.ts`): the stage is built of the blend program's own parts — its lit
 * key, its kept fragment, its surface —, and those parts read the water's lane and exclusion table
 * through that door, so the stage behind it would close a ring through the blend's shader. The
 * stage's file stands at the module's root.
 */
export { waterTraces, waterWgsl } from '../waterStageWgsl.ts'
