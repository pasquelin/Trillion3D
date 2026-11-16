// T4: the subsurface scattering's row of the pass slots wants every image its code would draw in or set the lighting's switches of
// (`SUBSURFACE_SLOT.wanted`, `./wanted.ts`): over every combination of what decides it, wherever the code, run as the renderer runs it
// — the view's settings read at the head of the lit image, its switches read for the lit program, then its passes —, makes the pass's
// resources on the device or turns the lit program's scattering on, the row wants the image. So an image drawn while the code is on
// its way is one the code would have drawn the same; a frame that wants none fetches no byte of it. The row reads the module's word,
// the settings and the frame's facts alone, as it does while the code is absent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassFrame, PassSlotCode } from '../../frame/slots/passSlot.ts'
import { followSubsurfaceSettings } from '../../lighting/subsurfaceProfile/viewProfiles.ts'
import { SUBSURFACE_SLOT } from './engine.ts'
import { loadSubsurfaceCode } from './kit.fixture.ts'

/** What decides whether the scattering draws, in the order a combination's name lists them: the module's word, the settings' switch,
 *  the view's surfaces made with the model's target, the resident clusters asking for one, a lit store and a lit view. */
const DIMENSIONS = ['module', 'switch', 'surfaces', 'clusters', 'lit', 'beauty'] as const
type Dimension = (typeof DIMENSIONS)[number]
type Combination = (dimension: Dimension) => boolean

/** A thin sheet that transmits: a surface whose clusters ask for the subsurface target (`wantsSubsurface`). */
const SHEET = { subsurfaceColor: [0.2, 0.7, 0.1] }

/**
 * A runtime holding combination `has` on `device`, as the row and the code read it: a view of its own (a fresh GPU share, so no state
 * of another combination), the session's settings' switch and the module's word in its gate.
 */
function runtimeOf(device: GPUDevice, has: Combination) {
  return {
    context: {
      subsurfaceScattering: has('switch'),
      subsurfaceGate: { drawn: has('module') },
    },
    gpu: {
      device,
      surfaces: has('surfaces')
        ? { hasSubsurface: true, views: () => [], subsurfaceView: undefined }
        : { hasSubsurface: false },
      allocatedSize: [32, 32],
      targetSize: [32, 32],
    },
    vis: {},
    run: {
      diagnostic: has('beauty') ? 'beauty' : 'clusters',
      depthDrawn: false,
      frame: 1,
      gate: { temporalRevision: 0 },
    },
    lights: { store: { unlit: !has('lit') } },
    layout: {
      clusters: { surfaces: { list: () => (has('clusters') ? [SHEET] : []) }, infoEpoch: 0 },
    },
  } as unknown as WebgpuPagesRuntime
}

/** The combination of rank `set`, each dimension a bit. */
const combinationOf =
  (set: number): Combination =>
  (dimension) =>
    (set & (1 << DIMENSIONS.indexOf(dimension))) !== 0
const nameOf = (has: Combination) =>
  DIMENSIONS.map((d) => `${d} ${has(d) ? 'yes' : 'no'}`).join(', ')

/**
 * T4'S ORACLE: for each combination, whether the code, run as the renderer runs it — the settings read at the head of the lit image
 * (`followSubsurfaceSettings`) —, writes something an image reads: the lit program's switches of the scattering (`switches`), or the
 * pass's resources made on the device (`encode` at `beforeSky`): the textures it labels.
 */
async function oracle() {
  installGpuGlobals()
  const { passSlot } = (await loadSubsurfaceCode()) as { passSlot: PassSlotCode }
  const gpu = fakeDevice()
  const made = () =>
    gpu.textures.filter((texture) => texture.label?.includes('subsurface scattering')).length
  const table: { name: string; writes: boolean; has: Combination }[] = []
  for (let set = 0; set < 1 << DIMENSIONS.length; set++) {
    const has = combinationOf(set)
    const rt = runtimeOf(gpu.device, has)
    followSubsurfaceSettings(rt)
    const switched = passSlot.switches!(rt) !== 0
    const before = made()
    passSlot.encode!(rt, 'beforeSky', { device: gpu.device } as PassFrame)
    table.push({ name: nameOf(has), writes: switched || made() > before, has })
  }
  return table
}

test("the subsurface scattering's row wants every image its code draws in or sets the lighting's switches of", async () => {
  const table = await oracle()
  assert.equal(table.length, 64)
  const writing = table.filter(({ writes }) => writes)
  assert.ok(writing.length > 0, 'the oracle sees the code write')
  const device = fakeDevice().device
  const missed = writing.filter(({ has }) => !SUBSURFACE_SLOT.wanted(runtimeOf(device, has)))
  assert.deepEqual(
    missed.map(({ name }) => name),
    [],
  )
})

test('the row wants nothing while the module is off, whatever the settings and the surfaces', () => {
  const device = fakeDevice().device
  for (let set = 0; set < 1 << DIMENSIONS.length; set++) {
    const has = combinationOf(set)
    if (has('module')) continue
    assert.equal(SUBSURFACE_SLOT.wanted(runtimeOf(device, has)), false, nameOf(has))
  }
})

test('the row wants nothing where no surface may carry the model, whatever the settings', () => {
  const device = fakeDevice().device
  const bare = (dimension: Dimension) => dimension !== 'surfaces' && dimension !== 'clusters'
  assert.equal(SUBSURFACE_SLOT.wanted(runtimeOf(device, bare)), false)
  // A sheet among the resident clusters: the next targets carry the model, the code is asked ahead of them.
  const asked = (dimension: Dimension) => dimension !== 'surfaces'
  assert.equal(SUBSURFACE_SLOT.wanted(runtimeOf(device, asked)), true)
})

test('the row wants nothing once the settings leave the pass off, the image a view read them on included', () => {
  const all = () => true
  const rt = runtimeOf(fakeDevice().device, all)
  assert.equal(SUBSURFACE_SLOT.wanted(rt), true, 'on: wanted')
  ;(rt.context as unknown as Record<string, unknown>).subsurfaceScattering = false
  assert.equal(SUBSURFACE_SLOT.wanted(rt), false, 'off: the very next ask reads it')
})
