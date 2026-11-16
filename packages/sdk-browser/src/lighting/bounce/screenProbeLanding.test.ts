// The screen probes' kernels compile off the frame and the image is drawn without the probes meanwhile (the sky light's stand-in): their
// landing must draw a view at rest again, or it keeps the stand-in for good (`ScreenProbeStore.drawnWithout`, `screenProbeStoreOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { createScreenProbeStore } from './screen/store.ts'
import { screenProbeKernelsOf } from '../../modules/bounce/kit.fixture.ts'
import { screenProbeStoreOf } from './screen/storeOf.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'

const settings = screenProbeSettings({ screenProbes: 'ultra' })
/** The fake device's compiles land on a later task. */
const landed = () => new Promise((resolve) => setTimeout(resolve, 0))

test('kernels that land after an image was drawn without them tell the store’s hearer, once', async () => {
  let heard = 0
  const store = createScreenProbeStore(() => heard++)
  const { device } = fakeDevice()
  assert.equal(
    screenProbeKernelsOf(store).kernelsFor(device, settings, WORD_LIGHT_FORMAT),
    undefined,
    'compiling',
  )
  // The image's placement found none and drew the sky light's stand-in.
  store.drawnWithout = true
  await landed()
  assert.equal(heard, 1, 'the view at rest is told to draw again')
  assert.equal(store.drawnWithout, false, 'told once')
  screenProbeKernelsOf(store).kernelsFor(device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.equal(heard, 1, 'nothing more lands, nothing more is told')
})

test('kernels no image waited for, or that land for a device the store no longer serves, tell nothing', async () => {
  let ahead = 0
  const early = createScreenProbeStore(() => ahead++)
  screenProbeKernelsOf(early).kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.equal(ahead, 0, 'asked ahead of any image: nothing was drawn without them')
  let late = 0
  const moved = createScreenProbeStore(() => late++)
  screenProbeKernelsOf(moved).kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  moved.drawnWithout = true
  screenProbeKernelsOf(moved).kernelsFor(
    fakeDevice({ failCompile: true }).device,
    settings,
    WORD_LIGHT_FORMAT,
  )
  await landed()
  assert.equal(late, 0, 'the old device’s kernels are none of the store’s, the new one refused')
})

test('the image marks what it drew without, and the view’s store moves the resources when they land', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  assert.match(read('../../modules/bounce/screen/frame.ts'), /store\.drawnWithout \|\|= !kernels/)
  assert.match(
    read('./screen/storeOf.ts'),
    /rt\.run\.gate\.resourcesChanged\(CAUSE\.screenProbes\)[\s\S]*createScreenProbeStore\(\s*\(\) => kernelsLanded\(rt\),/,
  )
  assert.doesNotMatch(
    read('../../modules/bounce/screen/frame.ts'),
    /createScreenProbeStore\(\)/,
    'one store maker',
  )
})

test('kernels the device refuses are said once to the store’s hearer, in the device’s words: no more for another set the owner refuses, none for a device it no longer serves', async () => {
  const said: string[] = []
  const store = createScreenProbeStore(
    () => {},
    (why) => said.push(why),
  )
  const refusing = fakeDevice({ failCompile: true }).device
  assert.equal(
    screenProbeKernelsOf(store).kernelsFor(refusing, settings, WORD_LIGHT_FORMAT),
    undefined,
  )
  await landed()
  assert.equal(said.length, 1, 'said once')
  assert.ok(said[0] && said[0] === store.reason, `the store's reason: ${said[0]}`)
  screenProbeKernelsOf(store).kernelsFor(
    refusing,
    screenProbeSettings({ screenProbes: 'high' }),
    WORD_LIGHT_FORMAT,
  )
  await landed()
  assert.equal(said.length, 1, 'another set of the same owner refused: nothing more')
  const moved: string[] = []
  const late = createScreenProbeStore(
    () => {},
    (why) => moved.push(why),
  )
  screenProbeKernelsOf(late).kernelsFor(
    fakeDevice({ failCompile: true }).device,
    settings,
    WORD_LIGHT_FORMAT,
  )
  screenProbeKernelsOf(late).kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.deepEqual(
    moved,
    [],
    'the old device’s refusal is none of the store’s, the new one compiled',
  )
})

test('the view’s store says the device’s refusal of the screen probes once, as an error: every image is lit without them from then on', async () => {
  const diagnostics: unknown[][] = []
  const rt = {
    bounce: {},
    run: { gate: { resourcesChanged: () => {} } },
    diag: { engineDiagnostic: (...args: unknown[]) => void diagnostics.push(args) },
  }
  const store = screenProbeStoreOf(rt as never)
  screenProbeKernelsOf(store).kernelsFor(
    fakeDevice({ failCompile: true }).device,
    settings,
    WORD_LIGHT_FORMAT,
  )
  await landed()
  assert.deepEqual(diagnostics, [['screen-probes-refused', store.reason, { kind: 'error' }]])
})
