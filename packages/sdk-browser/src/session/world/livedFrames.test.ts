// A session that does not draw (`MeasuredWorldOptions.drawing`) lives the frames its page asks
// (`MeasuredWorld.live`): each steps, asks the pages its engine lacks and the programs its next
// image binds, a mesh added meanwhile is seated, and no image is cut nor any pass of one encoded —
// once its pages are in, nothing is submitted at all —; the frame after it draws again draws. The
// record of why each image was drawn (`world.diagnostic.why`) holds none of the frames lived, and
// reaches the settled image once the session draws again. On the engine's own session over the
// mock device (`engineWorld`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createWhyRecord } from '../../diagnostic/why/record.ts'
import { openWhy } from '../../diagnostic/why/window.ts'
import { engineWorld } from './engineWorld.fixture.ts'

type World = ReturnType<typeof engineWorld>

/** A display frame's span. */
const FRAME_MS = 16
/** The frames lived before the box's pages are in. */
const SETTLE_LIVED = 8
/** The frames a world drawn again is given to reach its settled image. */
const SETTLE_DRAWN = 240

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))
const box = (color: string) => object.mesh(geometry.box(1, 1, 1), material.meshStandard({ color }))

/** A world its page leads, on a box, its session open and not drawing. */
async function livingWorld(t: TestContext, given: Partial<MeasuredWorldOptions> = {}) {
  const world = engineWorld(t, undefined, BACKEND, { given: { drawing: false, ...given } })
  world.scene.add(box('#3c8ce0'))
  assert.ok(await world.runtime.drawable(), `a session opens: ${world.said.failed}`)
  return world
}

/** One frame `world`'s page asks, `ahead` stepping first, then the work it asked settled. */
async function frame(world: World, ahead?: () => void) {
  world.runtime.render(ahead)
  await Promise.all([pause(FRAME_MS), world.runtime.settled()])
}

test('a session that does not draw lives the frames its page asks: each stepped, a mesh added seated, no image cut nor any pass of one encoded; the frame after it draws again draws', async (t) => {
  const world = await livingWorld(t)
  const { gpu, runtime } = world
  const session = runtime.explorer!
  assert.equal(session.drawing, false, 'it opened not drawing')
  const pages = t.mock.method(session.engine, 'pendingUrls'),
    programs = t.mock.method(session.engine, 'foreseeImage')
  const images = gpu.images.length,
    commands = gpu.commands.length
  let asked = 0,
    stepped = 0
  const lived = () => {
    asked++
    return frame(world, () => void stepped++)
  }
  for (let at = 0; at < SETTLE_LIVED; at++) await lived()
  const submits = gpu.submits.length
  for (let at = 0; at < 4; at++) await lived()
  assert.equal(gpu.submits.length, submits, 'its pages in, nothing submitted')
  const added = box('#808080')
  added.position.set(3, 0, 0)
  world.scene.add(added)
  for (let at = 0; at < 30 && !world.seatOf(added); at++) await lived()
  assert.ok(world.seatOf(added), 'a mesh added meanwhile is seated in the session')
  assert.equal(stepped, asked, 'every frame stepped')
  assert.equal(pages.mock.callCount(), asked, 'the pages its engine lacks asked at every frame')
  assert.equal(
    programs.mock.callCount(),
    asked,
    'the programs of its next image asked at every frame',
  )
  assert.equal(gpu.images.length, images, 'no image cut')
  const passes = gpu.commands.slice(commands).filter((command) => command.startsWith('render'))
  assert.deepEqual(passes, [], 'no pass of an image encoded')
  assert.equal(runtime.explorer, session, 'its session kept')
  session.setDrawing(true)
  const metrics = runtime.render() as FrameMetrics | null
  assert.ok(metrics?.frameVerdict, 'the next frame is drawn, its image the engine’s')
  for (let at = 0; at < 10 && gpu.images.length === images; at++) await frame(world)
  assert.ok(gpu.images.length > images, 'an image cut')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})

test('the record of why each image was drawn holds none of the frames lived, and reaches the settled image once the session draws again', async (t) => {
  const why = createWhyRecord()
  const world = await livingWorld(t, { why })
  const reader = openWhy(why)
  t.after(() => reader.close())
  for (let at = 0; at < SETTLE_LIVED; at++) await frame(world)
  // A reader reads a window at every read, `null` only once closed: none of its images, no span.
  const lived = reader.read()
  assert.deepEqual([lived?.frames, lived?.images], [null, []], 'no image recorded while it lives')
  world.runtime.explorer!.setDrawing(true)
  const verdicts: string[] = []
  for (let at = 0; at < SETTLE_DRAWN && !verdicts.includes('still'); at++) {
    await frame(world)
    for (const image of reader.read()?.images ?? [])
      if (image.role === 'main') verdicts.push(image.verdict)
  }
  assert.ok(verdicts.includes('still'), `the settled image recorded: ${verdicts.join(', ')}`)
  assert.notEqual(verdicts[0], 'still', 'an image drawn before the view holds')
})
