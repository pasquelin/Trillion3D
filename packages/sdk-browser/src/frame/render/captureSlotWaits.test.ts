// An engine capture due at an image's submit while another holds the capture slot — here a
// `capture.surface` result the page keeps — is not started: it waits, the slot marked wanted
// (`captureSlotFree`); the slot let go draws the views once (`captureDue`), and the look of that
// image starts it, the camera still. The sky light's captured scene and the reflection captures
// alike (`skyLightSubmitted`, `reflectionCapturesSubmitted`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { createWebgpuCaptureState } from '../backend/state/capture.ts'
import { captureSlotFreed } from '../io/captureSlot.ts'
import { skyLightSubmitted } from './encodeSkyLight.ts'
import { reflectionCapturesSubmitted } from './encodeReflectionCapture.ts'
import { heldReflectionCaptures, reflectionCaptureHosts } from './reflectionCaptureState.ts'
import { readyLight, SCENE } from './skyFollow.fixture.ts'

/** The light of `readyLight` over a device, with the engine's capture slot, a `capture.surface`
 *  result kept in it, and a gate that writes down the causes it is asked; `release` disposes the
 *  result as its `dispose` does. */
function slotHeld() {
  const { rt, state } = readyLight()
  const { device } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const asked: number[] = []
  Object.assign(rt.gpu, { device })
  Object.assign(rt.run, { gate: { resourcesChanged: (cause: number) => void asked.push(cause) } })
  Object.assign(rt, { capture: createWebgpuCaptureState() })
  rt.capture.surfaceCapture = {} as never
  const release = () => {
    rt.capture.surfaceCapture = undefined
    captureSlotFreed(rt)
  }
  return { rt, state, asked, release }
}

test('a captured scene due while a capture.surface result holds the slot is not started: it waits, and the look after its dispose starts it', () => {
  const { rt, state, asked, release } = slotHeld()
  const { part } = state.source!
  const light = { ...part.light, realTimeCapture: false, sourceType: 'capturedScene' as const }
  state.source = { ...state.source!, part: { ...part, light }, scene: SCENE }
  let started = 0
  state.capture = { sceneDue: () => true, captureScene: async () => void started++ } as never
  skyLightSubmitted(rt)
  assert.equal(started, 0, 'held: not started, never refused at its call')
  assert.equal(rt.capture.slotWanted, true, 'it waits for the slot')
  release()
  assert.deepEqual(asked, [CAUSE.captureDue], 'let go: the views drawn once')
  skyLightSubmitted(rt)
  assert.equal(started, 1, 'the look of that image starts it')
})

test('a reflection capture due while a capture.surface result holds the slot is not run: it waits, and the look after its dispose runs it', () => {
  const { rt, asked, release } = slotHeld()
  const store = { count: 1, revision: 1, values: [], recaptures: 0 }
  Object.assign(rt.context, { sceneReflectionCapture: store })
  let ran = 0
  const captures = { due: () => true, run: async () => void ran++, recapture() {}, dispose() {} }
  heldReflectionCaptures.set(rt, captures as never)
  reflectionCaptureHosts.set(rt, SCENE)
  reflectionCapturesSubmitted(rt)
  assert.equal(ran, 0, 'held: not run, never refused at its call')
  assert.equal(rt.capture.slotWanted, true, 'it waits for the slot')
  release()
  assert.deepEqual(asked, [CAUSE.captureDue], 'let go: the views drawn once')
  reflectionCapturesSubmitted(rt)
  assert.equal(ran, 1, 'the look of that image runs it')
})
