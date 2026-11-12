// The quad a capture is read on: drawn, and the views it is asked to draw again for a capture due
// written down.
import { CAUSE } from '../../diagnostic/why/names.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'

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
