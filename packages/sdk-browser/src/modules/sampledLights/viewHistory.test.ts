// The sampled lighting's histories — the guide of the surfaces, the lights' power, their ranks, the
// volume — follow the image before by its number, counted in the view's own frames (`run.viewFrames`):
// the frames another view draws in between move the session's count (`run.frame`), never the
// number of the view that did not draw them. A view drawn beside another one every image reads the
// history of its image before, as a view drawn alone does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { addWebgpuView, renderWebgpuView } from '../../frame/backend/state/persistentView.ts'
import { onView } from '../../frame/backend/state/viewSwitch.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { loadSampledLightsCode } from './kit.fixture.ts'
import { findRecord } from './release.ts'
import { sampledInputsOf } from './frame.ts'
import { createSampledLightsGate } from './world/engine.ts'

/** What the drawn view's last image handed the sampled lighting: the surfaces' and the power's
 *  numbers, and whether its surfaces read the guide of the image before. */
const seen = (rt: WebgpuPagesRuntime) => {
  const inputs = sampledInputsOf(rt)
  const state = findRecord(rt.gpu, rt.gpu.device!)?.surface?.state
  return { surface: inputs.surface.image, power: inputs.power.image, history: state?.image.history }
}

// Mutant: the numbers read off the session's frames (`run.frame`), red — each view's steps by two,
// and its surfaces start their guide again at each of its images.
test('a view drawn beside another numbers its sampled lighting by its own frames, and reads the history of its image before', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const gate = createSampledLightsGate()
  const session = litSession({ sampledLightsDirectional: true, sampledLightsGate: gate })
  gate.drawn = true
  const { rt, backend } = session
  try {
    await backend.prepare()
    await draw(backend, 3)
    const { view: side } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
    const main: ReturnType<typeof seen>[] = [],
      beside: ReturnType<typeof seen>[] = []
    for (let tick = 0; tick < 6; tick++) {
      renderWebgpuView(rt, side, cameraAt(tick * 0.02, 5), 0)
      beside.push(onView(rt, side, seen))
      backend.render(cameraAt(tick * 0.02, 5))
      await backend.flush()
      main.push(seen(rt))
    }
    for (const [name, images] of [
      ['main', main],
      ['side', beside],
    ] as const) {
      // Its last images, its programs landed: each the one after the image before, its own.
      const last = images.slice(-3)
      for (const key of ['surface', 'power'] as const) {
        const steps = last.slice(1).map((image, at) => image[key] - last[at]![key])
        assert.deepEqual(steps, [1, 1], `the ${name} view's ${key} steps by one`)
      }
      assert.deepEqual(
        last.map((image) => image.history),
        [true, true, true],
        `the ${name} view's surfaces read their image before`,
      )
    }
  } finally {
    session.close()
    served.restore()
  }
})
