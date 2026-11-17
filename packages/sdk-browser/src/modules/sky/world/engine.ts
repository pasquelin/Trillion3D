/**
 * The sky's world door to the core and the renderer: the module's word on a world's images
 * (`SlotGate`), which the world's switches hold, every session it opens reads (`skyRuns`) and the
 * module's life turns (a slot module's, `session/world/slotLife.ts`), and the sun its start makes
 * among the world's lights (`skyLights`). It reaches none of the sky's code, nor its read side: its
 * passes load behind the code families (`check:module-borders`), the renderer reads its row
 * through `../engine.ts` and what it binds whatever the module says through `../read/engine.ts`,
 * which the core never imports — one name imported through a door loads every module the door
 * re-exports, and the read side's would be the core's.
 */
export { createSkyGate, skyDrawsCode } from './gate.ts'
export { skyLights } from './skyLights.ts'
