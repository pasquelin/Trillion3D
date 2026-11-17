// What the sorted translucency swaps in after the session's first image — its first buffers, its combination, the pass that folds the depth into
// the packed table — holds no frame, the layers drawn blended meanwhile; its landing draws the view again, a still one too, once, and the view rests.
// A barrier waits for it (`flushWebgpuPages`), so the image it ends on holds the layers sorted: for the buffers through `oitLanding`, for the
// combination and the fold through the ledger they are swapped in by (`swapsSettled`), each answered once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { HOLD_WITHIN, establishedRt, keptImage } from '../../frame/loop/hold.fixture.ts'
import { holdWebgpuFrame } from '../../frame/loop/hold.ts'
import { openWhy } from '../../diagnostic/why/window.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { dropSubmitted } from '../../gpu/core/frameRetire.ts'
import {
  noteFirstImage,
  pipelinesSettled,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  disposeOit,
  oitBuffersOf,
  oitCombineCompiled,
  oitCombinePipelines,
  startOitCombine,
} from './oitResources.ts'
import { askOit, oitLanding, prepareOit } from './oitPass.ts'
import { depthFoldReady } from '../../blend/objectShadow/objectShadowDepthFold.ts'
import { PIXELS, SAMPLES, session, settle, started } from './oitResources.fixture.ts'

installGpuGlobals()

/** A frame gate that keeps the causes it is told. */
function told() {
  const causes: number[] = []
  return { causes, gate: { resourcesChanged: (cause: number) => void causes.push(cause) } }
}

/** A session past its first image whose project sorts, its translucent `layers`, on a device that reads the depth from `objectShadowRead`. */
function sorting(layers: object[], objectShadowRead?: string) {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const { causes, gate } = told()
  const rt = {
    context: { sortedTranslucentPixels: true },
    diag: { engineDiagnostic() {} },
    run: { gate },
    vis: { blendPipelines: { oit: {}, objectShadowRead } },
    blendState: { blendGpu: layers, retiredItems: 0 },
    gpu: { device, translucency: { extent: [10, 10] } },
  } as never as WebgpuPagesRuntime
  return { device, causes, rt }
}

test('a still view is drawn again once its first sorted buffers, asked after its first image, land, and rests again', async () => {
  const { rt, device, why } = establishedRt()
  const s = session(Infinity, 'oom', rt.run.gate)
  try {
    const reader = openWhy(why)
    noteFirstImage(s.gpu.device)
    const encoder = s.encode()
    assert.equal(
      oitBuffersOf(s.gpu.device, s.owner, encoder, PIXELS, SAMPLES, s.host),
      undefined,
      'asked: the layers drawn blended',
    )
    assert.equal(holdWebgpuFrame(rt, device), true, 'still while they are in flight')
    await settle()
    dropSubmitted(encoder)
    assert.equal(holdWebgpuFrame(rt, device), false, 'landed: the still view drawn again')
    assert.ok(await s.image(), 'that image takes them: the layers sorted')
    keptImage(rt)
    let images = 0
    for (; images < HOLD_WITHIN && !holdWebgpuFrame(rt, device); images++) keptImage(rt)
    assert.ok(images < HOLD_WITHIN, 'and held again: never drawn for ever')
    const named = reader.read()!.images.filter(({ causes }) => causes.includes('sortedBuffers'))
    assert.equal(named.length, 1, 'one image drawn for the landing')
  } finally {
    s.finish()
  }
})

test('a refusal of the first buffers draws the view again, asked anew with fewer samples; a pool refused beside the buffers held does not', async () => {
  const refused = session(0)
  try {
    noteFirstImage(refused.gpu.device)
    assert.equal(await refused.image(), undefined)
    assert.deepEqual(refused.causes, [CAUSE.sortedBuffers], 'the next image asks fewer samples')
  } finally {
    refused.finish()
  }
  const grown = session(Infinity)
  try {
    const buffers = await started(grown)
    assert.deepEqual(grown.causes, [CAUSE.sortedBuffers], 'granted: the next image takes them')
    buffers.own.nodes = 400_000
    grown.refusing.limit = 0
    await grown.image()
    await grown.image()
    assert.deepEqual(grown.causes, [CAUSE.sortedBuffers], 'a growth refused moves no image')
  } finally {
    grown.finish()
  }
})

test('a combination an image wanted after the first image draws the view again as it lands, told once however many frames wanted it', async () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const { causes, gate } = told()
  for (let frame = 0; frame < 3; frame++) assert.equal(oitCombineCompiled(device, gate), false)
  assert.deepEqual(causes, [], 'nothing told while it compiles')
  await pipelinesSettled(device)
  const each = oitCombinePipelines(device).map(() => CAUSE.blendPipelines)
  assert.deepEqual(causes, each, 'each pipeline told once as it landed')
  assert.equal(oitCombineCompiled(device, gate), true)
  assert.deepEqual(causes, each, 'compiled: nothing more')
})

test('the depth fold an image that sorts wanted after the first image draws the view again as it lands', async () => {
  const { device, causes, rt } = sorting([{}], 'foldedDepth')
  startOitCombine(device)
  await pipelinesSettled(device)
  const sorted = prepareOit(rt, device, {} as GPUCommandEncoder, {} as never, false)
  assert.equal(sorted, undefined, 'the fold compiling: the layers drawn blended')
  assert.deepEqual(causes, [])
  await pipelinesSettled(device)
  assert.deepEqual(causes, [CAUSE.blendPipelines], 'its landing draws the view again')
})

test('a barrier waits for what the sorting swapped in — its combination compiling, its first buffers in flight, then granted and taken by no image —, for nothing once offered, nor where nothing sorts', async () => {
  const layers: object[] = []
  const { device, causes, rt } = sorting(layers)
  try {
    oitCombineCompiled(device, rt.run.gate)
    assert.equal(oitLanding(rt), undefined, 'no layer to sort: nothing waited for')
    layers.push({})
    askOit(rt, device)
    const compiling = swapsSettled(device)
    assert.ok(compiling, 'the combination compiling: waited for, in the ledger it is swapped in by')
    assert.equal(oitLanding(rt), undefined, 'and not a second time')
    await compiling
    assert.equal(oitLanding(rt), undefined, 'landed, no buffers asked yet')
    askOit(rt, device)
    const granting = oitLanding(rt)
    assert.ok(granting, 'the first buffers in flight: waited for')
    await granting
    assert.deepEqual(causes.at(-1), CAUSE.sortedBuffers)
    assert.ok(
      oitLanding(rt),
      'granted, taken by no image yet: the barrier draws the image that takes them',
    )
    assert.equal(
      oitLanding(rt),
      undefined,
      'offered once: an image that took none is not drawn again for them',
    )
  } finally {
    disposeOit(device, rt.gpu)
  }
})

test('a barrier waits for the depth fold an image that sorts with the depth in the table swapped in, in the ledger, once', async () => {
  const { device, rt } = sorting([{}], 'foldedDepth')
  startOitCombine(device)
  await pipelinesSettled(device)
  // The image that wanted it swaps it in (`prepareOit`, `followDepthFold`).
  assert.equal(prepareOit(rt, device, {} as GPUCommandEncoder, {} as never, false), undefined)
  const folding = swapsSettled(device)
  assert.ok(folding, 'the fold compiling: waited for')
  assert.equal(oitLanding(rt), undefined, 'and not a second time')
  await folding
  assert.equal(depthFoldReady(device), true, 'landed')
  assert.equal(swapsSettled(device), undefined)
})
