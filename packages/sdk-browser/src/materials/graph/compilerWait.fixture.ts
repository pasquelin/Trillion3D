// A session's preparation held at the material graph compiler's gate (`servedFamily`), as the
// compiler's session tests drive it.
import assert from 'node:assert/strict'
import { type litSession, type servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** `session`'s preparation begun while the compiler's family is behind `served`'s gate, asserted
 *  to have started its round and to wait for it some turns after; then the gate opened and the
 *  preparation awaited. */
export async function preparedPastCompiler(
  session: Pick<ReturnType<typeof litSession>, 'backend'>,
  served: ReturnType<typeof servedFamily>,
) {
  let prepared = false
  const preparing = session.backend.prepare().then(() => void (prepared = true))
  await turns(50)
  assert.equal(served.asked(), 1, 'its round started with the preparation')
  assert.equal(prepared, false, 'the preparation waits for it')
  served.open()
  await preparing
}
