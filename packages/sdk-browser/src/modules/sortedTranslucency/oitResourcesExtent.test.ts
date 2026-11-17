// #1576: the translucency targets' extent changes with a scale step. The buffers in place serve an image of fewer pixels while
// its own are made aside, and those of more pixels are asked ahead of the swap that brings them: no image waits for them. Buffers are
// compared by identity alone: a failure that printed them would print the whole device they hold.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { oitBuffersAhead, oitBuffersAwaited, oitBuffersOf, oitBytesAhead } from './oitResources.ts'
import { PIXELS, SAMPLES, headsOf, session, settle, started } from './oitResources.fixture.ts'
import { asksAside, swapAsideTargets } from '../../frame/prepare/targetsAside.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { sortedTranslucencyArrived } from './kit.fixture.ts'

// The sorting's family fetched: the targets' swap and room read its buffers through its code once it
// arrived (`sortedTranslucencyCode`), as a session that holds buffers has it — only its code makes them.
await sortedTranslucencyArrived()

/** One image of `pixels` pixels: a new encoder, the buffers asked for it, the device's answers awaited. */
async function imageAt(s: ReturnType<typeof session>, pixels: number) {
  const encoder = s.encode()
  const buffers = oitBuffersOf(s.gpu.device, s.owner, encoder, pixels, SAMPLES, s.host)
  const awaited = oitBuffersAwaited(s.owner)
  await settle()
  dropSubmitted(encoder)
  return { buffers, awaited }
}

test('an image of fewer pixels is drawn on the buffers in place while its own are made aside, none waiting', async () => {
  const s = session(Infinity)
  try {
    const held = await started(s)
    const smaller = await imageAt(s, PIXELS / 2)
    assert.ok(smaller.buffers === held, 'the buffers in place serve it')
    assert.equal(smaller.awaited, undefined, 'no image waits')
    const next = await imageAt(s, PIXELS / 2)
    assert.equal(next.buffers?.pixels, PIXELS / 2, 'its own, adopted at the start of an image')
    assert.ok(next.buffers !== held, 'in place of those, retired then')
  } finally {
    s.finish()
  }
})

test('the buffers of a larger extent are asked ahead of its swap, the buffers in place serving meanwhile, and adopted with it', async () => {
  const s = session(Infinity)
  try {
    const held = await started(s)
    const ahead = () => oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.host)
    assert.equal(ahead(), 'asked', 'asked: the swap waits')
    assert.equal(oitBuffersAwaited(s.owner), undefined, 'no image waits')
    const before = await imageAt(s, PIXELS)
    assert.ok(before.buffers === held, 'the targets in place draw with the buffers in place')
    assert.equal(ahead(), 'ready', 'granted, kept for the swap')
    const meanwhile = await imageAt(s, PIXELS)
    assert.ok(meanwhile.buffers === held, 'the targets in place draw on with the buffers in place')
    assert.equal(ahead(), 'ready', 'kept through their images')
    const swapped = await imageAt(s, PIXELS * 2)
    assert.equal(swapped.buffers?.pixels, PIXELS * 2, 'the image swapped in sorts at once')
    assert.equal(swapped.awaited, undefined)
  } finally {
    s.finish()
  }
})

test('buffers asked ahead for a swap that never came go, and those in place grow again', async () => {
  const s = session(Infinity)
  try {
    await started(s)
    assert.equal(oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.host), 'asked')
    for (let k = 0; k < 3; k++) await imageAt(s, PIXELS)
    const pools = s.gpu.destroyed.length
    await imageAt(s, PIXELS)
    assert.equal(s.gpu.destroyed.length, pools, 'nothing more is let go')
    assert.equal(
      oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.host),
      'asked',
      'asked again: the grant kept for it went',
    )
  } finally {
    s.finish()
  }
})

// A view at rest draws no image: nothing adopts a growth granted for the extent in place. The buffers asked ahead never wait for one.
test('a growth granted for the extent in place gives way to the buffers asked ahead: the swap comes with no image drawn (#1576)', async () => {
  const s = session(Infinity)
  try {
    const held = await started(s)
    held.own.nodes = 400_000
    await s.image()
    const ahead = () => oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.host)
    const answers = []
    for (let frame = 0; frame < 4; frame++) {
      answers.push(ahead())
      await settle()
    }
    assert.deepEqual(
      answers,
      ['asked', 'ready', 'ready', 'ready'],
      'ready at the frame after the ask',
    )
  } finally {
    s.finish()
  }
})

/** The bytes of the pool made for buffers asked ahead for twice the pixels, on a device that refuses none. */
async function aheadPoolBytes() {
  const s = session(Infinity)
  try {
    await started(s)
    const sizes: number[] = []
    const create = s.gpu.device.createBuffer.bind(s.gpu.device)
    Object.assign(s.gpu.device, {
      createBuffer(descriptor: GPUBufferDescriptor) {
        if (descriptor.label === 'Trillion3D sorted translucency pool') sizes.push(descriptor.size)
        return create(descriptor)
      },
    })
    oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.host)
    await settle()
    return maxOf(sizes)
  } finally {
    s.finish()
  }
}

test('buffers asked ahead that the device grants smaller than wanted are refused for the swap: none kept, those in place keep their limits (#1576)', async () => {
  const limit = (await aheadPoolBytes()) - 1
  const s = session(Infinity)
  try {
    const held = await started(s)
    // The pool asked ahead is refused, its half granted: an image at the new extent would sum the fragments past it.
    s.refusing.limit = limit
    const heads = headsOf(s)
    const ahead = (fresh = false) =>
      oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.host, fresh)
    assert.equal(ahead(), 'asked')
    await settle()
    assert.equal(ahead(), 'refused', 'never swapped in')
    assert.ok(heads.made() > 0 && heads.destroyed() === heads.made(), 'nothing made for it stays')
    assert.equal(held.own.cap, Infinity, 'the pool in place may grow as before')
    assert.equal(held.own.refusal, undefined, 'no refusal stands for the buffers in place')
    assert.ok((await imageAt(s, PIXELS)).buffers === held, 'the buffers in place serve on')
    s.refusing.limit = Infinity
    assert.equal(ahead(true), 'asked', 'a set asked again asks them again')
  } finally {
    s.finish()
  }
})

// The swap's entry reads the sorted translucency's buffers of the extent the set brings (`oitReadyFor`): a view that sorts (the project's
// switch on, the stage among its programs) holding buffers of fewer pixels keeps its targets in place till those are granted.
test('a set granted aside is not swapped in while the buffers of its extent are asked (#1576)', async () => {
  const s = session(Infinity)
  try {
    await started(s)
    const gpu = s.owner as { targetGrant?: unknown }
    const aside = {
      mode: 'aside',
      granted: true,
      settled: true,
      dropped: false,
      set: { gpu: { translucency: { extent: [200, 100] } } },
    }
    gpu.targetGrant = aside
    const rt = {
      gpu,
      context: { sortedTranslucentPixels: true },
      vis: { blendPipelines: { oit: {} } },
      ...s.host,
    } as unknown as WebgpuPagesRuntime
    assert.equal(swapAsideTargets(rt, s.gpu.device), false, 'not swapped in')
    assert.equal(gpu.targetGrant, aside, 'the set waits aside, its buffers asked')
  } finally {
    s.finish()
  }
})

// The room for a second set of targets beside those in place is the room for their sorted translucency's buffers too, asked with them.
test('targets of a larger extent are asked aside only where the room holds the sorted buffers of their extent too (#1576)', async () => {
  const s = session(Infinity)
  try {
    await started(s)
    const box = { limit: Infinity },
      ledger = installGpuDeviceLedger(s.gpu.device, { limit: () => box.limit })
    const view = {}
    const rt = {
      gpu: Object.assign(s.owner, {
        targetGrant: undefined,
        hdrTexture: {},
        displaySize: [200, 100],
        device: s.gpu.device,
      }),
      views: { active: view, main: view },
      capture: { capturing: false },
      vis: { visView: {}, blendPipelines: { oit: {} } },
      context: { sortedTranslucentPixels: true },
      blendState: { filtersDisplay: true, blendGpu: [{}] },
    } as unknown as WebgpuPagesRuntime
    const asked = {
      width: 200,
      height: 100,
      renderWidth: 200,
      renderHeight: 100,
      scale: 1,
      apart: false,
    }
    const requestedBytes = 1_000_000,
      buffers = oitBytesAhead(s.gpu.device, s.owner, 200 * 100, SAMPLES)
    assert.ok(buffers > 0, 'the buffers in place hold fewer pixels')
    box.limit = ledger.bytes + requestedBytes + buffers
    assert.equal(
      asksAside(rt, { ...asked, requestedBytes }),
      true,
      'room for both and their buffers',
    )
    box.limit -= 1
    assert.equal(asksAside(rt, { ...asked, requestedBytes }), false, 'no room for their buffers')
  } finally {
    s.finish()
  }
})
