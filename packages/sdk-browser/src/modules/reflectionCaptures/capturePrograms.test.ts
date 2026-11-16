// A reflection capture added after the first image holds no frame
// (`createReflectionCapturePipelines`): its programs are started, no capture is drawn while one
// compiles — the surfaces read the stand-in of none —, and the view is told once they all landed,
// its image drawn again and the capture due. Made while the session loads, they are asked: the
// first image waits for them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { REFLECTION_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/reflectionCaptureOptions.ts'
import { resolveReflectionCapture } from '../../../../sdk-core/src/scene/reflectionCapture/contracts.ts'
import { gatedDevice, holdApart } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import { createReflectionCaptures } from './capture.ts'

const run = {
  revision: 1,
  captures: [resolveReflectionCapture({ id: 'hall' })],
  settings: resolveSettings(REFLECTION_CAPTURE_RULES, {}),
}

test('a capture added after the first image holds no frame: none drawn while its programs compile, the view told once they landed', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  let told = 0
  const failures: unknown[] = []
  const captures = createReflectionCaptures(device, {
    failed: (error) => failures.push(error),
    landed: () => told++,
    captured: () => {},
    due: () => {},
  })
  assert.equal(pipelinesCompiling(device), false, 'started: no frame waits')
  assert.equal(captures.due(run), false, 'none drawn while they compile')
  for (let tries = 0; tries < 5 && told === 0; tries++) await land()
  assert.equal(told, 1, 'told once, all landed')
  assert.equal(captures.due(run), true, 'due once they landed')
  assert.deepEqual(failures, [])
  captures.dispose((held) => held.destroy())
})

test('made while the session loads, a capture’s programs are asked: the first image waits for them', async () => {
  const { device, land } = gatedDevice()
  let told = 0
  const captures = createReflectionCaptures(device, {
    failed: () => {},
    landed: () => told++,
    captured: () => {},
    due: () => {},
  })
  assert.equal(pipelinesCompiling(device), true, 'the frames wait')
  for (let tries = 0; tries < 5 && pipelinesCompiling(device); tries++) await land()
  assert.equal(told, 0, 'the first image is drawn with them: nothing to tell')
  captures.dispose((held) => held.destroy())
})

// The rewrite of the surfaces a capture's views draw rough is one of its programs: no capture takes
// the slot to wait for its compile, nor holds a frame for it.
test('the surface rewrite a capture draws with is one of its programs: started with them, the capture not due before it landed, the view told once it did', async () => {
  const { device, land } = gatedDevice()
  const release = holdApart(device, 'Trillion3D surface rewrite')
  noteFirstImage(device)
  let told = 0
  const captures = createReflectionCaptures(device, {
    failed: () => {},
    landed: () => told++,
    captured: () => {},
    due: () => {},
  })
  assert.equal(surfaceRewritePipeline(device).pending, true, 'its compile started with theirs')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits')
  for (let tries = 0; tries < 5; tries++) await land()
  assert.equal(captures.due(run), false, 'its own landed, the rewrite not: not due')
  assert.equal(told, 0, 'nothing told before all landed')
  release()
  for (let tries = 0; tries < 5 && told === 0; tries++) await land()
  assert.equal(told, 1, 'told once, the rewrite landed')
  assert.equal(captures.due(run), true, 'due once it landed')
  captures.dispose((held) => held.destroy())
})
