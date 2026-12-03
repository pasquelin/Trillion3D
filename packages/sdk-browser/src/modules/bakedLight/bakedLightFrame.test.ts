// The baked light module's frame: the lightmap resolved once a frame for every pass that reads it,
// kept in the image when the shadows' code arrives late, and the start asking an image only of a
// session that holds a lightmap to draw again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadShadowsCode } from '../shadows/kit.fixture.ts'
import { servedFamily, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { bakedLightVolumeOf } from './frame.ts'
import { bakedWorld } from './bakedLightWorld.fixture.ts'

// Caught: each reader of a frame resolving the lightmap again — the gate, the programs, the cells
// near the eye (`update`), four times an image.
test('the lightmap is resolved once a frame for every pass that reads it, anew after a stop', async (t) => {
  const world = bakedWorld(t)
  const session = await world.open()
  await settleImages(session)
  const { rt } = session
  const device = rt.gpu.device!
  const made = rt.bakedLightVolume!.gpu!
  const update = t.mock.method(made, 'update')
  for (let read = 0; read < 3; read++) assert.equal(bakedLightVolumeOf(rt, device), made)
  assert.equal(update.mock.callCount(), 1, 'its cells followed once')
  world.modules.page.set('bakedLight', false)
  assert.equal(bakedLightVolumeOf(rt, device), undefined, 'none read once stopped, same frame')
})

test("the lightmap never leaves the image when the shadows' code arrives after the first image", async (t) => {
  const served = servedFamily('shadows', loadShadowsCode)
  t.after(served.restore)
  const world = bakedWorld(t, { shadowQuality: 0 })
  const session = await world.open()
  await settleImages(session)
  const { rt } = session
  const device = rt.gpu.device!
  assert.ok(rt.bakedLightVolume?.gpu, 'its textures made')
  assert.equal(bakedLightVolumeOf(rt, device), rt.bakedLightVolume.gpu, 'read by the image')
  served.open()
  await served.demand.load()
  for (let image = 0; image < 3; image++) {
    session.backend.render(cameraAt(image * 0.02, 5))
    assert.equal(bakedLightVolumeOf(rt, device), rt.bakedLightVolume?.gpu, 'still read')
  }
})

// Caught: the predicate read through the last image's reading of the settings (`settingsOf`),
// which still says off: the start asked no image.
test('the setting turned on after the last image, then the module started: an image asked', async (t) => {
  const world = bakedWorld(t, { bakedLightVolume: false })
  const session = await world.open()
  await settleImages(session)
  world.modules.page.set('bakedLight', false)
  Object.assign(session.rt.context, { bakedLightVolume: true })
  settingsWritten(session.rt.context)
  world.modules.page.set('bakedLight', true)
  assert.deepEqual(world.followed, [false, true], 'the start reads the setting as written now')
})

test('the start asks no image of a session whose scene baked no lightmap', async (t) => {
  const world = bakedWorld(t, {
    bakedLightVolumeFile: undefined,
    bakedLightVolumeData: undefined,
  })
  const session = await world.open()
  await settleImages(session)
  world.modules.page.set('bakedLight', false)
  world.modules.page.set('bakedLight', true)
  assert.deepEqual(world.followed, [false, false], 'nothing held, nothing to draw again')
})
