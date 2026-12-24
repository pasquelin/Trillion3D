// The caustics in a session: their map drawn before the sun's pass that reads it, over the image of a water that moves, where
// `thinWaterCaustics` asks for them, and no pass of theirs elsewhere.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { WATER_CAUSTICS_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { flushedImage, camera } from '../../../frame/backend/testScenes.fixture.ts'
import { drawnUntil, servedFamily, servedRun } from '../../../frame/slots/passSlot.fixture.ts'
import { HOLD_IDLE_MS } from '../../../frame/holdIdle.fixture.ts'
import { DEFERRED_BINDINGS } from '../../../lighting/deferred/bindings.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { blendNodeOf } from '../../../placement/hidden.ts'
import { madeAlive } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { waterBytes } from '../waterBytes.ts'
import { loadWaterCode } from '../kit.fixture.ts'
import { waterSession } from '../waterSession.fixture.ts'
import { wavesAt } from './plan.fixture.ts'

/** Whether a group binds the caustics' map for the sun's pass, and not its stand-in. */
const readsCaustics = ({ entries }: GPUBindGroupDescriptor) =>
  [...entries].some(
    ({ binding, resource }) =>
      binding === DEFERRED_BINDINGS.causticMap &&
      (resource as { buffer: GPUBuffer }).buffer.label.startsWith(WATER_CAUSTICS_PASS),
  )

type Session = ReturnType<typeof waterSession>
const DRAWN = `render ${WATER_CAUSTICS_PASS}`

/** The caustics' passes of the images of the grid's water, drawn until their map is or thirty times; it is carried by
 *  waves where `moving`. */
async function passesOf(
  settings: Record<string, unknown>,
  moving = true,
  then: (session: Session) => Promise<void> | void = () => {},
) {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = waterSession(settings)
  const passes = () => session.gpu.commands.filter((name) => name.includes(WATER_CAUSTICS_PASS))
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    await session.draw(1)
    const water = session.rt.blendState.waterItems.map(blendNodeOf)
    assert.equal(water.length, 1)
    if (moving) (water[0] as { waves?: unknown }).waves = wavesAt(2)
    await drawnUntil(session, () => passes().includes(DRAWN), 30)
    await then(session)
  })
  return { passes: passes(), reads: session.gpu.bindGroups.some(readsCaustics) }
}

test('asked for, over water that moves: the map of the pattern is drawn, and the sun’s pass reads it', async () => {
  const { passes, reads } = await passesOf({ thinWaterCaustics: true })
  assert.ok(passes.includes(DRAWN))
  assert.ok(reads)
})

test('by default: not one pass, and a sun’s pass that reads no map', async () => {
  assert.deepEqual(await passesOf({}), { passes: [], reads: false })
})

test('over still water, or at the shadow level that projects no sun: not one pass', async () => {
  assert.deepEqual((await passesOf({ thinWaterCaustics: true }, false)).passes, [])
  assert.deepEqual((await passesOf({ thinWaterCaustics: true, shadowQuality: 0 })).passes, [])
})

/** What the device still holds of the caustics' map: its textures and its buffers. */
function heldOf({ gpu, rt }: Session) {
  destroyRetired(rt.gpu.device!)
  const held = (made: readonly { label?: string }[]) =>
    madeAlive(gpu, (label) => !!label?.startsWith(WATER_CAUSTICS_PASS), made as never).length
  return { textures: held(gpu.textures), buffers: held(gpu.buffers) }
}
/** Draws three images, then lets the idle time a water that left is kept for pass (`followWater`). */
async function drawnIdle(t: TestContext, session: Session) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await session.draw(3)
  t.mock.timers.tick(HOLD_IDLE_MS)
  t.mock.timers.reset()
}
const ALL = { textures: 2, buffers: 4 },
  NONE = { textures: 0, buffers: 0 }

test('turned off as the last water goes, or as no sun is projected: the map is given back', async (t) => {
  for (const besides of [
    ({ rt }: Session) => void (rt.blendState.waterItems = []),
    ({ context }: Session) => void Object.assign(context, { shadowQuality: 0 }),
  ])
    await passesOf({ thinWaterCaustics: true }, true, async (session) => {
      assert.deepEqual(heldOf(session), ALL)
      besides(session)
      session.rules.setThinWater('thinWaterCaustics', false)
      await drawnIdle(t, session)
      assert.deepEqual(heldOf(session), NONE)
    })
})

test('the world holds no water any more: the map is given back, the setting left on', async (t) => {
  await passesOf({ thinWaterCaustics: true }, true, async (session) => {
    session.rt.blendState.waterItems = []
    await drawnIdle(t, session)
    assert.deepEqual(heldOf(session), NONE)
  })
})

test('the water out of the image, or its sun not projected, for a moment: the map is kept', async () => {
  await passesOf({ thinWaterCaustics: true }, true, async (session) => {
    const made = session.gpu.textures.length
    const away = camera()
    away.rotation.y = Math.PI
    away.updateMatrixWorld()
    for (let image = 0; image < 3; image++) await flushedImage(session.backend, away)
    assert.deepEqual(heldOf(session), ALL)
    Object.assign(session.context, { shadowQuality: 0 })
    await session.draw(3)
    assert.deepEqual(heldOf(session), ALL)
    const again = session.gpu.textures
      .slice(made)
      .filter(({ label }) => label?.startsWith(WATER_CAUSTICS_PASS))
    assert.equal(again.length, 0, 'made once')
  })
})

test('the map is counted once, with its view', async () => {
  await passesOf({ thinWaterCaustics: true }, true, ({ rt, rules }) => {
    const counted = waterBytes(rt, 640, 640)
    assert.ok(counted > 0)
    rules.setThinWater('thinWaterCaustics', false)
    assert.equal(waterBytes(rt, 640, 640), counted)
  })
})
