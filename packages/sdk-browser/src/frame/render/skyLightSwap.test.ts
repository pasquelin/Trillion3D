// A quality write that changes the shape of the air makes the sky light's capture again
// (`encodeSkyLight.ts`, `captureOf`): the capture it replaces is read — its cube lights the scene —
// until the new one has a cube, then let go (`replaceCapture`, `settleCaptures`), never the stand-in
// that gives no light meanwhile. Two writes in a row keep the last cube read and let go of the
// capture between them; the light taken away lets go of both: one capture held at rest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { skyLightStandIn } from '../../modules/sky/skyLight/standIn.ts'
import { encodeSkyCapture } from '../../modules/sky/skyLight/encodeCapture.ts'
import { readyLight } from './skyFollow.fixture.ts'
import {
  replaceCapture,
  setSkyLightSource,
  settleCaptures,
  skyLightReadOf,
  skyLightReady,
} from './skyLightState.ts'

/** A capture of its own cube (`cube`) or of none yet, that says when it is let go. */
function stubCapture(cube?: object) {
  const one = {
    cube,
    disposed: false,
    read: () => (one.cube ? { cube: one.cube } : undefined),
    dispose: () => void (one.disposed = true),
  }
  return one
}

test('a capture made again for another shape of the air after the first image reads the last one’s cube until it has its own: no stand-in meanwhile', () => {
  const { rt, state, capture } = readyLight()
  const last = capture as unknown as { read(): { cube: unknown } }
  const { device: gpu } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  Object.assign(rt.gpu, { device: gpu })
  noteFirstImage(gpu)
  const { cube } = last.read()
  Object.assign(last, { dispose: () => assert.fail('the capture with a cube is kept') })
  // The air's shape the capture was made for moved: the next image makes it again.
  state.shape = 'another shape of the air'
  encodeSkyCapture(rt, gpu, {} as GPUCommandEncoder)
  assert.notEqual(state.capture, last, 'made again for the new shape')
  assert.equal(state.capture!.read(), undefined, 'its programs compiling: no cube of its own')
  assert.equal(state.previous, last, 'the last one kept')
  assert.equal(skyLightReady(state)!.cube, cube, 'its cube read meanwhile')
  assert.equal(skyLightReadOf(rt).cube, cube, 'the programs read it, not the stand-in')
  assert.notEqual(skyLightReadOf(rt), skyLightStandIn(gpu))
})

test('two writes in a row keep the last cube read and let go of the capture between them; the new one with its cube, the last one is let go', () => {
  const { state } = readyLight()
  const first = stubCapture({})
  state.capture = first as never
  replaceCapture(state)
  const between = stubCapture()
  state.capture = between as never
  assert.equal(skyLightReady(state)!.cube, first.cube, 'the last cube read')
  replaceCapture(state)
  const next = stubCapture()
  state.capture = next as never
  assert.deepEqual([first.disposed, between.disposed], [false, true], 'the one between let go')
  settleCaptures(state)
  assert.equal(first.disposed, false, 'no cube of its own yet: the last one kept')
  next.cube = {}
  settleCaptures(state)
  assert.deepEqual([first.disposed, state.previous], [true, undefined], 'its cube: the last let go')
  assert.equal(skyLightReady(state)!.cube, next.cube)
  const held = [first, between, next].filter((one) => !one.disposed)
  assert.deepEqual(held, [next], 'one capture held: nothing leaks')
})

test('a write after the capture between two writes had its cube keeps that cube, the older one let go', () => {
  const { state } = readyLight()
  const first = stubCapture({}),
    between = stubCapture({})
  state.capture = first as never
  replaceCapture(state)
  state.capture = between as never
  replaceCapture(state)
  assert.deepEqual([first.disposed, between.disposed, state.previous], [true, false, between])
  assert.equal(skyLightReady(state)!.cube, between.cube, 'the last cube read')
})

test('the light taken away while a capture is made again lets go of both', () => {
  const { rt, state } = readyLight()
  const first = stubCapture({}),
    next = stubCapture()
  state.capture = first as never
  replaceCapture(state)
  state.capture = next as never
  setSkyLightSource(rt, undefined)
  assert.deepEqual([first.disposed, next.disposed], [true, true])
  assert.deepEqual([state.capture, state.previous], [undefined, undefined])
})
