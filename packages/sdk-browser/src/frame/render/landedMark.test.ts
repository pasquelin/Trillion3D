// The ledger's mark of a program swapped in that landed since the main view's last image
// (`swapsLanded`) is taken by an image of the main view drawn alone (`render.ts`): a held image
// draws nothing, so the barrier still draws the view again for it; a drawn one draws it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad, awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera, quadScene } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from './render.ts'
import { flushWebgpuPages } from './flush.ts'
import { followLanding, swapsLanded } from '../../lighting/deferred/compileLedger.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { HOLD_WITHIN } from '../loop/hold.fixture.ts'

const drained = () => new Promise((next) => setImmediate(next))

/** The blend-only quad, its temporal pass off, its main view drawn until it is held: a view whose
 *  temporal pass runs draws every image (`taaRuns`), so the quad's two images leave it drawing. */
async function stillQuad() {
  const scene = quadScene()
  scene.metadata.primitives[0].pass = 'clustered-blend'
  scene.material.transparent = true
  scene.material.opacity = 0.5
  const { rt } = await drawnQuad({ temporalAntialiasing: false }, scene)
  for (let frames = 0; ; frames++) {
    renderWebgpuPages(rt, camera())
    const held = rt.run.frameHeld
    await flushWebgpuPages(rt)
    if (held) break
    assert.ok(frames < HOLD_WITHIN, 'the main view holds')
  }
  return rt
}

test('a held image leaves the mark of a program landed for the barrier; a main image drawn takes it', async () => {
  const rt = await stillQuad()
  const device = rt.gpu.device!
  // A mark left by the quad's own compiles taken: the one below alone is read.
  swapsLanded(device)
  let settle = () => {}
  const landing = new Promise<void>((done) => (settle = done))
  // Told no gate: the still view is not woken by it.
  followLanding(device, { pending: true, label: 'swap', prepare: () => landing }, NO_GATE, 1)
  settle()
  await drained()
  renderWebgpuPages(rt, camera())
  assert.equal(rt.run.frameHeld, true, 'the still view held')
  assert.ok(swapsLanded(device), 'held: the barrier draws the view again for it')
  followLanding(
    device,
    { pending: true, label: 'drawn', prepare: () => Promise.resolve() },
    NO_GATE,
    1,
  )
  await drained()
  renderWebgpuPages(rt, awayCamera())
  assert.equal(rt.run.frameHeld, false, 'drawn')
  assert.equal(swapsLanded(device), undefined, 'a main image drawn draws it')
})
