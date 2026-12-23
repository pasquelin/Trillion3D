// The caustics in a session: laid by the shadow maps' projection into the sun's mask over the image of a water that moves,
// where `thinWaterCaustics` asks for them, and no pass of theirs elsewhere.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WATER_CAUSTICS_LAY_PASS,
  WATER_CAUSTICS_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import { drawnUntil, servedFamily, servedRun } from '../../../frame/slots/passSlot.fixture.ts'
import { blendNodeOf } from '../../../placement/hidden.ts'
import { loadWaterCode } from '../kit.fixture.ts'
import { waterSession } from '../waterSession.fixture.ts'
import { wavesAt } from './plan.fixture.ts'

const LAID = `compute ${WATER_CAUSTICS_LAY_PASS}`

/** The caustics' passes of the images of the grid's water, drawn until they are laid or thirty times; it is carried by
 *  waves where `moving`. */
async function passesOf(settings: Record<string, unknown>, moving = true) {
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
    await drawnUntil(session, () => passes().includes(LAID), 30)
  })
  return passes()
}

test('asked for, over water that moves: the pattern is laid into the mask of the sun', async () => {
  assert.ok((await passesOf({ thinWaterCaustics: true })).includes(LAID))
})

test('by default, or over still water: not one pass', async () => {
  assert.deepEqual(await passesOf({}), [])
  assert.deepEqual(await passesOf({ thinWaterCaustics: true }, false), [])
})

test('at the shadow level that draws none, no pass: there is no mask to lay the pattern in', async () => {
  assert.deepEqual(await passesOf({ thinWaterCaustics: true, shadowQuality: 0 }), [])
})
