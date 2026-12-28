// What a capture reads through (#1619, `readAcrossReopens`): a session the world replaces while the
// read draws — a lost device — is read again from the next one, never refused with the "disposed"
// of the session the engine replaced; the read holds a lease on the session while it runs; a read's
// own failure on the session still drawing is said as it is; a world disposed refuses it by name.
// A capture (`capture.buffer`, `diagnostic.presentationColor`) whose session is replaced while it
// draws is taken from the next one; a read that loses its session at every try ends after three.
// On a world its page leads over the mock device (`drawingWorld`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { drawingWorld } from './drawingWorld.fixture.ts'
import { readAcrossReopens, worldPartsOf } from './session.ts'
import type { MeasuredWorld } from '../explorer.ts'
import { capture } from '../../api/capture/index.ts'
import { diagnostic } from '../../diagnostic/world/index.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'

/** A world on a box, drawn. */
async function boxWorld(t: TestContext) {
  const world = drawingWorld(t)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  await world.awaitPages()
  return { world, parts: worldPartsOf(world)! }
}

/** The device lost while `session` draws: the world renews, `session` closed, then drawn on — its
 *  guard throws, the session disposed. */
async function lostWhileDrawing(
  parts: NonNullable<ReturnType<typeof worldPartsOf>>,
  session: MeasuredWorld,
) {
  parts.runtime.renew('device-lost')
  await until(() => parts.runtime.explorer !== session)
  session.render()
}

/** The world's session now, `first`; `lose`, a draw of it that loses the device while it draws
 *  (`lostWhileDrawing`) and gives no bytes; `replaced`, whether a session has followed it. */
function firstSession(parts: NonNullable<ReturnType<typeof worldPartsOf>>) {
  const first = parts.runtime.explorer!
  return {
    first,
    lose: async () => {
      await lostWhileDrawing(parts, first)
      return new Uint8Array()
    },
    replaced: () => assert.ok(parts.runtime.explorer && parts.runtime.explorer !== first),
  }
}

test('a read whose session the world replaces is read again from the next one, under a lease', async (t) => {
  const { world, parts } = await boxWorld(t)
  const read: MeasuredWorld[] = []
  const value = await readAcrossReopens(world, async (session) => {
    read.push(session)
    assert.equal(parts.leases.held, true, 'the read holds a lease')
    if (read.length > 1) return 'drawn'
    return lostWhileDrawing(parts, session)
  })
  assert.equal(value, 'drawn')
  assert.equal(read.length, 2)
  assert.notEqual(read[0], read[1], 'the second read on the next session')
  assert.equal(parts.leases.held, false, 'its lease ended')
})

test('a capture whose session the world replaces while it draws is taken from the next one, never "disposed"', async (t) => {
  const { world, parts } = await boxWorld(t)
  const { first, lose, replaced } = firstSession(parts)
  // The device lost while the first session draws the capture: its guard throws as it goes on.
  first.captureView = lose
  const { data } = await capture.buffer(world, { width: 2, height: 2 })
  assert.equal(data.length, 2 * 2 * 4, 'the image of the next session')
  replaced()
})

test("a read's own failure is said as it is; a world disposed refuses it by name", async (t) => {
  const { world, parts } = await boxWorld(t)
  await assert.rejects(
    readAcrossReopens(world, async () => {
      throw new Error('its own failure')
    }),
    /its own failure/,
  )
  assert.equal(parts.leases.held, false)
  await assert.rejects(
    readAcrossReopens(world, async (session) => {
      world.dispose()
      return void session.render()
    }),
    { name: 'EngineError WORLD_DISPOSED', code: 'WORLD_DISPOSED' },
  )
})

test('a presentation check whose session the world replaces while it draws is taken from the next one', async (t) => {
  const { world, parts } = await boxWorld(t)
  const { first, lose, replaced } = firstSession(parts)
  first.capture = lose
  const checked = await diagnostic.presentationColor(world)
  assert.ok(checked, 'the check of the next session')
  replaced()
})

test('a read that loses its session at every try ends after three, with its last failure', async (t) => {
  const { world, parts } = await boxWorld(t)
  let tries = 0
  await assert.rejects(
    readAcrossReopens(world, async (session) => {
      if (++tries > 5) throw new Error('read without end')
      return lostWhileDrawing(parts, session)
    }),
    /MeasuredWorld disposed/,
  )
  assert.equal(tries, 3)
  assert.equal(parts.leases.held, false, 'its lease ended')
})
