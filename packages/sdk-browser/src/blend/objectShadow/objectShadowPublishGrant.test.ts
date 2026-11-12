// The table made aside for the records of the translucent surfaces' own shadow: a device that cannot make it,
// the grant awaited before it is used, the refusal's size, and the frames held on the device's answer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import {
  objectShadowReadResources,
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
    const bigger = input(4 * 16384, () => 0)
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
  const rt = s.rt as unknown as { gpu: { device: GPUDevice } }
  rt.gpu.device = s.device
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

// #1576: a table past three quarters full is grown aside while it serves the images, none waiting.
test('the table grows before it is full: once its free rows fall under what one image brought, its successor is made while it serves, none waits (#1576)', async () => {
  const s = setup('texture', 1)
  try {
    const rows = () => s.created.map(({ size }) => size[1])
    // Two rows (an item row, a record row): a table of two, no room beyond them.
    await adopt(
      s,
      input(2, () => 0),
    )
    assert.deepEqual(rows(), [2])
    // Three rows, past it: the image waits for a table of three. One image brought a row.
    const fuller = input(20000, () => 0)
    await adopt(s, fuller)
    assert.deepEqual(rows(), [2, 3], 'grown to the rows, half again over two')
    // The table of three holds the three rows, its free rows (none) under what an image brings: its successor is asked aside.
    assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, fuller), 'served')
    assert.equal(objectShadowTableAwaited(s.rt), undefined, 'no image waits')
    assert.deepEqual(rows(), [2, 3, 5], "the rows and the next image's, half again over three")
    await settle()
    // Five rows, past the table in place: its successor, adopted at the image's start, holds them.
    const more = input(4 * 16384, () => 0)
    nextFrame(s)
    assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, more))
    assert.equal(objectShadowTableAwaited(s.rt), undefined)
  } finally {
    releaseObjectShadowRead({})
  }
})

test('a table whose records do not grow keeps no room: nothing is asked beyond its rows (#1576)', async () => {
  const s = setup('texture', 1)
  try {
    const items = input(2, () => 0)
    await adopt(s, items)
    for (let image = 0; image < 3; image++) {
      assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
      nextFrame(s)
    }
    assert.deepEqual(
      s.created.map(({ size }) => size[1]),
      [2],
      'one table, of the rows alone',
    )
  } finally {
    releaseObjectShadowRead({})
  }
})

// A table grown ahead and refused leaves the one in place serving; the records that then need as many rows are said to go without.
test('a table grown ahead and refused is said, and the table the records then need, not asked again, says the surfaces go without (#1576)', async () => {
  let failing = false
  const s = setup('texture', 1, {
    pop: () => Promise.resolve(failing ? ({ message: 'oom' } as unknown) : null),
  })
  try {
    await adopt(
      s,
      input(2, () => 0),
    )
    const fuller = input(20000, () => 0)
    await adopt(s, fuller)
    failing = true
    assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, fuller), 'served')
    await settle()
    assert.equal(s.diagnostics.length, 1, 'the growth ahead refused, said')
    const more = input(4 * 16384, () => 0)
    nextFrame(s)
    assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, more), false)
    assert.equal(s.diagnostics.length, 2, 'the records past it go without: said')
    assert.match(String(s.diagnostics[1]![1]), /take no shadow of their own/)
  } finally {
    releaseObjectShadowRead({})
  }
})

/** The fixture's runtime given a scene of one root whose blended surface asks its shadow, and casts where `casting` says
 *  (`objectShadowCastersOf`). */
function scene(s: Setup, casting: boolean) {
  const node = { castShadow: casting, castsShadowMaps: true }
  Object.assign(s.rt as object, {
    context: {},
    blendState: {
      blendGpu: [{ drawSource: { node }, surface: { transparentShadow: true, transparent: true } }],
    },
    layout: {
      selectionRoots: [{ pages: [{ drawSource: { node } }], localBox: [0, 0, 0, 1, 1, 1] }],
    },
  })
}

// #1576: known ahead, made ahead: the first table is asked once the scene holds a caster, before any image has records.
test('the first table is made ahead once the scene holds a caster: the first image with records waits for nothing', async () => {
  const s = setup('texture', 1)
  try {
    const tables = () =>
      (s.created as { label?: string }[]).filter(({ label }) => label?.endsWith('packed table'))
    scene(s, false)
    assert.ok(objectShadowReadResources(s.rt, s.device), 'the stand-ins, no caster yet')
    assert.equal(tables().length, 0, 'no caster, no table')
    scene(s, true)
    nextFrame(s)
    objectShadowReadResources(s.rt, s.device)
    assert.equal(tables().length, 1, 'asked ahead')
    assert.equal(objectShadowTableAwaited(s.rt), undefined, 'no image waits for it')
    await settle()
    nextFrame(s)
    assert.ok(
      publishObjectShadowRead(
        s.rt,
        s.device,
        s.encoder,
        s.frame,
        input(2, () => 0),
      ),
      'the first records are served at once',
    )
    assert.equal(objectShadowTableAwaited(s.rt), undefined)
  } finally {
    releaseObjectShadowRead({})
  }
})
