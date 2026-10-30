// The table made aside for the records of the translucent surfaces' own shadow: a device that cannot make it,
// the grant awaited before it is used, the refusal's size, and the frames held on the device's answer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import {
  objectShadowTableAwaited,
  publishObjectShadowRead,
  releaseObjectShadowRead,
} from './objectShadowSelf.ts'
import { deviceAnswering } from '../../frame/loop/deviceAnswer.ts'
import { heldOnAnswer } from '../../frame/loop/deviceAnswer.fixture.ts'
import {
  adopt,
  input,
  nextFrame,
  settle,
  setup,
  type Setup,
} from './objectShadowPublish.fixture.ts'

installGpuGlobals()

test('a table the device cannot make leaves the one the view had, and is not asked again each image', async () => {
  let failing = false
  const s = setup('texture', 1, {
    pop: () => Promise.resolve(failing ? ({ message: 'oom' } as unknown) : null),
  })
  try {
    const small = input(2, () => 0)
    await adopt(s, small)
    assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, small))
    failing = true
    const big = input(20000, () => 0)
    big.casting.fill(1)
    nextFrame(s)
    publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, big)
    await settle()
    nextFrame(s)
    const made = s.created.length
    // The rows asked do not fit the table kept: nothing is bound, and no other is made.
    assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, big), false)
    assert.equal(s.created.length, made)
    assert.equal(s.diagnostics.length, 1)
    assert.equal(s.diagnostics[0]![0], 'gpu-out-of-memory')
    // The rows that fit the table kept are served by it.
    assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, small))
  } finally {
    releaseObjectShadowRead({})
  }
})

test('the table made aside is not used before the device grants it, nor are two asked at once', async () => {
  let grant: (error: unknown) => void = () => {}
  const s = setup('texture', 1, { pop: () => new Promise((resolve) => (grant = resolve)) })
  try {
    const items = input(2, () => 0)
    assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items), false)
    const bigger = input(20000, () => 0)
    bigger.casting.fill(1)
    nextFrame(s)
    assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, bigger), false)
    assert.equal(s.created.length, 1, 'one grow in flight, the next waits for it')
    grant(null)
    await settle()
    assert.equal(
      publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items),
      false,
      'granted, but adopted at the start of the next image',
    )
    nextFrame(s)
    assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  } finally {
    releaseObjectShadowRead({})
  }
})

test('a refusal records the size that failed, and the exact rows asked are tried before any margin', async () => {
  const limit = { rows: Infinity }
  const sizes: number[] = []
  const s: Setup = setup('texture', 1, {
    pop: () => {
      const rows = s.created.at(-1)!.size[1]!
      sizes.push(rows)
      return Promise.resolve(rows > limit.rows ? ({ message: 'oom' } as unknown) : null)
    },
  })
  try {
    // Ten rows of items: a table of eleven rows or so.
    const held = input(10 * 16384, () => 0)
    await adopt(s, held)
    assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, held))
    const rows = s.created.at(-1)!.size[1]!
    // One row more: half again over the rows held is asked first and refused, the exact rows are then asked and granted.
    const more = input(11 * 16384, () => 0)
    limit.rows = rows + 1
    nextFrame(s)
    assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, more), false)
    await settle()
    assert.ok(sizes.at(-1)! > rows + 1, 'the margin was asked first')
    nextFrame(s)
    assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, more), false)
    await settle()
    assert.equal(sizes.at(-1), rows + 1, 'then the exact rows')
    nextFrame(s)
    assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, more))
  } finally {
    releaseObjectShadowRead({})
  }
})

test('the frames wait for the table the records need (a device answer), until the device grants it', async () => {
  let grant: (error: unknown) => void = () => {}
  const s = setup('texture', 1, { pop: () => new Promise((resolve) => (grant = resolve)) })
  try {
    assert.equal(objectShadowTableAwaited(s.rt), undefined, 'nothing asked, nothing awaited')
    const items = input(2, () => 0)
    assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items), false)
    const answer = objectShadowTableAwaited(s.rt)
    assert.ok(answer, 'the first table is awaited')
    grant(null)
    await answer
    assert.equal(objectShadowTableAwaited(s.rt), undefined, 'granted, no longer awaited')
    nextFrame(s)
    assert.ok(
      publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items),
      'adopted at the next image',
    )
    const bigger = input(20000, () => 0)
    bigger.casting.fill(1)
    nextFrame(s)
    assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, bigger), false)
    assert.ok(objectShadowTableAwaited(s.rt), 'a growth the records do not fit in is awaited too')
  } finally {
    releaseObjectShadowRead({})
  }
})

test('the frame loop holds the next frames on the table the discovering frame asked, until it is granted', async () => {
  let grant: (error: unknown) => void = () => {}
  const s = setup('texture', 1, { pop: () => new Promise((resolve) => (grant = resolve)) })
  const rt = s.rt as unknown as { gpu: { device: GPUDevice }; run: { hold: { heldOn?: string } } }
  rt.gpu.device = s.device
  rt.run.hold = {}
  try {
    assert.equal(deviceAnswering(s.rt), false, 'nothing asked, nothing held')
    assert.equal(
      publishObjectShadowRead(
        s.rt,
        s.device,
        s.encoder,
        s.frame,
        input(2, () => 0),
      ),
      false,
    )
    assert.equal(deviceAnswering(s.rt), true)
    assert.equal(heldOnAnswer(s.rt), 'translucent object shadow table')
    grant(null)
    await objectShadowTableAwaited(s.rt)
    assert.equal(deviceAnswering(s.rt), false, 'granted: the frames are drawn again')
  } finally {
    releaseObjectShadowRead({})
  }
})
