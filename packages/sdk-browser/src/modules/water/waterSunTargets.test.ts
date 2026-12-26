// The separated sun's target and the refraction mask are made with the setting whose pass reads them, and given back with it: neither
// under the default settings, whose shading writes the image, the request and the surface alone. A setting turned while the session
// runs brings its target and takes it away. The shading writes the separated sun only in an image a filter shadows it in.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { WATER_PASS, WATER_SUN_SHADOW_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { drawnUntil, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { watchPasses } from './waterPasses.fixture.ts'
import { waterSession } from './waterSession.fixture.ts'
import { waterTargetsOf } from './waterTargets.ts'

const SUN = 'Trillion3D water sun'
const MASK = 'Trillion3D water refraction mask'
const FILTERS = { thinWaterShadersSupportPagedShadowFiltering: true }

/** The grid's water opened with `settings` and drawn, with which of the two targets its device holds and the colour targets
 *  of the last shading. */
async function drawn(t: TestContext, settings: Record<string, unknown> = {}) {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  t.after(() => served.restore())
  const session = waterSession(settings),
    { rt, gpu, rules } = session
  t.after(() => session.backend.dispose())
  const { passes } = watchPasses(rt.gpu.device ?? (gpu.device as unknown as GPUDevice))
  await session.backend.prepare()
  await drawnUntil(session, () => session.waterCommands() > 0)
  const draw = async (images = 6) => {
    passes.length = 0
    await session.draw(images)
    destroyRetired(rt.gpu.device!)
  }
  await draw()
  return {
    rt,
    draw,
    passes,
    held: () => [SUN, MASK].filter((label) => madeAlive(gpu, label, gpu.textures).length > 0),
    /** The attachments of the last shading, its depth among them. */
    shaded: () => passes.findLast(({ label }) => label === WATER_PASS)?.sizes.length,
    turn: async (values: Record<string, unknown>) => {
      for (const [name, value] of Object.entries(values))
        rules.setThinWater(name as never, value as never)
      await draw()
    },
  }
}

test('the default settings make neither the separated sun nor the refraction mask', async (t) => {
  const water = await drawn(t)
  assert.deepEqual(water.held(), [])
  const plain = water.shaded()
  assert.ok(plain, 'the water is shaded')
  assert.ok(!water.passes.some(({ label }) => label === WATER_SUN_SHADOW_PASS))
})

test('the mask comes with a culling and goes with it, whichever way the setting is turned', async (t) => {
  const water = await drawn(t)
  for (let round = 0; round < 2; round++) {
    // The switch alone culls nothing: each culling's range is what a pass reads the mask for.
    await water.turn({ thinWaterRefractionCulling: true, thinWaterRefractionDepthCulling: 0 })
    assert.deepEqual(water.held(), [], 'no culling holds a range')
    await water.turn({ thinWaterRefractionDepthCulling: 3 })
    assert.deepEqual(water.held(), [MASK], 'a culling reads it')
    await water.turn({ thinWaterDepthPrepass: false })
    assert.deepEqual(water.held(), [], 'no water depth to draw it from')
    await water.turn({ thinWaterDepthPrepass: true })
    assert.deepEqual(water.held(), [MASK])
    await water.turn({ thinWaterRefractionCulling: false })
    assert.deepEqual(water.held(), [], 'given back')
  }
})

test('the separated sun comes with the filter of the shadow maps and goes with it', async (t) => {
  const water = await drawn(t, FILTERS)
  assert.deepEqual(water.held(), [], 'the programs that may filter make none')
  const plain = water.shaded()!
  for (let round = 0; round < 2; round++) {
    await water.turn({ thinWaterPagedShadowFiltering: true })
    assert.deepEqual(water.held(), [SUN])
    assert.equal(water.shaded(), plain + 1, 'written by the shading')
    assert.ok(water.passes.some(({ label }) => label === WATER_SUN_SHADOW_PASS))
    await water.turn({ thinWaterPagedShadowFiltering: false })
    assert.deepEqual(water.held(), [], 'given back')
    assert.equal(water.shaded(), plain)
  }
})

test("the distance fields' cascade reads the separated sun with the classic shadows alone", async (t) => {
  for (const shadowVirtualEnable of [true, false]) {
    const { rt, turn } = await drawn(t, { shadowVirtualEnable })
    const sun = () => !!waterTargetsOf(rt, rt.gpu.device!).sun
    assert.equal(sun(), false, 'no field')
    // The scene's fields arrived: said to the choice alone, no image drawn of what the stand-in does not hold.
    rt.distanceFields = {} as never
    assert.equal(sun(), !shadowVirtualEnable, `virtual ${shadowVirtualEnable}`)
    rt.distanceFields = undefined
    await turn({ thinWaterFieldShadow: false })
    rt.distanceFields = {} as never
    assert.equal(sun(), false, 'the switch off')
    rt.distanceFields = undefined
  }
})
