// `world.drawing`: a world that does not draw lives its frames — its clock and its `beforeFrame`
// hooks step, no `onFrame` hook runs, its session opens on the switch held, takes one written while
// it opens and stays open, nobody waits on its image —, and is drawn again from the next frame once
// it draws, its image awaited again; it says nothing of the frames it does not draw
// (`watchFirstFrame`); a page left hidden while it does not draw gives its session back after its
// delay as ever, and the one opened once it is shown does not draw either. On a world its page
// leads over the mock device (`drawingWorld`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { drawingWorld, framed } from './drawingWorld.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { fakePage } from './fakePage.fixture.ts'
import { HIDDEN_RELEASE_MS } from './pageLeave.ts'
import { sessionOf, worldPartsOf } from './session.ts'

/** A millisecond of the test's wait: what an opening runs meanwhile. */
const pause = () => new Promise((next) => setTimeout(next, 1))

/** A world on a box, its frames heard: `lived` the times its `beforeFrame` hooks are handed,
 *  `drawn` its `onFrame` hooks'. */
function heardWorld(t: TestContext) {
  const world = drawingWorld(t)
  const lived: number[] = [],
    drawn: number[] = []
  world.beforeFrame(({ time }) => void lived.push(time))
  world.onFrame(({ time }) => void drawn.push(time))
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  return { world, lived, drawn, runtime: worldPartsOf(world)!.runtime }
}

test('a world that does not draw lives its frames: its clock and beforeFrame hooks step, no onFrame hook runs, its session stays open; drawn again from the next frame', async (t) => {
  const { world, lived, drawn } = heardWorld(t)
  assert.equal(world.drawing, true, 'it draws by default')
  world.drawing = false
  await world.awaitPages()
  const session = sessionOf(world)
  assert.equal(session.drawing, false, 'its session opened on the switch held')
  for (let frame = 0; frame < 4; frame++) await framed(world, lived)
  assert.deepEqual(drawn, [], 'no frame drawn, no onFrame hook run')
  assert.ok(lived.at(-1)! > lived[0], `its clock ran: ${lived.join(', ')}`)
  assert.equal(sessionOf(world), session, 'its session kept open')
  assert.equal(world.loading.waiting, false, 'nobody waits on an image it does not draw')
  world.drawing = true
  assert.equal(session.drawing, true, 'written into the open session')
  assert.equal(world.loading.step, 'image', 'its image awaited again')
  await framed(world, drawn)
  assert.equal(drawn.length, 1, 'drawn from the next frame')
})

test('a world told not to draw while its session opens, past its read of the options, has it written into the session once open', async (t) => {
  const { world, runtime } = heardWorld(t)
  world.render() // asks its first opening
  for (let at = 0; !runtime.settingsRead && at < 5000; at++) await pause()
  assert.ok(runtime.settingsRead && !runtime.explorer, 'the opening read the options, not open yet')
  world.drawing = false
  await world.awaitPages()
  assert.equal(sessionOf(world).drawing, false, 'written into the session once open')
})

test('a world told not to draw says nothing of the frames it does not draw; one that draws and drew none says what it waits for, then that it stands still', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const told = heardWorld(t).world
  heardWorld(t)
  told.drawing = false
  /** The lines of the console's `method` about the first frame. */
  const linesOf = (method: 'warn' | 'info') => {
    const { mock } = t.mock.method(console, method, () => {})
    const lines = () => mock.calls.map((call) => String(call.arguments[0]))
    return () => lines().filter((line) => line.includes('no frame drawn'))
  }
  const warned = linesOf('warn'),
    informed = linesOf('info')
  /** `count` looks of the watch, ten seconds each: a mocked timer set within a tick waits for the next. */
  const looks = (count: number) => {
    for (let look = 0; look < count; look++) t.mock.timers.tick(10_000)
  }
  // Past the first frame's watch, both scenes holding a box: no turn of the event loop runs, so the
  // reading of each scene, begun as its box was added, is on its way and goes no further.
  looks(6)
  const waits = informed()
  assert.equal(waits.length, 1, `the world that draws alone says it: ${waits.join(' | ')}`)
  assert.match(waits[0], /it waits for: \S/)
  assert.deepEqual(warned(), [], 'its scene is being read: no fault yet')
  looks(6)
  assert.equal(informed().length, 1)
  assert.equal(warned().length, 1, `it alone, standing still: ${warned().join(' | ')}`)
  assert.match(warned()[0], /still waits, unchanged for 60 s/)
})

test('a page left hidden while its world does not draw gives the session back after its delay, as ever; shown, the one opened again does not draw either', async (t) => {
  const page = fakePage(t)
  const { world, runtime } = heardWorld(t)
  world.drawing = false
  await world.awaitPages()
  const session = runtime.explorer
  assert.ok(session, 'a session opened on the page')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_RELEASE_MS - 1)
  assert.equal(runtime.explorer, session, 'kept until its delay')
  t.mock.timers.tick(1)
  t.mock.timers.reset()
  assert.equal(runtime.explorer, null, 'given back after its delay')
  page.show('visible')
  await world.awaitPages()
  // Read anew: the asserts above narrowed what the runtime holds, which the opening changed since.
  const reopened = (runtime as { explorer: typeof session }).explorer
  assert.ok(reopened && reopened !== session, 'a session opened again')
  assert.equal(reopened.drawing, false, 'that one does not draw either')
  world.dispose() // while the page it watches is the test's
})

test('a frame asked while the session opens is waited for however long its threads take', async (t) => {
  const { world, drawn } = heardWorld(t)
  const { subtle } = globalThis.crypto
  const digest = subtle.digest.bind(subtle)
  // A cut's digest runs on another thread: on a busy machine, the event loop turns a lot meanwhile.
  const late = t.mock.method(
    subtle,
    'digest',
    async (...args: Parameters<SubtleCrypto['digest']>) => {
      await turns(1000)
      return digest(...args)
    },
  )
  await framed(world, drawn)
  assert.ok(late.mock.callCount() > 0, 'its opening waited on a digest')
  assert.equal(drawn.length, 1, 'drawn once')
})
