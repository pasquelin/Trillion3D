// The parts of a session the bounce reads as it is asked to rig (`bounce.ts`, `ensureBounce`).
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A session on `device` its bounce reads: its host's word `asked`, drawing the view `diagnostic`,
 *  its lights `lights`, `run` over its run. */
export function bounceSession(
  device: GPUDevice,
  { asked = true, diagnostic = 'beauty', lights = {}, run = {} } = {},
) {
  return {
    bounce: { asked, wanted: asked, reason: null, passMs: 0, sceneEpoch: -1 },
    lights,
    gpu: { device, deferred: {} },
    run: { gate: { resourcesChanged() {}, revisions: { scene: 0 } }, diagnostic, ...run },
    capabilities: { unsupported: [] },
    context: {},
    diag: { engineDiagnostic() {}, diagnosticFailure() {} },
  } as unknown as WebgpuPagesRuntime
}
