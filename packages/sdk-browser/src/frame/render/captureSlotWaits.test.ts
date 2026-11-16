// An engine capture due at an image's submit while another holds the capture slot — here a
// `capture.surface` result the page keeps — is not started: it waits, the slot marked wanted
// (`captureSlotFree`); the slot let go draws the views once (`captureDue`), and the look of that
// image starts it, the camera still. The sky light's captured scene and the reflection captures
// alike (`skyLightSubmitted`), each started once the step that sent the image is over.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { createWebgpuCaptureState } from '../backend/state/capture.ts'
import { captureSlotFreed } from '../io/captureSlot.ts'
import { skyLightSubmitted } from './encodeSkyLight.ts'
import { heldReflectionCaptures, reflectionCaptureHosts } from './reflectionCaptureState.ts'
import { readyLight, SCENE } from './skyFollow.fixture.ts'
import { families } from '../../session/host/families.ts'

// The reflection captures' code, whose look and start the image's submit calls, arrived.
await families.reflectionCaptures.load()
// The captured scene due is the sky's code's (`skySceneDue`), read through its family.
await families.sky.load()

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

/** A captured scene due until it is started, its starts counted; `takes` its drawing takes the
 *  slot at its call, as `captureHdrViews` does. */
function sceneDue({ rt, state }: ReturnType<typeof slotHeld>, takes = false) {
  const { part } = state.source!
  const light = { ...part.light, realTimeCapture: false, sourceType: 'capturedScene' as const }
  state.source = { ...state.source!, part: { ...part, light }, scene: SCENE }
  const scene = { started: 0 }
  const captureScene = async () => {
    scene.started++
    if (takes) rt.capture.capturing = true
  }
  state.capture = { sceneDue: () => scene.started === 0, captureScene } as never
  return scene
}

/** A reflection capture due until it is run, its runs counted; `takes` as `sceneDue`'s. */
function reflectionDue({ rt }: ReturnType<typeof slotHeld>, takes = false) {
  const store = { count: 1, revision: 1, values: [], recaptures: 0 }
  Object.assign(rt.context, { sceneReflectionCapture: store })
  const reflection = { ran: 0 }
  const due = () => reflection.ran === 0
  const run = async () => {
    reflection.ran++
    if (takes) rt.capture.capturing = true
  }
  heldReflectionCaptures.set(rt, { due, run, recapture() {}, dispose() {} } as never)
  reflectionCaptureHosts.set(rt, SCENE)
  return reflection
}

/** An image sent, and the step that sent it over: what its look found due is started. */
async function sent(rt: ReturnType<typeof slotHeld>['rt']) {
  skyLightSubmitted(rt)
  await Promise.resolve()
}

test('a captured scene due while a capture.surface result holds the slot is not started: it waits, and the look after its dispose starts it', async () => {
  const held = slotHeld()
  const { rt, asked, release } = held
  const scene = sceneDue(held)
  await sent(rt)
  assert.equal(scene.started, 0, 'held: not started, never refused at its call')
  assert.equal(rt.capture.slotWanted, true, 'it waits for the slot')
  release()
  assert.deepEqual(asked, [CAUSE.captureDue], 'let go: the views drawn once')
  await sent(rt)
  assert.equal(scene.started, 1, 'the look of that image starts it')
})

test('a reflection capture due while a capture.surface result holds the slot is not run: it waits, and the look after its dispose runs it', async () => {
  const held = slotHeld()
  const { rt, state, asked, release } = held
  state.capture = { sceneDue: () => false } as never
  const reflection = reflectionDue(held)
  await sent(rt)
  assert.equal(reflection.ran, 0, 'held: not run, never refused at its call')
  assert.equal(rt.capture.slotWanted, true, 'it waits for the slot')
  release()
  assert.deepEqual(asked, [CAUSE.captureDue], 'let go: the views drawn once')
  await sent(rt)
  assert.equal(reflection.ran, 1, 'the look of that image runs it')
})

test('a reflection capture and a captured scene due at one submit: the reflection capture takes the slot, the scene waits for it and starts at the look its release asks', async () => {
  const held = slotHeld()
  const { rt, asked } = held
  held.release()
  const scene = sceneDue(held)
  const reflection = reflectionDue(held, true)
  await sent(rt)
  assert.deepEqual([reflection.ran, scene.started], [1, 0], 'one drawn aside at a time')
  assert.equal(rt.capture.slotWanted, true, 'the scene waits for the slot, never lost')
  rt.capture.capturing = false
  captureSlotFreed(rt)
  assert.deepEqual(asked, [CAUSE.captureDue], 'let go: the views drawn once')
  await sent(rt)
  assert.equal(scene.started, 1, 'the look of that image starts the scene')
})
