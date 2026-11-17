// A frame dropped after it baked the tone table — the translucent object shadows' table awaited
// (`encodeVis.ts`), a throw while encoding, a refused submit — ran none of its passes: the table holds
// what it held, but for the words its bake sent to the queue, and the view's canvas shows the image
// before. What the frame recorded of its bake and of the view's grade is the table's and the view's
// only once it is submitted (`commitOnSubmit`): the next image bakes again, and a view at rest is drawn
// again in its grade — never held on the grade before, alone or beside a view of another grade that
// bakes the session's one table for itself. An image composed again meanwhile reads the table baked
// back as the last bake submitted left it (`restore`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { settingsWritten, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  swapsSettled,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { askToneBake, createToneLut } from '../../lighting/toneLut.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuView } from '../../frame/backend/state/view.ts'
import { askToneTable, encodeToneTable, toneMoving } from './toneFrame.ts'

/** A gate no landing is heard by: the bake is asked before the session's first image. */
const NO_GATE: LandingGate = { resourcesChanged() {} }

installGpuGlobals()

type Context = WebgpuPagesRuntime['context']

/** A context of its own whose white balance is `kelvins`. */
const graded = (kelvins: number) =>
  trackSettings({ whiteTemperature: kelvins }) as unknown as Context

/** Writes `settings` into `context`, as a page's write does. */
function write(context: Context, settings: object) {
  Object.assign(context, settings)
  settingsWritten(context)
}

/** A lit view whose tone table is the engine's own on a fake device, its baking compiled: `bakes`
 *  counts the passes that bake it, `image` encodes the drawn view's table and submits or drops it. */
async function toned() {
  const { device, dispatches } = fakeDevice()
  const lut = createToneLut(device)
  askToneBake(device, NO_GATE)
  await pipelinesSettled(device)
  const rt = {
    gpu: { deferred: { toneLut: lut } },
    run: { diagnostic: 'beauty' },
    lights: { store: { unlit: false, environment: {} } },
    context: graded(5000),
    views: { active: {} },
  } as unknown as WebgpuPagesRuntime
  const bakes = () => dispatches.filter(({ entryPoint }) => entryPoint === 'bakeTable').length
  function image(submitted: boolean) {
    const encoder = device.createCommandEncoder()
    encodeToneTable(rt, encoder)
    if (!submitted) return dropSubmitted(encoder)
    device.queue.submit([encoder.finish()])
    commitSubmitted(encoder)
  }
  /** `view` drawn, in `context`. */
  const drawing = (view: WebgpuView, context: Context) =>
    Object.assign(rt, { views: { active: view }, context })
  return { rt, lut, bakes, image, drawing }
}

test("the tone table's baking is known ahead once the lighting is made, the host's unlit view too: the first image waits for it; asked after it, no frame held, a page's read waits for it and its landing draws the view again", async () => {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const rt = {
    gpu: { deferred: {} },
    run: { gate, diagnostic: 'beauty' },
    lights: { store: { unlit: true, unlitAsked: true, environment: {} } },
  } as unknown as WebgpuPagesRuntime
  const opening = fakeDevice().device
  askToneTable(rt, opening)
  // Was: the unlit view asked nothing, and the image lit after it held its frames for the bake.
  assert.equal(pipelinesCompiling(opening), true, 'the first image waits for it, the view unlit')
  await pipelinesSettled(opening)
  assert.deepEqual(told, [], 'made for the first image: no landing told')
  const later = fakeDevice().device
  noteFirstImage(later)
  askToneTable(rt, later)
  assert.equal(pipelinesCompiling(later), false, 'asked after the first image: no frame held')
  const read = swapsSettled(later)
  assert.ok(read, "a page's read waits for it")
  await read
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  askToneTable(rt, later)
  assert.equal(told.length, 1, 'a compiled program is only read')
})

test('a grade whose frame is dropped after its bake is baked again, the view drawn again in it: it never rests on the grade before', async () => {
  const { rt, bakes, image } = await toned()
  image(true)
  assert.equal(toneMoving(rt), false, 'its grade drawn: at rest')
  write(rt.context, { whiteTemperature: 9000 })
  assert.equal(toneMoving(rt), true, 'a grade written: drawn again')
  image(false)
  assert.equal(bakes(), 2, 'the frame dropped baked it')
  assert.equal(toneMoving(rt), true, 'its canvas still shows the grade before: drawn again')
  image(true)
  assert.equal(bakes(), 3, 'baked again by the next image')
  assert.equal(toneMoving(rt), false, 'and drawn in it: at rest')
})

test('two views of two grades bake the one table: a frame of one dropped after its bake leaves it drawn again, the table baked again for each', async () => {
  const { rt, bakes, image, drawing } = await toned()
  const main = rt.context,
    first = rt.views.active,
    pane = {} as WebgpuView,
    panes = graded(9000)
  image(true)
  drawing(pane, panes)
  image(true)
  assert.equal(bakes(), 2, 'baked for the pane: the table holds its grade')
  drawing(first, main)
  write(main, { whiteTemperature: 6500 })
  image(false)
  assert.equal(toneMoving(rt), true, 'the main view’s canvas shows its grade before: drawn again')
  image(true)
  assert.equal(bakes(), 4, 'baked again for it, never composed through the pane’s grade')
  assert.equal(toneMoving(rt), false)
  drawing(pane, panes)
  assert.equal(toneMoving(rt), false, 'the pane’s image stands in its grade')
  image(true)
  assert.equal(bakes(), 5, 'its next image bakes its own again')
})

test('a table a frame dropped baked at another size is baked back at its size for an image composed again, once', async () => {
  const { rt, lut, bakes, image } = await toned()
  image(true)
  const side = lut.side
  lut.restore()
  assert.equal(bakes(), 1, 'no bake dropped: nothing to put back')
  write(rt.context, { lutSize: side / 2 })
  image(false)
  assert.equal(lut.side, side / 2, 'the frame dropped made the texture again')
  lut.restore()
  assert.equal(bakes(), 3, 'baked back, submitted on its own')
  assert.equal(lut.side, side, 'at the size the image submitted read')
  lut.restore()
  assert.equal(bakes(), 3, 'nothing more to put back')
  assert.equal(toneMoving(rt), true, 'the view is drawn again in its new grade')
})
