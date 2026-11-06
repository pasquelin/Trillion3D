// A world whose last lamp went kept its probes, which the screen probes went on reading, and stopped
// working them: they held the light of the lamp and of no sky, and a real-time sky light that came
// after left the floor black, as a sky light taken away left it lit. The pixels' side:
// `tests/gpu/blend/runtime-sky.gpu.ts`.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { SHADOW_LIMITS, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { renderWebgpuPages } from './render.ts'
import { flushWebgpuPages } from './flush.ts'
import { disposeWebgpuPages } from '../io/metrics.ts'
import { setWebgpuBounce } from '../prepare/bounce.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'

const LAMP: SceneLight = {
  id: 'sun',
  kind: 'directional',
  color: [1, 1, 1],
  intensity: 3,
  direction: [0, -1, 0],
  castsShadow: false,
}

async function world(t: TestContext) {
  const scene = quadScene()
  const { rt } = await drawnQuad({ viewport: [64, 48] }, scene, { limits: SHADOW_LIMITS })
  rt.lights.store.setView('lit')
  t.after(async () => {
    const closing = disposeWebgpuPages(rt)
    scene.geometry.dispose()
    scene.material.dispose()
    await closing
  })
  /** Up to `count` images, or fewer once `until` answers. */
  const images = async (count: number, until = () => false) => {
    for (let k = 0; k < count && !until(); k++) {
      renderWebgpuPages(rt, camera())
      await flushWebgpuPages(rt, { image: false })
      await new Promise((settle) => setTimeout(settle))
    }
  }
  return { rt, images }
}

test('a world that loses its last lamp goes on working its probes: they restart, and let go of the lamp', async (t) => {
  const { rt, images } = await world(t)
  rt.lights.store.add(LAMP)
  await images(40, () => !!rt.bounce.probes)
  const probes = rt.bounce.probes
  assert.ok(probes, `the lamp rigs them: ${rt.bounce.reason}`)
  await images(3)
  const restart = t.mock.method(probes, 'restart'),
    encode = t.mock.method(probes, 'encode')
  rt.lights.store.remove(LAMP.id)
  await images(3)
  assert.equal(restart.mock.callCount(), 1, 'the lamp gone is a change of the light they hold')
  assert.ok(encode.mock.callCount() > 0, 'they are traced with no lamp')
  assert.equal(rt.bounce.sunColour, 0, 'the sun they followed is gone')
  // A sky light whose cube now shows the sky meshes that moved is a change of the light they hold too.
  rt.bounce.skyShown = true
  rt.run.gate.resourcesChanged(CAUSE.bounceSwitched)
  await images(1)
  assert.equal(restart.mock.callCount(), 2)
  assert.equal(rt.bounce.skyShown, false)
  // Switched off with no lamp, an image lets go of what it worked, as with one.
  setWebgpuBounce(rt, false)
  rt.bounce.probesUpdated = 7
  await images(1)
  assert.equal(rt.bounce.probesUpdated, 0)
  setWebgpuBounce(rt, true)
  // A view of no light does not reach them, an image drawn all the same: it would let go of what the view it draws beside works.
  rt.views.active.overrides = { ...rt.views.active.overrides, lighting: false }
  rt.bounce.probesUpdated = 7
  rt.run.gate.resourcesChanged(CAUSE.bounceSwitched)
  renderWebgpuPages(rt, camera())
  assert.equal(rt.run.frameHeld, false, 'the image is drawn')
  assert.equal(rt.bounce.probesUpdated, 7)
  await flushWebgpuPages(rt, { image: false })
})

test('a world that never had a lamp makes no probes', async (t) => {
  const { rt, images } = await world(t)
  await images(6)
  assert.equal(rt.bounce.probes, undefined)
  assert.equal(rt.bounce.pending, undefined)
})
