// The translucent light volume is a module, on by default, a switch over its setting
// `translucentLightVolume`: a world that says nothing lights its glass from the volume as it always did,
// and the setting, as every layer resolves it, still turns it off while the module runs. Off, no
// volume is made — the row wants no image, so its code is never asked, and the sampled lighting
// samples nothing for it and gives back, retired, the samples of the volume's own cells —; the stop
// gives back what the session holds of the volume's code, through the retire list, destroyed at
// once outside a frame, and the start makes it again. A turn of the word is told to the world
// (`turned`, which a world binds to its open session's release and image, `slotTurned`), and a
// session opened while the module is off is told so, as a stop is, and makes none. Turned on after
// the session's first image, no frame waits for any compile, the volume built once its programs
// landed, their landing told once, so that a view at rest draws it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { TRANSLUCENT_LIGHT_VOLUME_MODULE } from '../../../../sdk-core/src/modules/translucentLightVolume/descriptor.ts'
import { drawnUntil, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { pipelinesCompiling, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { loadTranslucentLightVolumeCode } from './kit.fixture.ts'
import { volumeSession } from './volumeSession.fixture.ts'
import {
  declared,
  drawnAskingNone,
  openedAfterStop,
  slotWorld,
  turnedOnLater,
  wordTurnsGate,
} from '../../session/world/slotWorld.fixture.ts'

/** The pane scene opened with `settings` under a world's gate on its volume (`slotWorld`), its
 *  compiles landing a task after they are asked where `later`, the family served by the test
 *  behind its gate. */
const volumeWorld = (t: TestContext, settings: Record<string, unknown> = {}, later = false) =>
  slotWorld(
    t,
    'translucentLightVolume',
    servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode),
    (gate) => volumeSession(settings, true, { translucentLightVolumeGate: gate }, later),
  )

type VolumeWorld = ReturnType<typeof volumeWorld>

/** `session` of `world` prepared, its family served, and three images drawn: its family never
 *  asked, no volume built nor held. */
async function drawnBuildingNone(world: VolumeWorld, session: ReturnType<VolumeWorld['open']>) {
  await drawnAskingNone(world, session)
  assert.deepEqual([session.volumeCommands(), session.alive()], [0, 0])
}

test('the translucent light volume module is on by default, with no part', () => {
  assert.deepEqual(declared(TRANSLUCENT_LIGHT_VOLUME_MODULE), [
    'translucentLightVolume',
    true,
    [],
    [],
  ])
})

test("the volume's word turns its world's gate and tells the world; a session opened while off is told too", (t) =>
  wordTurnsGate(t, 'translucentLightVolume'))

test('on: the volume built; off: all it holds given back, none built; on again: built', async (t) => {
  const world = volumeWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await session.draw(3)
  assert.ok(session.volumeCommands() > 0, 'the volume built')
  assert.ok(session.alive() > 0, 'its textures held')
  world.modules.page.set('translucentLightVolume', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(session.alive(), 0, 'all given back')
  const built = session.volumeCommands()
  await session.draw(2)
  assert.equal(session.volumeCommands(), built, 'off: none built')
  assert.deepEqual([session.alive(), session.rt.gpu.translucentLightVolume], [0, undefined])
  world.modules.page.set('translucentLightVolume', true)
  await drawnUntil(session, () => session.volumeCommands() > built)
  assert.ok(session.volumeCommands() > built, 'back on: built again')
})

test('a session opened after the stop, its setting on, is told so, asks no code and makes no volume', async (t) => {
  const world = volumeWorld(t)
  await drawnBuildingNone(world, openedAfterStop(world, 'translucentLightVolume'))
})

test("the module on, the volume's setting off — as a saved scene, the page or the explorer wrote it: no volume asked nor made, as before the module", async (t) => {
  // The session's setting is what the world's registry resolved from every layer.
  const world = volumeWorld(t, { translucentLightVolume: false })
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  await drawnBuildingNone(world, session)
})

test('opened with the module off, turned on after its first image: no frame held, the volume built once its programs landed', async (t) => {
  const world = volumeWorld(t)
  world.modules.page.set('translucentLightVolume', false)
  const session = world.open()
  world.served.open()
  const turn = () => world.modules.page.set('translucentLightVolume', true)
  await turnedOnLater(session, turn, () => session.volumeCommands() > 0)
  assert.ok(session.volumeCommands() > 0, 'built once they landed')
})

/** The sampled lighting on, the sun sampled too (with a sun alone and the directional lights left
 *  out it would light nothing); the scene holds no height fog, so its volume is drawn for the
 *  translucent light volume alone, which shares its samples. */
const SAMPLED = { sampledLights: true, sampledLightsDirectional: true }

/** The sampled volume's passes `session`'s device recorded. */
const sampledVolumes = (session: ReturnType<typeof volumeSession>) =>
  session.gpu.commands.filter((command) => command === 'compute Trillion3D sampled volume').length

test('on, the sampled lighting shares its samples with the volume', async (t) => {
  const world = volumeWorld(t, SAMPLED)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await drawnUntil(session, () => sampledVolumes(session) > 0)
  assert.ok(sampledVolumes(session) > 0, 'its samples drawn for it')
})

test('off, the sampled lighting samples nothing for the volume, as with its setting off', async (t) => {
  const world = volumeWorld(t, SAMPLED)
  world.modules.page.set('translucentLightVolume', false)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await drawnUntil(session, () => sampledVolumes(session) > 0)
  assert.equal(sampledVolumes(session), 0, 'no sample drawn for it')
})

/** The sampled lighting drawing samples of the volume's own cells (`sampledLightsVolumeUnified`
 *  off): the scene holds no height fog, so every sampled grid a session holds is the volume's own. */
const OWN_SAMPLES = { ...SAMPLED, sampledLightsVolumeUnified: false }

/** The sampled volume's grids — samples, rays, trace lists, hashes — `session`'s device made and
 *  has not destroyed, by their labels. */
const liveGrids = ({ gpu }: ReturnType<typeof volumeSession>) =>
  [...gpu.buffers, ...gpu.textures].filter(
    (resource) =>
      /^Trillion3D sampled volume (samples|rays|trace|hash)/.test(resource.label ?? '') &&
      !gpu.destroyed.includes(resource),
  )
const sampledGrids = (session: ReturnType<typeof volumeSession>) => liveGrids(session).length

/** A world of `OWN_SAMPLES` and its session, prepared and drawn until the volume's own cells are
 *  sampled: the world, the session and the grids sampled then. */
async function ownCellsSampled(t: TestContext) {
  const world = volumeWorld(t, OWN_SAMPLES)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await drawnUntil(session, () => sampledGrids(session) > 0)
  const own = liveGrids(session)
  assert.ok(own.length > 0, "the volume's own cells sampled")
  return { world, session, own }
}

test("its setting off, then the module off, the sampled lighting gives back the samples of the volume's own cells, retired", async (t) => {
  const { world, session } = await ownCellsSampled(t)
  session.switchVolume(false)
  await session.draw(3)
  assert.equal(sampledGrids(session), 0, 'its setting off: given back')
  session.switchVolume(true)
  await drawnUntil(session, () => sampledGrids(session) > 0)
  assert.ok(sampledGrids(session) > 0, 'sampled again')
  world.modules.page.set('translucentLightVolume', false)
  await session.draw(3)
  assert.equal(sampledGrids(session), 0, 'the module off: given back')
})

test("the volume sharing the fog's samples again, none drawn, the sampled lighting gives back those of its own cells, retired", async (t) => {
  const { session, own } = await ownCellsSampled(t)
  // The volume's word that it shares the fog's samples, the fog's sampled volume itself off: no
  // fog's samples are drawn for it to read in place of its own, so that word alone gives them back.
  session.writeSampledLights('sampledLightsVolume', false)
  session.writeSampledLights('sampledLightsVolumeUnified', true)
  await session.draw(3)
  assert.equal(sampledVolumes(session), 0, "no fog's sampled volume drawn")
  const { destroyed } = session.gpu
  assert.equal(own.filter((grid) => !destroyed.includes(grid)).length, 0, 'its own given back')
})

test("a fog's sampled volume drawn, which the volume's injection reads in place of its own samples: the sampled lighting gives those back, retired", async (t) => {
  const { session, own } = await ownCellsSampled(t)
  assert.equal(sampledVolumes(session), 0, 'no fog: no sampled volume of its own')
  // A volumetric height fog: its sampled volume drawn from now on, under the same labels.
  session.rt.context.sceneLights!.setEnvironment({
    exposure: 1,
    fog: { baseDensity: 0.01, volumetric: true },
  })
  await drawnUntil(session, () => sampledVolumes(session) > 0)
  assert.ok(sampledVolumes(session) > 0, "the fog's sampled volume drawn")
  await session.draw(3)
  const { destroyed } = session.gpu
  assert.equal(own.filter((grid) => !destroyed.includes(grid)).length, 0, 'its own given back')
})

test("turned on after the first image, its code here: no frame held, its programs' landing told once, the volume drawn by the image it asks", async (t) => {
  // The device's compiles land a task after they are asked, as a browser's do: the image that
  // starts the volume's programs cannot build it, and only their landing draws a view at rest. That
  // image is rendered without a flush: a flush waits for the programs swapped in and draws the view
  // again itself (`flushWebgpuPages`, `barrierAnswer`), as a page's read does.
  const world = volumeWorld(t, {}, true)
  world.served.open()
  // The code here before: its arrival tells nothing, so what draws the view again is the landing.
  await world.served.demand.load()
  world.modules.page.set('translucentLightVolume', false)
  const session = world.open()
  await session.backend.prepare()
  await session.draw(2)
  // The view probes' own ramp, which reads nothing of the volume: the world's probes rigged, their
  // cache made, the view's probes cast, and only then the reflections' probe cache swapped in
  // (`probeCacheStage`), its landing told as a program's. Drawn until it lands and is read, so the
  // session holds nothing of its own pending and the landing counted below is the volume's alone.
  await drawnUntil(session, () => session.dispatched('cacheLimits') > 0)
  assert.ok(session.dispatched('cacheLimits') > 0, "the reflections' probe cache landed before")
  const { rt } = session
  const device = rt.gpu.device!
  const landed = t.mock.method(rt.run.gate, 'resourcesChanged')
  const landings = () =>
    landed.mock.calls.filter(({ arguments: [cause] }) => cause === CAUSE.programLanded).length
  world.modules.page.set('translucentLightVolume', true)
  session.backend.render(camera())
  assert.equal(session.volumeCommands(), 0, 'none built while its programs compile')
  assert.equal(pipelinesCompiling(device), false, 'no frame held on them')
  await swapsSettled(device)
  assert.equal(landings(), 1, 'their landing told once, the view drawn again')
  await session.draw(1)
  assert.ok(session.volumeCommands() > 0, 'the volume built in the image the landing asked')
  assert.equal(landings(), 1, 'nothing more told')
})
