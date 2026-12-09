// The quad a capture is read on: drawn, and the views it is asked to draw again for a capture due
// written down; the turns a capture's waits are given, and a flush's settles written down.
import type { TestContext } from 'node:test'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A few turns of the event loop: what does not wait for a capture settles meanwhile. */
export async function turns() {
  for (let k = 0; k < 20; k++) await new Promise((done) => setImmediate(done))
}

/** Each settle of a flush written in `order` (`settled`), at its step after the pose's
 *  (`bootstrapState.ensure`, which only a flush's settle asks once the session is open). */
export function settles(t: TestContext, rt: WebgpuPagesRuntime, order: string[]) {
  const { bootstrapState } = rt.services
  const ensure = bootstrapState.ensure.bind(bootstrapState)
  t.mock.method(bootstrapState, 'ensure', () => (order.push('settled'), ensure()))
}

/** The quad drawn, the views it is asked to draw again for a capture due (`captureDue`) written
 *  down, every cause still handed to its gate. */
export async function quadAsked() {
  const { rt } = await drawnQuad()
  const due: number[] = []
  const { gate } = rt.run
  const changed = gate.resourcesChanged.bind(gate)
  Object.assign(gate, {
    resourcesChanged: (cause: number) => {
      if (cause === CAUSE.captureDue) due.push(cause)
      changed(cause)
    },
  })
  return { rt, due }
}
