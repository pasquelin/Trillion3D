import {
  DIAGNOSTICS,
  type DiagnosticCapability,
  type DiagnosticMode,
} from '../../../sdk-core/src/diagnostic/views.ts'
import { renamed } from '../../../sdk-core/src/contracts/renamedNames.ts'
import type { Engine } from '../session/engine/types.ts'
import type { MeshEdges } from '../../../sdk-core/src/diagnostic/meshEdges.ts'
import { hlodCellView, type HlodCellView } from '../geometry/hlod/hlodCellView.ts'

type Inputs = {
  check: () => void
  engine: Engine
  setMode: (mode: DiagnosticMode) => void
  /** Keeps the HLOD cell the session's frames show (`SessionState.hlodCell`). */
  setHlodCell: (view: HlodCellView | null) => void
}

/** The engine's word on the view mode `mode` (`DIAGNOSTICS`): whether it is available here, why
 *  not, its group; `undefined` for a name the engine does not declare (an inherited property's
 *  never one). */
export const diagnosticOf = (mode: string): DiagnosticCapability | undefined =>
  Object.hasOwn(DIAGNOSTICS, mode) ? DIAGNOSTICS[mode as DiagnosticMode] : undefined

/** Why the view mode `mode` cannot be shown — a name the engine does not declare, said with the
 *  modes it offers; a mode not available here, said with its reason —, `null` when it can. The one
 *  check of every way a page sets a view mode: the session's `setDiagnostic` throws it, the world's
 *  `diagnostic.mode` says it on the console; both keep the mode they had. */
export function diagnosticRefusal(mode: string): string | null {
  const capability = diagnosticOf(mode)
  if (capability) return capability.available ? null : `'${mode}' unavailable: ${capability.reason}`
  const offered = Object.keys(DIAGNOSTICS).filter((name) => diagnosticOf(name)?.available)
  return `unknown mode ${JSON.stringify(mode)}; one of ${offered.join(', ')}`
}

export function createExplorerDiagnosticApi(inputs: Inputs) {
  const { check, engine, setMode, setHlodCell } = inputs
  return {
    /** Shows the view mode `mode`; a mode the engine does not declare, or one not available here,
     *  is refused with why (`diagnosticRefusal`), the view keeping the mode it had. One named as it
     *  was before it was renamed is shown under its new name. */
    setDiagnostic(given: DiagnosticMode) {
      const mode = renamed('diagnosticMode', given)
      check()
      const refusal = diagnosticRefusal(mode)
      if (refusal) throw new Error(refusal)
      engine.setDiagnostic(mode)
      setMode(mode)
    },
    /** Lays the edges of every triangle the image shows over the view (`resolveMeshEdges`), or none,
     *  from the next frame. */
    setMeshEdges(edges: MeshEdges | null) {
      check()
      engine.setMeshEdges(edges)
    },
    /** Holds the main view's cut — levels, HLOD, frustum, occlusion — at the camera it has now, or
     *  follows the camera again. */
    freezeCut(frozen: boolean) {
      check()
      engine.freezeCut(frozen)
    },
    /** The indices the main view's next image draws from (`ImageSequences`). */
    imageSequences() {
      check()
      return engine.imageSequences()
    },
    /** Restarts the main view's image sequences, on a fixed time step alone
     *  (`restartImageSequences`). */
    restartSequences() {
      check()
      engine.restartSequences()
    },
    /** Shows one HLOD cell's stand-in whatever its distance, alone or over the rest, from the next
     *  frame on, or none (`null`): `view` as `world.diagnostic.hlodCell` takes it
     *  (`../geometry/hlod/hlodSolo.ts`), refused as it is. */
    showHlodCell(view: HlodCellView | null) {
      check()
      setHlodCell(hlodCellView(view))
    },
  }
}
