// The sorted translucency turned on and off while the session runs, at a still view: turned on, the view's buffers are asked at its frame's
// entry, its layers drawn blended until they land, the landing draws it again once and the next image sorts, then it rests; turned off — the
// project switch or the run-time one —, the next frame's entry gives back what the view holds, an ask in flight included, and the layers are
// drawn blended. A toggle while a grant is in flight never lets the old answer land on the new state, and ten toggles leave the device's
// ledger as they found it. Each view gives back its own; a change of the fragments kept swaps the buffers, no frame held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, dropSubmitted, openEncoder } from '../../gpu/core/frameRetire.ts'
import { noteFirstImage, pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  disposeOit,
  oitBuffersAwaited,
  oitBuffersLanding,
  oitBuffersOf,
  oitCombineCompiled,
  oitHeld,
} from './oitResources.ts'
import { askOit, prepareOit } from './oitPass.ts'
import { sortsFoldedDepth, startDepthFold } from '../../blend/objectShadow/objectShadowDepthFold.ts'
import { PIXELS, session, settle, started } from './oitResources.fixture.ts'
import { sortedTranslucencyArrived } from './kit.fixture.ts'

installGpuGlobals()
// The sorting's family fetched: an image that sorts has its code, which the packed table's rows for the
// depth are reserved by (`sortsFoldedDepth` over `sortedTranslucencyCode`).
await sortedTranslucencyArrived()

/** The extent of the views' translucency targets, and the fragments a pixel keeps by default. */
const EXTENT = [10, 10] as const,
  KEPT = 4

/** A device past the session's first image, its ledger counting, its combination compiled; the causes its answers draw the views by. */
async function sortingDevice() {
  const fake = fakeDevice(),
    { device } = fake
  const ledger = installGpuDeviceLedger(device)
  noteFirstImage(device)
  const causes: number[] = []
  const gate = { resourcesChanged: (cause: number) => void causes.push(cause) }
  oitCombineCompiled(device, gate)
  await pipelinesSettled(device)
  causes.length = 0
  return { device, ledger, causes, gate }
}

/** A view of a session whose project sorts, one translucent layer in its scene, its settings `context` (the session's, shared by its views). */
function view(
  { device, gate }: Awaited<ReturnType<typeof sortingDevice>>,
  context: Record<string, unknown> = { sortedTranslucentPixels: true },
) {
  const rt = {
    context,
    diag: { engineDiagnostic() {} },
    run: { gate },
    vis: { blendPipelines: { oit: {} } },
    blendState: { blendGpu: [{}], retiredItems: 0 },
    gpu: { device, translucency: { extent: EXTENT } },
  } as never as WebgpuPagesRuntime
  return { rt, context }
}

/** One image of the view: its buffers, where it holds them, taken on an encoder of its own (what `prepareOit` asks). */
function image(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device!
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  const buffers = oitBuffersOf(device, rt.gpu, encoder, EXTENT[0] * EXTENT[1], KEPT, rt)
  dropSubmitted(encoder)
  return buffers
}

test('turned on at a still view: asked at the frame entry, blended until the landing, which draws the view again once; the next image sorts, the view then rests', async () => {
  const d = await sortingDevice()
  const { rt } = view(d)
  try {
    askOit(rt, d.device)
    const landing = oitBuffersLanding(rt.gpu)
    assert.ok(landing, 'asked at the frame entry')
    assert.equal(oitBuffersAwaited(rt.gpu), undefined, 'no frame held for them')
    assert.equal(image(rt), undefined, 'in flight: the layers drawn blended')
    await landing
    assert.deepEqual(d.causes, [CAUSE.sortedBuffers], 'the landing draws the view again')
    assert.ok(image(rt), 'that image sorts')
    askOit(rt, d.device)
    assert.equal(oitBuffersLanding(rt.gpu), undefined, 'held: nothing asked again')
    assert.deepEqual(d.causes, [CAUSE.sortedBuffers], 'nothing more drawn: the view rests')
  } finally {
    disposeOit(d.device, rt.gpu)
  }
})

for (const field of ['sortedTranslucentPixels', 'sortedTranslucentPixelsEnabled'])
  // The frame's entry gives them back (`askOit`); so does the draw, for a view drawn inside another image, which asks nothing at an entry.
  for (const by of ['frame entry', 'draw'])
    test(`${field} turned off: the next ${by} gives the view's buffers back, the layers drawn blended`, async () => {
      const d = await sortingDevice()
      const start = d.ledger.bytes
      const { rt, context } = view(d)
      askOit(rt, d.device)
      await oitBuffersLanding(rt.gpu)
      assert.ok(image(rt), 'sorting')
      assert.ok(d.ledger.bytes > start, 'its buffers held')
      context[field] = false
      if (by === 'draw')
        assert.equal(
          prepareOit(rt, d.device, {} as GPUCommandEncoder, {} as never, false),
          undefined,
          'the layers drawn blended',
        )
      else askOit(rt, d.device)
      assert.equal(oitHeld(rt.gpu), false, 'nothing held')
      destroyRetired(d.device)
      assert.equal(d.ledger.bytes, start, 'the buffers given back')
    })

test('turned off then on while the first buffers are in flight: asked anew at once, the old answer lands on nothing — no cause, no grant taken —, the new one draws the view', async () => {
  const d = await sortingDevice()
  const start = d.ledger.bytes
  const { rt, context } = view(d)
  try {
    askOit(rt, d.device)
    const old = oitBuffersLanding(rt.gpu)
    assert.ok(old, 'in flight')
    const asked = d.ledger.bytes
    assert.ok(asked > start, 'the set in flight is counted from its ask')
    context.sortedTranslucentPixelsEnabled = false
    askOit(rt, d.device)
    assert.equal(oitBuffersLanding(rt.gpu), undefined, 'given back: nothing waited for')
    destroyRetired(d.device)
    assert.equal(d.ledger.bytes, start, 'its set given back at once, before its answer lands')
    context.sortedTranslucentPixelsEnabled = true
    askOit(rt, d.device)
    const anew = oitBuffersLanding(rt.gpu)
    assert.ok(anew && anew !== old, 'asked anew at once, not after the old answer')
    assert.equal(d.ledger.bytes, asked, 'one set counted, never two')
    await Promise.all([old, anew])
    await settle()
    assert.deepEqual(d.causes, [CAUSE.sortedBuffers], 'the new answer alone draws the view')
    assert.ok(image(rt), 'the next image takes the new grant')
  } finally {
    disposeOit(d.device, rt.gpu)
  }
  destroyRetired(d.device)
  assert.equal(d.ledger.bytes, start, 'the old grant destroyed, the new one given back')
})

test('ten toggles, every other one while the grant is in flight, leave the ledger as they found it', async () => {
  const d = await sortingDevice()
  const start = d.ledger.bytes
  const { rt, context } = view(d)
  for (let toggle = 0; toggle < 10; toggle++) {
    context.sortedTranslucentPixels = true
    askOit(rt, d.device)
    if (toggle % 2 === 0) {
      await oitBuffersLanding(rt.gpu)
      assert.ok(image(rt), `toggle ${toggle}: sorting`)
    }
    context.sortedTranslucentPixels = false
    askOit(rt, d.device)
    assert.equal(oitHeld(rt.gpu), false, `toggle ${toggle}: given back`)
  }
  await settle()
  destroyRetired(d.device)
  assert.equal(d.ledger.bytes, start, 'nothing left on the device')
})

test('two views: each gives back its own buffers at its own frame entry, the other view keeping its own till then', async () => {
  const d = await sortingDevice()
  const context = { sortedTranslucentPixels: true } as Record<string, unknown>
  const main = view(d, context).rt,
    side = view(d, context).rt
  try {
    for (const rt of [main, side]) askOit(rt, d.device)
    await settle()
    assert.ok(image(main) && image(side), 'both sorting')
    context.sortedTranslucentPixelsEnabled = false
    askOit(main, d.device)
    assert.equal(oitHeld(main.gpu), false, 'the main view gave its own back')
    assert.equal(oitHeld(side.gpu), true, 'the second view keeps its own till its entry')
    askOit(side, d.device)
    assert.equal(oitHeld(side.gpu), false, 'then gives them back')
  } finally {
    for (const rt of [main, side]) disposeOit(d.device, rt.gpu)
  }
})

test('the packed table keeps the depth rows for an image that sorts alone: none once the project switch is off', async () => {
  const { device } = fakeDevice()
  startDepthFold(device)
  await pipelinesSettled(device)
  const context: Record<string, unknown> = { sortedTranslucentPixels: true }
  const rt = {
    context,
    run: {},
    blendState: { filtersDisplay: false },
    vis: { blendPipelines: { oit: {} } },
  } as never as WebgpuPagesRuntime
  assert.equal(sortsFoldedDepth(rt, device), true, 'sorting: the rows kept')
  context.sortedTranslucentPixels = false
  assert.equal(
    sortsFoldedDepth(rt, device),
    false,
    'off: the programs in place collect, the image does not',
  )
})

test('the fragments kept changed while the view sorts: its buffers given back, the layers blended until the new ones land, no frame held', async () => {
  const s = session(Infinity)
  try {
    noteFirstImage(s.gpu.device)
    await started(s)
    s.causes.length = 0
    const encoder = s.encode()
    assert.equal(
      oitBuffersOf(s.gpu.device, s.owner, encoder, PIXELS, 9, s.host),
      undefined,
      'nine asked: the layers drawn blended meanwhile',
    )
    assert.equal(oitBuffersAwaited(s.owner), undefined, 'no frame held for them')
    dropSubmitted(encoder)
    await settle()
    assert.deepEqual(s.causes, [CAUSE.sortedBuffers], 'their landing draws the view again')
    const nine = oitBuffersOf(s.gpu.device, s.owner, s.encode(), PIXELS, 9, s.host)
    assert.equal(nine?.samples, 9, 'the next image sorts nine')
  } finally {
    s.finish()
  }
})
