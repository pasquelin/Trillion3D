// The caustics in a session: their map drawn before the sun's pass that reads it, over the image of a water that moves, where
// `thinWaterCaustics` asks for them, and no pass of theirs elsewhere.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WATER_CAUSTICS_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { drawnUntil, servedFamily, servedRun } from '../../../frame/slots/passSlot.fixture.ts'
import { DEFERRED_BINDINGS } from '../../../lighting/deferred/bindings.ts'
import { blendNodeOf } from '../../../placement/hidden.ts'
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

const DRAWN = `render ${WATER_CAUSTICS_PASS}`

/** The caustics' passes of the images of the grid's water, drawn until their map is or thirty times; it is carried by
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
    await drawnUntil(session, () => passes().includes(DRAWN), 30)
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
