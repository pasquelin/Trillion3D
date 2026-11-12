// The screen probes' kernels compile off the frame and the image is drawn without the probes meanwhile (the sky light's stand-in): their
// landing must draw a view at rest again, or it keeps the stand-in for good (`ScreenProbeStore.drawnWithout`, `screenProbeStoreOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { createScreenProbeStore } from './screen/store.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'

const settings = screenProbeSettings({ screenProbes: 'ultra' })
/** The fake device's compiles land on a later task. */
const landed = () => new Promise((resolve) => setTimeout(resolve, 0))

test('kernels that land after an image was drawn without them tell the store’s hearer, once', async () => {
  let heard = 0
  const store = createScreenProbeStore(() => heard++)
  const { device } = fakeDevice()
  assert.equal(store.kernelsFor(device, settings, WORD_LIGHT_FORMAT), undefined, 'compiling')
  // The image's placement found none and drew the sky light's stand-in.
  store.drawnWithout = true
  await landed()
  assert.equal(heard, 1, 'the view at rest is told to draw again')
  assert.equal(store.drawnWithout, false, 'told once')
  store.kernelsFor(device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.equal(heard, 1, 'nothing more lands, nothing more is told')
})

test('kernels no image waited for, or that land for a device the store no longer serves, tell nothing', async () => {
  let ahead = 0
  const early = createScreenProbeStore(() => ahead++)
  early.kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.equal(ahead, 0, 'asked ahead of any image: nothing was drawn without them')
  let late = 0
  const moved = createScreenProbeStore(() => late++)
  moved.kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  moved.drawnWithout = true
  moved.kernelsFor(fakeDevice({ failCompile: true }).device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.equal(late, 0, 'the old device’s kernels are none of the store’s, the new one refused')
})

test('the image marks what it drew without, and the view’s store moves the resources when they land', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  assert.match(read('./screen/frame.ts'), /store\.drawnWithout \|\|= !kernels/)
  assert.match(
    read('./screen/settingsOf.ts'),
    /rt\.run\.gate\.resourcesChanged\(CAUSE\.screenProbes\)[\s\S]*createScreenProbeStore\(\(\) => kernelsLanded\(rt\)\)/,
  )
  assert.doesNotMatch(read('./screen/frame.ts'), /createScreenProbeStore\(\)/, 'one store maker')
})
