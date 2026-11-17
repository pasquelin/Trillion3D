// The view probes' kernels compile off the frame and the image is drawn without the probes meanwhile (the sky light's stand-in): their
// landing must draw a view at rest again, or it keeps the stand-in for good (`ViewProbeStore.drawnWithout`, `viewProbeStoreOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { createViewProbeStore } from './screen/store.ts'
import { viewProbeKernelsOf } from '../../modules/bounce/kit.fixture.ts'
import { viewProbeStoreOf } from './screen/storeOf.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'

const settings = viewProbeSettings({ viewProbes: 'ultra' })
/** The fake device's compiles land on a later task. */
const landed = () => new Promise((resolve) => setTimeout(resolve, 0))

test('kernels that land after an image was drawn without them tell the store’s hearer, once', async () => {
  let heard = 0
  const store = createViewProbeStore(() => heard++)
  const { device } = fakeDevice()
  assert.equal(
    viewProbeKernelsOf(store).kernelsFor(device, settings, WORD_LIGHT_FORMAT),
    undefined,
    'compiling',
  )
  // The image's placement found none and drew the sky light's stand-in.
  store.drawnWithout = true
  await landed()
  assert.equal(heard, 1, 'the view at rest is told to draw again')
  assert.equal(store.drawnWithout, false, 'told once')
  viewProbeKernelsOf(store).kernelsFor(device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.equal(heard, 1, 'nothing more lands, nothing more is told')
})

test('kernels no image waited for, or that land for a device the store no longer serves, tell nothing', async () => {
  let ahead = 0
  const early = createViewProbeStore(() => ahead++)
  viewProbeKernelsOf(early).kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.equal(ahead, 0, 'asked ahead of any image: nothing was drawn without them')
  let late = 0
  const moved = createViewProbeStore(() => late++)
  viewProbeKernelsOf(moved).kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  moved.drawnWithout = true
  viewProbeKernelsOf(moved).kernelsFor(
    fakeDevice({ failCompile: true }).device,
    settings,
    WORD_LIGHT_FORMAT,
  )
  await landed()
  assert.equal(late, 0, 'the old device’s kernels are none of the store’s, the new one refused')
})

test('the image marks what it drew without, and the view’s store moves the resources when they land', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  assert.match(
    read('../../modules/bounce/viewProbes/frame.ts'),
    /store\.drawnWithout \|\|= !kernels/,
  )
  assert.match(
    read('./screen/storeOf.ts'),
    /rt\.run\.gate\.resourcesChanged\(CAUSE\.viewProbes\)[\s\S]*createViewProbeStore\(\s*\(\) => kernelsLanded\(rt\),/,
  )
  assert.doesNotMatch(
    read('../../modules/bounce/viewProbes/frame.ts'),
    /createViewProbeStore\(\)/,
    'one store maker',
  )
})

test('kernels the device refuses are said once to the store’s hearer, in the device’s words: no more for another set the owner refuses, none for a device it no longer serves', async () => {
  const said: string[] = []
  const store = createViewProbeStore(
    () => {},
    (why) => said.push(why),
  )
  const refusing = fakeDevice({ failCompile: true }).device
  assert.equal(
    viewProbeKernelsOf(store).kernelsFor(refusing, settings, WORD_LIGHT_FORMAT),
    undefined,
  )
  await landed()
  assert.equal(said.length, 1, 'said once')
  assert.ok(said[0] && said[0] === store.reason, `the store's reason: ${said[0]}`)
  viewProbeKernelsOf(store).kernelsFor(
    refusing,
    viewProbeSettings({ viewProbes: 'high' }),
    WORD_LIGHT_FORMAT,
  )
  await landed()
  assert.equal(said.length, 1, 'another set of the same owner refused: nothing more')
  const moved: string[] = []
  const late = createViewProbeStore(
    () => {},
    (why) => moved.push(why),
  )
  viewProbeKernelsOf(late).kernelsFor(
    fakeDevice({ failCompile: true }).device,
    settings,
    WORD_LIGHT_FORMAT,
  )
  viewProbeKernelsOf(late).kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  await landed()
  assert.deepEqual(
    moved,
    [],
    'the old device’s refusal is none of the store’s, the new one compiled',
  )
})

test('the view’s store says the device’s refusal of the view probes once, as an error: every image is lit without them from then on', async () => {
  const diagnostics: unknown[][] = []
  const rt = {
    bounce: {},
    run: { gate: { resourcesChanged: () => {} } },
    diag: { engineDiagnostic: (...args: unknown[]) => void diagnostics.push(args) },
  }
  const store = viewProbeStoreOf(rt as never)
  viewProbeKernelsOf(store).kernelsFor(
    fakeDevice({ failCompile: true }).device,
    settings,
    WORD_LIGHT_FORMAT,
  )
  await landed()
  assert.deepEqual(diagnostics, [['view-probes-refused', store.reason, { kind: 'error' }]])
})
