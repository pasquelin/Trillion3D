// The ledger's mark of a program swapped in that landed since the main view's last image
// (`swapsLanded`) is taken by an image of the main view drawn alone (`render.ts`): a held image
// draws nothing, so the barrier still draws the view again for it; a drawn one draws it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad, awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from './render.ts'
import { followLanding, swapsLanded } from '../../lighting/deferred/compileLedger.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'

const drained = () => new Promise((next) => setImmediate(next))

test('a held image leaves the mark of a program landed for the barrier; a main image drawn takes it', async () => {
  const { rt, gpu } = await drawnQuad()
  const device = rt.gpu.device!
  const composed = () => gpu.commands.filter((command) => command.includes('composition')).length
  // A mark left by the quad's own compiles taken: the one below alone is read.
  swapsLanded(device)
  let settle = () => {}
  const landing = new Promise<void>((done) => (settle = done))
  // Told no gate: the still view is not woken by it.
  followLanding(device, { pending: true, label: 'swap', prepare: () => landing }, NO_GATE, 1)
  settle()
  await drained()
  const before = composed()
  renderWebgpuPages(rt, camera())
  assert.equal(composed(), before, 'the still view held')
  assert.ok(swapsLanded(device), 'held: the barrier draws the view again for it')
  followLanding(
    device,
    { pending: true, label: 'drawn', prepare: () => Promise.resolve() },
    NO_GATE,
    1,
  )
  await drained()
  renderWebgpuPages(rt, awayCamera())
  assert.ok(composed() > before, 'drawn')
  assert.equal(swapsLanded(device), undefined, 'a main image drawn draws it')
})
