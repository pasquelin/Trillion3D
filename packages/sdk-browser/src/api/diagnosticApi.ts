import {
  DIAGNOSTICS,
  type DiagnosticCapability,
  type DiagnosticMode,
} from '../../../sdk-core/src/diagnostic/views.ts'
import type { Engine } from '../session/engine/types.ts'

type Inputs = {
  check: () => void
  engine: Engine
  setMode: (mode: DiagnosticMode) => void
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
  const { check, engine, setMode } = inputs
  return {
    /** Shows the view mode `mode`; a mode the engine does not declare, or one not available here,
     *  is refused with why (`diagnosticRefusal`), the view keeping the mode it had. */
    setDiagnostic(mode: DiagnosticMode) {
      check()
      const refusal = diagnosticRefusal(mode)
      if (refusal) throw new Error(refusal)
      engine.setDiagnostic(mode)
      setMode(mode)
    },
    /** Holds the main view's cut — levels, HLOD, frustum, occlusion — at the camera it has now, or
     *  follows the camera again. */
    freezeCut(frozen: boolean) {
      check()
      engine.freezeCut(frozen)
    },
  }
}
