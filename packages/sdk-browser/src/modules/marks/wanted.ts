// Whether an image would draw the tyre marks with their code, read while the code has not arrived
// (`MARKS_SLOT.wanted`, `./engine.ts`): from the world's marks, the view and the module's word alone,
// so a world whose vehicles laid no mark fetches no byte of the marks.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** The marks the session's views draw: its world's, none while the marks module is off
 *  (`EngineContext.marksGate`, the marks themselves) or no node was laid since they were last let
 *  go — the one reading of the row and the code (`./markFrame.ts`), so what the row wants follows
 *  what the code draws. */
export function drawnMarks(rt: Pick<WebgpuPagesRuntime, 'context'>) {
  const store = rt.context.marksGate
  return store && slotGateRuns(store) && store.count > 0 ? store : undefined
}

/**
 * Whether the image would draw the marks: the module on, a node laid, in a view the resolve does not
 * paint (`drawsLit`). A SUPERSET of what the code draws: it draws none where every node is past its
 * lifetime and no wheel marks now, nor while its program compiles.
 */
export const marksWanted = (rt: WebgpuPagesRuntime) =>
  !!drawnMarks(rt) && drawsLit(rt.run.diagnostic)
