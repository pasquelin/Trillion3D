// The FPS rule over the backdrop, drifting clouds and barriers: clouds that stand or that the capture
// keeps out are captured no more as the world's clock runs; a page's read after a drag, a sun moved
// or a film written at each image, or a picture written, ends on the cube that holds what it saw.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import type { CubeBarrier } from './schedule.ts'
import { TRACED, TWO_CUBES, capturing, cloudsOf, cloudsOver } from './captureParked.fixture.ts'

// The clouds' time moves the faces only where the capture draws the clouds and they drift or storm
// (`capturedClouds`, `cloudMaterialReadsTime`): clouds that stand, or that the capture keeps out,
// let a still view come to rest as the world's clock runs, sliced or made whole at each image;
// switched into the capture, drifting clouds are made again once, then as the clock moves.
test('over the backdrop, clouds that stand or that the capture keeps out are captured no more as the world’s clock runs; drifting or storming in it, they are followed', async () => {
  for (const sliced of [true, false]) {
    let landings = 0
    const { kit, capture, frame, work, base } = capturing(
      { realTimeCapture: true },
      { sliced, landed: () => landings++ },
    )
    const over = cloudsOver(kit.device, base)
    let time = 0
    /** An image of the clouds of `part`, the world's clock moved by an image unless `paused`. */
    const image = (part: CloudPart, paused = false) =>
      frame(undefined, over(part, paused ? time : (time += 1 / 60)))
    const traces = () => kit.computePasses.filter(({ label }) => label === TRACED).length
    const stills = [
      ['no wind scale', cloudsOf({ wind: [1, 1, 0.5, 0] })],
      ['no wind axis', cloudsOf({ wind: [0, 0, 0, 0.333333] })],
      ['kept out of the capture', cloudsOf({ inSkyCapture: false })],
    ] as const
    for (let tries = 0; tries < 40 && !capture.ready; tries++) await image(stills[0][1], true)
    for (const [name, part] of stills) {
      for (let at = 0; at < 60; at++) await image(part)
      assert.equal(capture.owed, false, `${name}: its cubes made whole as the clock runs`)
      const before = work(),
        rested = landings
      for (let at = 0; at < 30; at++) await image(part)
      assert.equal(work(), before, `${name}: the clock runs, nothing captured`)
      assert.equal(landings, rested, `${name}: the bounce’s light begun at none of the images`)
    }
    assert.ok(traces() > 0, 'the clouds that stand in the capture traced in its faces')
    const timed = [
      ['drift', cloudsOf({})],
      ['storm', cloudsOf({ wind: [0, 0, 0, 0], stormAmount: 1 })],
    ] as const
    for (const [name, part] of timed) {
      const switched = work()
      await image(part, true)
      assert.ok(work() > switched, `${name}: switched into the capture, captured again`)
      for (let at = 0; at < 60; at++) await image(part, true)
      assert.equal(capture.owed, false, `${name}, a paused world: its cubes made whole`)
      const stood = work()
      for (let at = 0; at < 30; at++) await image(part, true)
      assert.equal(work(), stood, `${name}, a paused world: captured once`)
      await image(part)
      assert.ok(work() > stood, `${name}: the clock moved, the clouds with it: captured again`)
      assert.equal(capture.owed, sliced, `${name}: sliced, drawn on until its cubes show it`)
    }
    capture.dispose()
  }
})

// A sun slider dragged over a backdrop whose clouds drift: each image owes the cubes, and the drift
// renews the debt at each. A page's read right after the drag stops waits for the cube begun after
// the last position (`awaited`: the cube under way where it was begun at it, else the next), and no more: the drift
// alone raises nothing a barrier draws for. Before, a move made while a debt was paid raised nothing,
// and the drift never let the debt fall to none: the read ended on a cube of an earlier position.
test('over drifting clouds, a page read after a drag waits for the cube that holds its last position, and no more', async () => {
  const { kit, capture, frame, base } = capturing({ realTimeCapture: true })
  const over = cloudsOver(kit.device, base)
  const clouds = cloudsOf({})
  let time = 0
  /** An image of the drifting clouds, the world's clock moved by an image, the sun at `lit`. */
  const image = (lit: number) =>
    frame(undefined, { ...(over(clouds, (time += 1 / 60)) as object), lit })
  for (let tries = 0; tries < 40 && !capture.ready; tries++) await image(1)
  for (let at = 0; at < 120; at++) await image(1)
  assert.equal(capture.owed, true, 'the drift owes the view at rest at each image')
  assert.equal(capture.awaited(new Map()), false, 'the drift alone: no barrier image')
  // The drag: a sun moved at each image.
  for (let at = 0; at < 5; at++) await image(2 + at)
  // Its last position, then the drag stopped, the clouds drifting on.
  await image(7)
  const last = capture.schedule.changes
  const read: CubeBarrier = new Map()
  assert.equal(capture.awaited(read), true, 'the last position awaited by a barrier')
  let images = 0
  for (; capture.awaited(read) && images < 200; images++) await image(7)
  assert.equal(capture.awaited(read), false, `ended as the clouds drift: ${images} images`)
  const { stamps, ready, changes } = capture.schedule
  assert.ok(
    stamps[ready] >= last,
    `the ready cube begun at the last position: ${stamps[ready]} of ${last}`,
  )
  assert.equal(changes, last, 'the drift alone counted nothing since')
  capture.dispose()
})

// A page moving the sun at each image, or a video playing behind the capture (a film's frame, the
// same picture written again): what the faces read moves at every image, and the world's loop draws
// images during a barrier's own waits on the device. A page's read ends on the cube that holds the
// sky as it was when the read began. Before, each move raised the cubes a barrier draws for again,
// and a page's flush never ended.
test('a barrier under a sun moved or a film written at each image ends on the cube of its first answer', async () => {
  for (const moving of ['sun', 'film'] as const) {
    const { capture, shown, frame } = capturing({ realTimeCapture: true })
    for (let tries = 0; tries < 40 && !capture.ready; tries++) await frame()
    for (let at = 0; at < 60; at++) await frame()
    assert.equal(capture.owed, false, `${moving}: its cubes made whole`)
    let at = 1
    const image = () =>
      moving === 'sun' ? frame(undefined, { lit: ++at }) : frame({ ...shown, version: ++at })
    await image()
    const read: CubeBarrier = new Map()
    assert.equal(capture.awaited(read), true, `${moving}: the read begins on a sky that moved`)
    let images = 0
    for (; capture.awaited(read) && images < 200; images++) await image()
    assert.ok(images <= TWO_CUBES, `${moving}: ended within two cubes, ${images} images`)
    assert.equal(capture.owed, true, `${moving}: still moving, the view at rest drawn on`)
    capture.dispose()
  }
})

// A still picture written into the backdrop's texture while the clouds drift — the cubes owed at
// each image —: a page's read after it waits for the cube that holds it. Before, any write of the
// same texture was taken for a film's frame, a debt the images renew, counted only while none was
// owed: under drifting clouds the write raised nothing, and the read ended on a cube lit by the old
// picture.
test('over drifting clouds, a still picture written into the backdrop is awaited by a page read', async () => {
  const { kit, capture, shown, frame, base } = capturing({ realTimeCapture: true })
  const over = cloudsOver(kit.device, base)
  const clouds = cloudsOf({})
  let time = 0
  /** An image of `backdrop` under the drifting clouds, the world's clock moved by an image. */
  const image = (backdrop = shown) =>
    frame(backdrop, { ...(over(clouds, (time += 1 / 60)) as object), lit: 1 })
  for (let tries = 0; tries < 40 && !capture.ready; tries++) await image()
  for (let at = 0; at < 120; at++) await image()
  assert.equal(capture.owed, true, 'the drift owes the view at rest at each image')
  assert.equal(capture.awaited(new Map()), false, 'the drift alone: no barrier image')
  const written = { ...shown, version: 2 }
  await image(written)
  const read: CubeBarrier = new Map()
  assert.equal(capture.awaited(read), true, 'the picture written awaited by the read')
  let images = 0
  for (; capture.awaited(read) && images <= TWO_CUBES; images++) await image(written)
  assert.ok(images <= TWO_CUBES, `ended within two cubes: ${images} images`)
  capture.dispose()
})

// A specified cubemap given no cube, its picture written twice: the second write lands once the
// cube begun after the first is under way. A page's read after it ends on a cube begun after the
// second. Before, a write made while the cubes of another were owed was taken for a film's frame
// and not counted: the read ended on the cube begun after the first write.
test('a picture written again while the cubes of a write are made is awaited whole by a page read', async () => {
  const { capture, shown, frame } = capturing({
    sourceType: 'specifiedCubemap',
    realTimeCapture: false,
    skyDistanceThreshold: 150000,
    sourceCubemapAngle: 0,
  })
  for (let tries = 0; tries < 40 && !capture.read(); tries++) await frame()
  for (let at = 0; at < 3; at++) await frame()
  const first = { ...shown, version: 2 }
  let layer = capture.read()!.layer
  await frame(first)
  // The cube under way at the first write swapped in: the one begun after it is under way.
  for (let at = 0; at < 60 && capture.read()!.layer === layer; at++) await frame(first)
  assert.notEqual(capture.read()!.layer, layer, 'the cube under way at the first write ready')
  assert.equal(capture.owed, true, 'the cube begun after it still owed')
  const second = { ...shown, version: 3 }
  await frame(second)
  layer = capture.read()!.layer
  const read: CubeBarrier = new Map()
  let swaps = 0,
    images = 0
  for (; capture.awaited(read) && images < 200; images++) {
    await frame(second)
    const now = capture.read()!.layer
    if (now !== layer) swaps++
    layer = now
  }
  assert.equal(swaps, 2, `until a cube begun after the second write is ready: ${images} images`)
  capture.dispose()
})
