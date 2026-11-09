import type { WorldRootsHold } from './worldRoots.ts'

/** The world roots a session draws of `holds`, those its scene opened: the first that opens a DAG
 *  (`dag`), the one chain the cut draws; none for a scene of none. The one rule of it: the engine
 *  draws it (`session/engine.ts`), a world publishes it (`WorldRuntimeState.chain`). Its own module:
 *  the world's core reads it, never the code that opens a chain (`worldRoots.ts`). */
export const drawnWorldRoots = (holds: readonly WorldRootsHold[]) => holds.find((hold) => hold.dag)
