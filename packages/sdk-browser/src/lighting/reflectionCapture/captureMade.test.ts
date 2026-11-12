// A reflection capture is drawn aside between two images (`ReflectionCaptures.run`), its faces by a
// view of its own: the cube it makes is read by the next image, and nothing else asks one of a still
// view, which would keep the light of the cube before it until the camera moves. A capture made
// draws the views again once, lit with it (the cause `reflectionCaptured`); one refused draws
// nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { REFLECTION_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/reflectionCaptureOptions.ts'
import { resolveReflectionCapture } from '../../../../sdk-core/src/scene/reflectionCapture/contracts.ts'
import type { SceneCaptureHost } from '../../modules/sky/skyLight/captureScene.ts'
import { gatedDevice } from '../deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../deferred/compileLedger.ts'
import { createReflectionCaptures } from './capture.ts'

const run = {
  revision: 1,
  captures: [resolveReflectionCapture({ id: 'hall' })],
  settings: resolveSettings(REFLECTION_CAPTURE_RULES, {}),
}

/** A host that draws the faces at once, or refuses them with `refusal`. */
const host = (refusal?: string): SceneCaptureHost => ({
  captureHdrViews: async () => {
    if (refusal) throw new Error(refusal)
  },
})

test('a capture made between two images draws the views again once, lit with it; one refused draws nothing', async () => {
  const { device, land } = gatedDevice()
  let shown = 0
  const failures: unknown[] = []
  const captures = createReflectionCaptures(
    device,
    (error) => failures.push(error),
    () => {},
    () => shown++,
  )
  for (let tries = 0; tries < 5 && pipelinesCompiling(device); tries++) await land()
  assert.equal(captures.due(run), true, 'due once its programs are compiled')
  assert.equal(shown, 0, 'nothing made yet')
  await captures.run(host())
  assert.deepEqual(failures, [])
  assert.equal(captures.made, 1, 'made')
  assert.equal(shown, 1, 'the views drawn again with it, a still one too')
  assert.equal(captures.due(run), false, 'nothing due: at rest')
  captures.recapture()
  assert.equal(captures.due(run), true, 'asked again')
  await captures.run(host('SURFACE_PAGES_NOT_RESIDENT: a page the host does not give'))
  assert.equal(shown, 1, 'refused: no cube made, nothing drawn again')
  captures.dispose()
})
