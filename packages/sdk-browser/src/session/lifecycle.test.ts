// A session's one release (`releaseHeld`): what the engine's close says — what its teardown forgot
// (`sessionSweep.ts`) — reaches the listener before the release's own last word (`done`, the
// disposal's `dispose-complete`), so a listener that stops at that word has heard all of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDiagnosticChannel } from '../diagnostic/events/channel.ts'
import { sendEngineDiagnostic } from '../diagnostic/events/engineDiagnostic.ts'
import type { EngineDiagnostic } from '../diagnostic/events/types.ts'
import { TEARDOWN_FORGOT } from '../frame/io/sessionSweep.ts'
import { releaseHeld } from './lifecycle.ts'
import type { ExplorerSession } from './session.ts'

test("what the engine's close says reaches the listener before the release's last word", async () => {
  const heard: string[] = []
  const listen = ({ phase }: EngineDiagnostic) => void heard.push(phase)
  const channel = createDiagnosticChannel(listen)
  const session = { diagnosticChannel: channel, options: {} } as unknown as ExplorerSession
  // The engine's close says what its teardown forgot a turn later, to the listener itself, as its
  // sweep does once the device's work is done.
  const engine = {
    dispose: () =>
      new Promise<void>((resolve) =>
        setImmediate(() => {
          sendEngineDiagnostic(listen, TEARDOWN_FORGOT, 'forgot', {})
          resolve()
        }),
      ),
  }
  const done = () => channel.emit({ phase: 'dispose-complete', message: 'done', context: {} })
  await releaseHeld(session, { engine }, done)
  assert.deepEqual(heard, [TEARDOWN_FORGOT, 'dispose-complete'])
})
