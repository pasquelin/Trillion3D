import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'
import { log } from '../../diagnostic/events/log.ts'
import { sendEngineDiagnostic } from '../../diagnostic/events/engineDiagnostic.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { PagesSession } from '../backend/backendApi.ts'

/** @internal The phase a session's close says what its teardown forgot under (`sweepSession`): a
 *  listener reads it by this word, its test by this name. */
export const TEARDOWN_FORGOT = 'teardown-forgot'

/**
 * What the closed session's handle still holds once torn down, destroyed through its ledger
 * (`GpuDeviceLedger.sweep`), which counts every buffer and texture made through the handle and
 * none of the device's shared caches: the buffers its holders keep between uses, declared held by
 * design (`heldBuffers`), which the sweep is there to free — and anything a teardown forgot, a
 * failure: tallied on the device's ledger (`GpuDeviceLedger.forgotten`), said on the console and
 * on the session's diagnostic (`TEARDOWN_FORGOT`, `onDiagnostic`), bytes by label. The session's
 * own channel says nothing once it is closed, a cancellation's silence (`createWebgpuDiagnostics`):
 * what a teardown forgot is none, and goes to the listener itself.
 */
export function sweepSession(session: PagesSession, onDiagnostic: EngineContext['onDiagnostic']) {
  const forgotten = gpuDeviceLedgerOf(session.claim?.device)?.sweep() ?? []
  if (!forgotten.length) return
  // Bytes by label, as the ledger tallies them: any label a key, one of no bytes kept (a texture of
  // a format the table lacks).
  const tally = new Map<string, number>()
  let bytes = 0
  for (const { label, bytes: held } of forgotten) {
    tally.set(label, (tally.get(label) ?? 0) + held)
    bytes += held
  }
  const named = Array.from(tally, ([label, held]) => `${label} (${held} B)`)
  const message = `A session's teardown forgot ${forgotten.length} GPU resources, ${bytes} B, destroyed at its close`
  log.error(`${message}: ${named.join(', ')}`)
  sendEngineDiagnostic(onDiagnostic, TEARDOWN_FORGOT, message, {
    kind: 'error',
    count: forgotten.length,
    bytes,
    byLabel: Object.fromEntries(tally),
  })
}
