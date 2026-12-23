// A world's order to capture its cube captures again (`world.recaptureCubeCaptures`, `recaptureWorldCubes`), on the engine's own session
// over the mock device (#1739): each capture is made again, and the promise is kept only once an image was drawn with the new cubes; with
// nothing to capture it is kept at once; an ask made while a capture is drawn draws it once more; the module stopped, it waits no more.
// Mutants, each red: the promise kept at the ask, or at the first cube made; the ask lost to a drawing begun before it; the stop that tells no one.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { createSceneCubeCaptureStore } from '../../../../sdk-core/src/scene/cubeCapture/store.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import { recaptureWorldCubes } from '../../session/world/session.ts'
import { capturesSession } from './capturesSession.fixture.ts'
import { drawnUntil, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { loadCubeCapturesCode } from './kit.fixture.ts'

/** A world over a floor with `count` cube captures placed as nodes, its frames led by the test till `until`, and the cubes made so far. */
function capturesPlaced(t: TestContext, count: number) {
  const world = engineWorld(t)
  world.scene.add(object.mesh(geometry.box(4, 0.1, 4), material.meshStandard()))
  for (let at = 0; at < count; at++) {
    const placed = object.cubeCapture({ influenceRadius: 5 })
    placed.position.set(at, 1, 0)
    world.scene.add(placed)
  }
  const { commands } = world.gpu
  // A capture made reads back once what its cube saw.
  const cubes = () =>
    commands.filter((one) => one === 'compute Trillion3D cube capture seen').length
  const frames = async (until: () => boolean, most = 400) => {
    for (let frame = 0; frame < most && !until(); frame++)
      if (!(world.runtime.render() as FrameMetrics | null)) await pause(4)
      else await pause(0)
    assert.ok(until(), `within ${most} frames: ${world.said.failed}`)
  }
  const recapture = () =>
    recaptureWorldCubes(
      world.runtime,
      () => world.runtime.explorer,
      () => {},
    )
  return { world, commands, cubes, frames, recapture }
}

test('the order captures each capture again, its promise kept once an image shows the new cubes', async (t) => {
  const { world, commands, cubes, frames, recapture } = capturesPlaced(t, 2)
  let first = false
  void recapture().then(() => (first = true))
  await frames(() => first)
  const before = cubes()
  assert.equal(before, 2, 'the opening makes both')
  let kept: string[] | undefined
  void recapture().then(() => (kept = [...commands]))
  await frames(() => kept !== undefined)
  assert.equal(cubes() - before, 2, 'both made again, once')
  const last = (label: string) => kept!.findLastIndex((one) => one.includes(label))
  assert.ok(last('composition') > last('cube capture seen'), 'an image drawn after the last cube')
  assert.deepEqual(world.said.failed, [])
})

test('with nothing to capture the promise is kept at once', async (t) => {
  const { cubes, frames, recapture } = capturesPlaced(t, 0)
  let kept = false
  void recapture().then(() => (kept = true))
  await frames(() => kept)
  assert.equal(cubes(), 0)
})

test('the module’s code given back, whoever waits is told', async (t) => {
  const served = servedFamily('cubeCaptures', loadCubeCapturesCode)
  t.after(served.restore)
  served.open()
  const session = capturesSession()
  await session.backend.prepare()
  await drawnUntil(session, () => session.made() > 0)
  let kept = false
  void session.captures.recapture().then(() => (kept = true))
  await pause(0)
  assert.equal(kept, false, 'not at the ask')
  session.backend.releasePassSlot('cubeCaptures')
  await pause(0)
  assert.equal(kept, true)
})

test('the store keeps one promise for the asks no image answered yet', async () => {
  const store = createSceneCubeCaptureStore()
  const first = store.recapture()
  assert.equal(store.recapture(), first)
  store.recaptured()
  await first
  assert.notEqual(store.recapture(), first, 'the next ask waits for its own image')
})

/** The clock the page's idleness is read on (`performance.now`), moved by the test alone: a slow machine changes nothing. */
function commandedClock(t: TestContext) {
  const clock = { now: performance.now() }
  t.mock.method(performance, 'now', () => clock.now)
  return clock
}

// The page awaits before its next `world.render()`: nothing but the wait itself draws.
test('a world its page leads keeps the promise with no frame of the page: the wait draws its images', async (t) => {
  const { world, cubes, frames, recapture } = capturesPlaced(t, 2)
  await frames(() => cubes() === 2)
  assert.equal(world.runtime.led, true)
  const clock = commandedClock(t)
  let kept = false
  void recapture().then(() => (kept = true))
  while (!kept) {
    clock.now += 50
    await pause(5)
  }
  assert.equal(cubes(), 4, 'both made again')
  assert.deepEqual(world.said.failed, [])
})

for (const gap of [2, 33, 150])
  test(`a page that draws an image each ${gap} ms while it waits is held by nothing, and the wait draws none in its place`, async (t) => {
    const { world, cubes, frames, recapture } = capturesPlaced(t, 2)
    await frames(() => cubes() === 2)
    const clock = commandedClock(t)
    const session = world.runtime.explorer!
    const { render } = session
    // A device whose work takes time: a wait behind the pages' barrier would keep the page from drawing that long.
    const engine = session.engine as { flush: (wait?: { image?: boolean }) => Promise<void> }
    const flush = engine.flush.bind(engine)
    engine.flush = async (wait) => {
      await pause(30)
      await flush(wait)
    }
    let asked = 0,
      drawn = 0,
      images = 0
    session.render = (...pose) => (images++, render(...pose))
    const image = () => {
      asked++
      if (world.runtime.render()) drawn++
      clock.now += gap
    }
    // The page draws already when it asks: the pace of its images is known.
    image()
    image()
    let kept = false
    void recapture().then(() => (kept = true))
    // Time for a look of the wait between two images.
    for (; !kept; await pause(20)) image()
    assert.equal(cubes(), 4, 'both made again')
    assert.equal(drawn, asked, 'each image the page asked was drawn at once')
    assert.equal(images, drawn, 'none of the wait')
  })

test('a page that draws, awaits, then draws again waits a tenth of a second each time, however long the last wait', async (t) => {
  const { world, cubes, frames, recapture } = capturesPlaced(t, 1)
  await frames(() => cubes() === 1)
  const clock = commandedClock(t)
  const session = world.runtime.explorer!
  const { render } = session
  // A page quick by itself: the opening's own slowness is behind it.
  world.runtime.render()
  for (let turn = 0; turn < 10; turn++) {
    clock.now += 5
    world.runtime.render()
    const asked = clock.now
    let first: number | undefined
    session.render = (...pose) => ((first ??= clock.now), render(...pose))
    let kept = false
    void recapture().then(() => (kept = true))
    while (!kept) {
      clock.now += 20
      await pause(3)
    }
    session.render = render
    // The looks lie some milliseconds apart, the clock's steps with them.
    assert.ok(first! - asked >= 100 && first! - asked < 350, `turn ${turn}: ${first! - asked} ms`)
    // The work the page does with what it awaited.
    clock.now += 5
  }
})

test('two recaptures awaited together draw no more images than one', async (t) => {
  const { world, cubes, frames, recapture } = capturesPlaced(t, 2)
  await frames(() => cubes() === 2)
  const session = world.runtime.explorer!
  const clock = commandedClock(t)
  // The images each look of the clock at most draws, whatever time the captures take.
  let images = 0,
    looks = 0
  const { render } = session
  const at = new Map<number, number>()
  session.render = (...pose) => {
    images++
    at.set(looks, (at.get(looks) ?? 0) + 1)
    return render(...pose)
  }
  const waits = Promise.all([recapture(), recapture()]).then(() => true)
  while (!(await Promise.race([waits, pause(4, false)]))) {
    clock.now += 50
    looks++
  }
  assert.ok(images > 1, `${images} images`)
  // A loop pauses sixteen milliseconds between two images: two in one turn of four are two loops'.
  assert.ok(
    [...at.values()].every((many) => many === 1),
    `the images of a look: ${[...at.values()]}`,
  )
})

test('a page of the geometry the server lacks fails the order no more than it fails the frames', async (t) => {
  const { world, cubes, frames, recapture } = capturesPlaced(t, 2)
  await frames(() => cubes() === 2)
  // What a wait for the view's pages says of a page answered 404.
  world.runtime.explorer!.awaitPages = () => Promise.reject(new Error('PAGE_HTTP_404'))
  await recapture()
  assert.equal(cubes(), 4, 'both made again')
})
