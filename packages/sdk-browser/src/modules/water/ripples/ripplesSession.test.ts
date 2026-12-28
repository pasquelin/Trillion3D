// The fine ripples in a session: where `thinWaterRipples` asks for them, the programs of the water and of the front layer read
// their images, made once, and slide them with the water's time; elsewhere nothing of theirs is made.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WATER_CAUSTICS_PASS,
  WATER_RIPPLES_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import { drawnUntil, servedFamily, servedRun } from '../../../frame/slots/passSlot.fixture.ts'
import { HOLD_IDLE_MS } from '../../../frame/holdIdle.fixture.ts'
import { WaterSurface } from '../../../../../sdk-core/src/fluids/waterSurface.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { blendNodeOf } from '../../../placement/hidden.ts'
import { madeAlive } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { loadWaterCode } from '../kit.fixture.ts'
import { waterSession } from '../waterSession.fixture.ts'
import { WATER_AT } from '../waterLayout.ts'
import { RIPPLE_LAYOUT } from './layout.ts'
import { ripplesMoving, writeImageRipples } from './ripples.ts'

type Session = ReturnType<typeof waterSession>
const MADE = `compute ${WATER_RIPPLES_PASS}`

/** Runs `use` over the grid's water, calm, carried by a surface of no wave at the height it lies at. */
async function overCalmWater(
  settings: Record<string, unknown>,
  use: (session: Session, water: WaterSurface) => Promise<void>,
) {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = waterSession(settings)
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    await session.draw(1)
    const water = new WaterSurface({ level: 2, waves: [] })
    ;(blendNodeOf(session.rt.blendState.waterItems[0]!) as { waves?: unknown }).waves = water
    await use(session, water)
  })
}
const made = (session: Session) => session.gpu.commands.filter((name) => name === MADE).length
const slideOf = ({ rt }: Session) => [
  ...rt.blendState.waterTargets!.paramWords.slice(WATER_AT.rippleSlide, WATER_AT.rippleSlide + 4),
]

test('asked for: the images are made once, and slide with the time of the water alone', async () => {
  await overCalmWater(
    { thinWaterRipples: true, thinWaterCaustics: true },
    async (session, water) => {
      const shown = () =>
        !!session.rt.vis.blendPipelines?.world.ripples &&
        (session.rt.blendState.waterTargets?.paramWords[WATER_AT.rippleReaches] ?? -1) > 0
      await drawnUntil(session, shown, 60)
      assert.ok(shown())
      const still = slideOf(session)
      await session.draw(2)
      assert.deepEqual(slideOf(session), still)
      assert.equal(ripplesMoving(session.rt), false, 'at rest, no view is drawn again')
      water.setTime(3)
      assert.equal(ripplesMoving(session.rt), true)
      const before = session.gpu.commands.length
      await session.draw(1)
      assert.notDeepEqual(slideOf(session), still)
      assert.equal(ripplesMoving(session.rt), false)
      assert.ok(
        session.gpu.commands.slice(before).includes(`render ${WATER_CAUSTICS_PASS}`),
        'the light under a water of no wave follows its ripples',
      )
      assert.equal(made(session), 1)
    },
  )
})

test('by default: no image, no program and no word of them, whatever the water’s time does', async () => {
  await overCalmWater({}, async (session, water) => {
    await session.draw(3)
    water.setTime(3)
    assert.equal(ripplesMoving(session.rt), false)
    await session.draw(1)
    assert.equal(made(session), 0)
    assert.ok(!session.rt.vis.blendPipelines?.world.ripples)
    assert.deepEqual(slideOf(session), [0, 0, 0, 0])
    assert.ok(!session.gpu.textures.some(({ label }) => label === WATER_RIPPLES_PASS))
  })
})

test('turned off: their images and uniform are given back once no program in place reads them, then made again', async () => {
  await overCalmWater({ thinWaterRipples: true }, async (session) => {
    const { gpu, rt, rules } = session,
      rippled = () => !!rt.vis.blendPipelines?.world.ripples
    const held = () => {
      destroyRetired(rt.gpu.device!)
      return madeAlive(gpu, (label) => label === WATER_RIPPLES_PASS).length
    }
    await drawnUntil(session, () => made(session) === 1, 60)
    assert.equal(held(), 2, 'the texture of the images, and the uniform')
    rules.setThinWater('thinWaterRipples', false)
    await drawnUntil(session, () => !rippled(), 60)
    assert.ok(!rippled())
    await session.draw(2)
    assert.equal(held(), 0)
    assert.equal(made(session), 1, 'not made again for the programs that left')
    rules.setThinWater('thinWaterRipples', true)
    await drawnUntil(session, () => made(session) === 2, 60)
    assert.equal(held(), 2)
  })
})

test('no water drawn any more, by the world or by the setting: a quiet view is not drawn again', async () => {
  await overCalmWater({ thinWaterRipples: true }, async (session, water) => {
    await drawnUntil(session, () => made(session) === 1, 60)
    await session.draw(1)
    water.setTime(3)
    assert.equal(ripplesMoving(session.rt), true)
    const { blendState } = session.rt,
      items = blendState.waterItems
    blendState.waterItems = []
    assert.equal(ripplesMoving(session.rt), false, 'the last water gone')
    blendState.waterItems = items
    const node = blendNodeOf(items[0]!) as { waves?: unknown }
    node.waves = undefined
    assert.equal(ripplesMoving(session.rt), false, 'no water left that ripples')
    node.waves = water
    session.switchWater(false)
    assert.equal(ripplesMoving(session.rt), false, 'the water turned off')
  })
})

test('two views of a calm water: each is drawn again for the time it was drawn at, not the other’s', async () => {
  await overCalmWater({ thinWaterRipples: true }, async (session, water) => {
    await drawnUntil(session, () => made(session) === 1, 60)
    const { rt } = session,
      main = rt.gpu,
      beside = { ...main, viewKey: undefined }
    const look = (gpu: typeof main) => {
      rt.gpu = gpu
      rt.run.frame++
      writeImageRipples(rt, gpu.device!, new Float32Array(RIPPLE_LAYOUT.words), RIPPLE_LAYOUT.at)
    }
    const moving = (gpu: typeof main) => {
      rt.gpu = gpu
      return ripplesMoving(rt)
    }
    look(main)
    look(beside)
    assert.deepEqual([moving(main), moving(beside)], [false, false])
    water.setTime(3)
    look(main)
    assert.deepEqual([moving(main), moving(beside)], [false, true])
    look(beside)
    assert.equal(moving(beside), false)
    rt.gpu = main
  })
})

test('the water stopped, the ripples left on: the programs drop them, and their images are given back', async () => {
  await overCalmWater({ thinWaterRipples: true }, async (session) => {
    const { gpu, rt } = session
    await drawnUntil(session, () => made(session) === 1, 60)
    session.switchWater(false)
    await drawnUntil(session, () => !rt.vis.blendPipelines?.world.ripples, 60)
    // Kept a second for a water that is back (`followWater`), its programs gone or not.
    await new Promise((done) => setTimeout(done, HOLD_IDLE_MS + 50))
    await session.draw(1)
    destroyRetired(rt.gpu.device!)
    assert.equal(madeAlive(gpu, (label) => label === WATER_RIPPLES_PASS).length, 0)
  })
})
