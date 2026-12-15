// The blades of an image on the tests' device (`bladesFrame.ts`): the push field, the seeding,
// one render pass of every variety's three ranges nearest first into the surfaces, the depth
// pyramid and the depth, then the pyramid built again over them; a second image makes no bind
// group and no buffer; nothing drawn while a program compiles; a grass that ends gives its
// clipmap back, a view released everything; the wind advances by the world's clock alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import {
  settingsWritten,
  settingWriter,
  trackSettings,
} from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { Group, Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { groundClipmapBytes } from './groundClipmap.ts'
import { bladeListsBytes } from './bladeLists.ts'
import { GRASS_BLADES_DRAW_PASS, GRASS_BLADES_SEAL_PASS } from './bladePass.ts'
import {
  bladesMoveBySelf,
  bladesMoving,
  bladesViewWindOf,
  encodeBlades,
  groundHeightAt,
  groundRange,
  releaseBladesOfView,
} from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { passSlot } from './bladesCode.ts'
import { ensurePushField } from './pushers.ts'
import { PUSH_UPDATE } from './pushWgsl.ts'
import { createPresentClasses } from '../../../../gpu/core/presentClasses.ts'
import { servedFamily } from '../../../../frame/slots/passSlot.fixture.ts'
import { imageMovers } from '../../../../post/taa/velocityFrame.ts'
import { destroyAllRetired, destroyRetired } from '../../../../gpu/core/frameRetire.ts'
import { installGpuDeviceLedger } from '../../../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../../../gpu/core/deviceTenure.ts'
import { WIND_RULES } from '../../../../../../sdk-core/src/contracts/windOptions.ts'
import { createFrameGateCore } from '../../../../frame/gate/gateCore.ts'
import { creeRig } from '../../../../../../../tests/kit/device/cameraRig.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { beginCamera, NEVER_SEEN } from '../../../../frame/backend/state/previousCamera.ts'
import { WIND, WIND_STATE } from '../../../../scene/wind/windWgsl.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { bladeSeedValuesOf } from './bladeLists.ts'
import { ensureUndersideMap, undersideBytes } from './underside.ts'
import { BLADE_UNDERSIDE } from './seedWgsl.ts'

/** The session's wind speed written, as its writers write a setting (`settingsWritten`). */
function windSpeed(rt: WebgpuPagesRuntime, speed: number) {
  ;(rt.context as { windSpeed: number }).windSpeed = speed
  settingsWritten(rt.context)
}

test('an image sows, draws the three ranges nearest first into the surfaces, then seals the pyramid', async () => {
  const { store } = grassOn()
  const { fake, device, rt, builds } = session(store)
  await ready(device)
  const encoder = device.createCommandEncoder()
  assert.equal(encodeBlades(rt, device, encoder, camera()), 3)
  const draw = fake.passes.find(({ label }) => label === GRASS_BLADES_DRAW_PASS)!
  assert.ok(draw, 'one render pass')
  assert.deepEqual(draw.formats, [
    'rgba16float',
    'rgba16float',
    'r32uint',
    'rgba16float',
    'r32uint',
  ])
  assert.deepEqual(
    draw.colors.map((c) => c?.loadOp),
    ['load', 'load', 'load', 'load', 'clear'],
    'over the surfaces the resolve wrote, their own vectors cleared to none',
  )
  assert.equal(draw.depth?.depthLoadOp, 'load')
  const offsets = commandArgs(draw.commands, 'drawIndirect').map(([, offset]) => offset)
  assert.deepEqual(offsets, [12, 28, 44], 'the nearest range first')
  const entries = commandArgs(draw.commands, 'setPipeline').map(
    ([p]) => (p as { label?: string }).label,
  )
  assert.deepEqual(entries.length, 3)
  assert.ok(fake.computePasses.some(({ label }) => label === GRASS_BLADES_SEAL_PASS))
  assert.deepEqual(builds, ['pyramid over depth'], 'the culling pyramid built again over the depth')
})

test('a second image makes no bind group, no buffer and no texture', async () => {
  const { store } = grassOn()
  const { fake, device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const groups = fake.bindGroups.length,
    buffers = fake.buffers.length
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(fake.bindGroups.length, groups, 'no bind group')
  assert.equal(fake.buffers.length, buffers, 'no buffer')
})

test('nothing is drawn while a program compiles, nor with no thin layer to write', async () => {
  const { store } = grassOn()
  const { fake, device, rt } = session(store)
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 0)
  assert.ok(!fake.passes.some(({ label }) => label === GRASS_BLADES_DRAW_PASS))
  await ready(device)
  ;(rt.gpu.surfaces as { hasSubsurface: boolean }).hasSubsurface = false
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 0)
})

test("a grass that ends gives its terrain's clipmap back; a view released, every byte of the blades'", async () => {
  const { store } = grassOn()
  const other = grassOn(hillsTerrain(1.5, 2)).entry
  store.entries.push(other)
  store.revision++
  const { device, rt } = session(store)
  await ready(device)
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  const two = groundClipmapBytes(rt.gpu)
  assert.ok(two > 0 && bladeListsBytes(rt.gpu) > 0)
  // The second grass ends: its terrain's clipmap goes at the next image, the first's stays.
  store.entries.pop()
  store.revision++
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  assert.equal(groundClipmapBytes(rt.gpu), two / 2)
  passSlot.releaseView!(rt.gpu)
  assert.equal(groundClipmapBytes(rt.gpu), 0)
  assert.equal(bladeListsBytes(rt.gpu), 0)
  assert.equal(releaseBladesOfView(rt.gpu), false, 'nothing left')
})

test("a variety let go gives its lists back at the next image, not at the view's end", async () => {
  const { store } = grassOn()
  const other = grassOn(hillsTerrain(1.5, 2)).entry
  store.entries.push(other)
  store.revision++
  const { device, rt } = session(store)
  await ready(device)
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  const both = bladeListsBytes(rt.gpu)
  store.entries.pop()
  store.revision++
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  const one = bladeListsBytes(rt.gpu)
  assert.ok(one > 0 && one < both, `${one} bytes held of ${both}`)
  releaseBladesOfView(rt.gpu)
})

test('a world that grows no blade any more gives back at its next image all its view held', async () => {
  const { store } = grassOn()
  const { device, rt } = session(store)
  await ready(device)
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  assert.ok(bladeListsBytes(rt.gpu) > 0 && groundClipmapBytes(rt.gpu) > 0)
  // Its last grass ends, the module still on: the frames go on calling the row.
  store.entries.length = 0
  store.revision++
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 0)
  assert.equal(bladeListsBytes(rt.gpu), 0, 'its lists')
  assert.equal(groundClipmapBytes(rt.gpu), 0, 'its clipmaps')
  assert.equal(releaseBladesOfView(rt.gpu), false, 'nothing left')
})

test('the wind moves the blades only while the world’s clock runs and the air moves', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), true, 'the clock ran, the wind blows')
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), false, 'paused: the image before stands as this one')
  // The wind falls to nothing: the image it falls at carries the blades back up, the next stands.
  windSpeed(rt, 0)
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), true, 'the wind fell: the blades stand back up')
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), false, 'still air moves nothing')
})

test('an image redone at its number keeps the wind of the image last shown: its blades still move by themselves', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoveBySelf(rt), true)
  // Judged not drawn and done again: a frame more, no image counted, the world's wind unmoved.
  ;(rt.run as { frame: number }).frame++
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoveBySelf(rt), true, 'redone: its wind still moves it')
  assert.equal(bladesMoving(rt), true, 'a quiet view drawn again')
  releaseBladesOfView(rt.gpu)
})

test("a terrain's height range follows its writes, its height read between its samples", () => {
  const data = hillsTerrain(1.5, 2)
  const [low, high] = groundRange(data)
  assert.equal(low, minOf(data.heights))
  assert.equal(high, maxOf(data.heights))
  data.heights[0] = 500
  data.revisions[0]!++
  data.revision++
  assert.equal(groundRange(data)[1], 500)
  const q = data.grid.quad
  assert.equal(groundHeightAt(data, 0, 0), 500)
  const mid = groundHeightAt(data, q / 2, 0)
  assert.ok(Math.abs(mid - (500 + data.heights[1]!) / 2) < 1e-4)
})

test('two views of one image read a pusher at one speed: the image of the world, never the view', async () => {
  const { store, entry } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const node = new Group()
  node.position.set(24, groundHeightAt(entry.samples, 24, 26) + 0.2, 26)
  node.updateWorldMatrix(true, false)
  entry.pushers.add(node, { radius: 0.5 })
  const cam = camera()
  const aside = { ...rt.gpu, viewKey: {} }
  const besides = { ...rt, gpu: aside } as unknown as WebgpuPagesRuntime
  const speed = (gpu: object) => {
    const f = ensurePushField(device, gpu).update.words.f
    return f[PUSH_UPDATE.at.pushers + 4]!
  }
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  encodeBlades(besides, device, device.createCommandEncoder(), cam)
  // A tenth of a second of the world's clock, the node half a metre on along x.
  clock[0] += 0.1
  node.position.x += 0.5
  node.updateWorldMatrix(true, false)
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  // Each view drawn moves the session's image number on (`advanceImageNumber`), not the world's.
  ;(rt.run as { frame: number }).frame++
  encodeBlades(besides, device, device.createCommandEncoder(), cam)
  assert.ok(Math.abs(speed(rt.gpu) - 5) < 1e-3, `the main view: ${speed(rt.gpu)} m/s`)
  assert.ok(Math.abs(speed(aside) - 5) < 1e-3, `the view beside: ${speed(aside)} m/s`)
})

// An image whose world grows blades is still where they are: the wind standing and no push
// relaxing, the velocity stage judges it moving by the camera alone (`imageMovers`, by the row's
// `movesBySelf`); the wind blowing on the world's clock, it moves by itself.
test('grass with no wind nor pusher leaves the image still; the wind blowing, it moves by itself', async (t) => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  ;(rt as { vis: { drawnClasses: unknown } }).vis.drawnClasses = createPresentClasses()
  const served = servedFamily('grassBlades', async () => ({ passSlot }))
  served.open()
  t.after(served.restore)
  await served.demand.load()
  await ready(device)
  const cam = camera()
  windSpeed(rt, 0)
  for (let image = 0; image < 3; image++) {
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
    assert.equal(imageMovers(rt, false), false, `still air, image ${image}: the camera alone`)
  }
  windSpeed(rt, 3)
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(imageMovers(rt, false), true, 'the wind blows: the blades move by themselves')
})

/** The next image of the view `rt` draws, its camera `cam` begun as the image's lighting begins it
 *  (`beginCamera`), the world's image moved on `seconds` of its clock. */
function cameraImage(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  clock: Float64Array,
  seconds = 1 / 60,
) {
  ;(rt.run as { frame: number }).frame++
  clock[0] += seconds
  nextImage(rt)
  beginCamera(rt, cam)
}

/** A velocity stage that records the vectors the blades hand it, its history's last image `seen`. */
function velocityStage(rt: WebgpuPagesRuntime) {
  const handed: (GPUTextureView | undefined)[] = []
  const velocity = {
    active: true,
    frame: { seen: NEVER_SEEN },
    drawGrass: (view: GPUTextureView) => void handed.push(view),
    /** The history keeps the image just drawn, as the stage's measure keeps it (`keepImage`). */
    keep() {
      velocity.frame.seen = (rt.run as { images: number }).images
    },
  }
  ;(rt.gpu as { velocity?: object }).velocity = velocity
  return { velocity, handed }
}

// The blades' own vectors: one texture a view, the surfaces' size, made by its first image and
// drawn into by every image after, handed to the velocity stage where a pass reads the vectors
// (`Velocity.drawGrass`) and its history holds the camera of the image before — the very camera the
// stage measures by —; none where no pass reads them, none with no camera seen; given back with the view.
test("the blades' vectors are one texture a view, handed to the velocity stage, given back with the view", async () => {
  const { store } = grassOn()
  const { fake, device, rt, clock } = session(store)
  await ready(device)
  const { velocity, handed } = velocityStage(rt)
  const vectors = () =>
    fake.textures.filter(({ label }) => label === 'Trillion3D grass blades vectors')
  const cam = camera()
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  velocity.keep()
  assert.equal(vectors().length, 1)
  assert.deepEqual(
    [vectors()[0]!.width, vectors()[0]!.height, vectors()[0]!.format],
    [64, 48, 'r32uint'],
  )
  assert.equal(handed.length, 0, 'the first image: no camera before it, no vector')
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  velocity.keep()
  const draw = fake.passes.findLast(({ label }) => label === GRASS_BLADES_DRAW_PASS)!
  assert.equal(handed.length, 1)
  assert.equal(draw.colors[4]?.view, handed[0], 'the stage reads what the raster drew')
  assert.equal(vectors().length, 1, 'made once')
  // A history that skipped an image holds a camera no one kept: no vector.
  velocity.frame.seen -= 1
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  velocity.keep()
  assert.equal(handed.length, 1, 'no camera seen: none handed')
  velocity.active = false
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(handed.length, 1, 'no pass reads the vectors: none handed')
  releaseBladesOfView(rt.gpu)
  destroyRetired(device)
  assert.ok(fake.destroyed.includes(vectors()[0]!), 'given back with the view')
})

// A view's blades are bent by the wind of the world's image now and of the view's own image before:
// a view drawn one image of the world in three measures its blades' motion over the three, not over
// the world's last; drawn again within one image of the world, they stood.
test('a view drawn one image in several measures its blades from its own image before', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  const wind = () => bladesViewWindOf(rt.gpu)!
  const { now, prev } = WIND.at,
    n = WIND_STATE.words
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const seen = wind().slice(now, now + n)
  // Two images of the world the view does not draw.
  for (let k = 0; k < 2; k++) {
    clock[0] += 1 / 60
    nextImage(rt)
  }
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.deepEqual([...wind().slice(prev, prev + n)], [...seen], "the view's own image before")
  assert.equal(bladesMoveBySelf(rt), true, 'the wind moved them since')
  // A new image of the view drawn within the same image of the world: they stood.
  const run = rt.run as { frame: number; images: number }
  run.frame++
  run.images++
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.deepEqual(
    [...wind().slice(prev, prev + n)],
    [...wind().slice(now, now + n)],
    'the same image of the world',
  )
  assert.equal(bladesMoveBySelf(rt), false, 'nothing moved since')
})

// The blades of a view move by themselves only where the view sowed some at its image: a view
// that sows none — its surfaces made with no thin layer — stands, whatever the wind does.
test('a view that sows no blade stands while the wind blows', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoveBySelf(rt), true, 'sown in the wind')
  ;(rt.gpu.surfaces as { hasSubsurface: boolean }).hasSubsurface = false
  cameraImage(rt, cam, clock)
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), cam), 0)
  assert.equal(bladesMoveBySelf(rt), false, 'nothing sown: nothing moves')
})

/** A model of the world standing over the hills at `(x, z)`, a fixed opaque slab a metre wide,
 *  10 cm over the ground: what clears the blades under it in auto. */
function slab(x: number, z: number, y: number) {
  const source = new Mesh(undefined, material.meshStandard({}))
  return {
    index: 0,
    _alive: true,
    visible: true,
    parent: null,
    _worldVersion: 1,
    materials: [],
    matrixWorld: { elements: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]) },
    record: { scene: { source } },
    surface: async () => ({
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1]),
      indices: Uint32Array.from([0, 1, 2, 1, 3, 2]),
    }),
  } as unknown as LoadedModel
}

/** A session of the blades with a slab among the world's models, its surface landed and two images
 *  drawn: the second one the slab clears under. */
async function slabSession() {
  const { store, entry } = grassOn()
  const ground = groundHeightAt(entry.samples, 24, 26)
  const models = [slab(24, 26, ground + 0.1)]
  store.models = () => models
  const kit = session(store)
  await ready(kit.device)
  const cam = camera()
  encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  await new Promise((done) => setTimeout(done, 0))
  kit.clock[0] += 1 / 60
  nextImage(kit.rt)
  encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  return { ...kit, store, entry, cam }
}

// The world's objects that clear the blades: read once an image of the world, a variety that
// clears under objects (the default) is sown over the map of their undersides about the eye — its
// seeding told to reject a blade under one, the map bound in place of the map of nothing —; a world
// whose objects clear nothing binds no map and tells no rejection.
test('a variety is sown over the undersides of the objects that clear it, a blade under one rejected', async () => {
  const { rt, device, entry, fake } = await slabSession()
  const values = bladeSeedValuesOf(rt.gpu, entry)
  assert.ok((values.flags & BLADE_UNDERSIDE) !== 0, 'the seeding rejects a blade under an object')
  assert.ok(undersideBytes(rt.gpu) > 0, 'the map is made')
  // The seeding's last group names the map's heights, not the map of nothing's.
  const map = ensureUndersideMap(device, entry.samples, rt.gpu, true)
  const named = fake.bindGroups.flatMap((group) => [...group.entries].map((e) => e.resource))
  assert.ok(named.includes(map.heightsView), 'the map bound')
  // No object: nothing cleared, no map.
  const bare = grassOn()
  const kit = session(bare.store)
  await ready(kit.device)
  encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), camera())
  assert.equal(bladeSeedValuesOf(kit.rt.gpu, bare.entry).flags & BLADE_UNDERSIDE, 0)
  assert.equal(undersideBytes(kit.rt.gpu), 0, 'no map where no object clears')
})

// A terrain's map goes with the last grass that grows on it, and every map with the view.
test("the undersides' map goes with its terrain's grass, and with the view", async () => {
  const { rt, device, store, cam } = await slabSession()
  assert.ok(undersideBytes(rt.gpu) > 0)
  const other = grassOn(hillsTerrain(1.5, 2)).entry
  store.entries.push(other)
  store.revision++
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const both = undersideBytes(rt.gpu)
  // The first grass ends: its terrain's map goes at the next image.
  store.entries.shift()
  store.revision++
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.ok(undersideBytes(rt.gpu) < both, "the ended terrain's map let go")
  passSlot.releaseView!(rt.gpu)
  assert.equal(undersideBytes(rt.gpu), 0, 'the view released: every map')
})

// A session's close (`releaseSlotsHeld`) gives back all the blades held of it: the world's wind
// written on its device, and the map of nothing the seeding bound before the slab's surface landed —
// a stand-in of the device's tenure, gone at its end. Nothing left for the close's sweep.
test('a session of blades over undersides, closed, leaves nothing its teardown forgot', async () => {
  const { store, entry } = grassOn()
  const models = [slab(24, 26, groundHeightAt(entry.samples, 24, 26) + 0.1)]
  store.models = () => models
  const { rt, device, clock } = session(store)
  const ledger = installGpuDeviceLedger(device, {
    counts: (label) => !!label?.startsWith('Trillion3D grass'),
  })
  const tenure = holdDeviceTenure(device)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  await new Promise((done) => setTimeout(done, 0))
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const made = Object.keys(ledger.snapshot().byLabel)
  for (const kind of ['Trillion3D grass wind', 'Trillion3D grass undersides none block'])
    assert.ok(made.includes(kind), `${kind} made`)
  assert.ok(undersideBytes(rt.gpu) > 0, 'the map of the undersides made')
  passSlot.release!(rt)
  destroyAllRetired(device)
  tenure()
  assert.deepEqual(ledger.sweep(), [])
})

// A page's own mesh made in code clears the blades under it as a model does: the world hands the
// meshes its scene draws with its models (`GrassBladesStore.meshes`).
test("a page's mesh made in code clears the blades under it", async () => {
  const { store, entry } = grassOn()
  const mesh = new Mesh(geometry.box(2, 0.2, 2), material.meshStandard({}))
  mesh.position.set(24, groundHeightAt(entry.samples, 24, 26) + 0.3, 26)
  mesh.updateMatrixWorld()
  const meshes = new Set([mesh])
  store.meshes = () => meshes
  const { rt, device, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.ok((bladeSeedValuesOf(rt.gpu, entry).flags & BLADE_UNDERSIDE) !== 0, 'rejected under it')
  assert.ok(undersideBytes(rt.gpu) > 0, 'its map made')
  releaseBladesOfView(rt.gpu)
})

/** `performance.now` made to move on by `step` milliseconds at each read: a map of the undersides
 *  then draws one chunk an image, its budget spent at the first. Given back after `t`. */
function slowClock(t: { after(fn: () => void): void }, step = 2) {
  const now = performance.now
  let at = now.call(performance),
    reads = 0
  performance.now = () => (reads++, (at += step))
  t.after(() => (performance.now = now))
  return { reads: () => reads, restore: () => (performance.now = now) }
}

/** An image of `store`'s blades from the slab's camera, the world's clock still. */
function stillImage(kit: ReturnType<typeof session>) {
  nextImage(kit.rt)
  return encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), camera())
}

// The map of a terrain's undersides is one for every variety that reads it: followed once an image,
// its budget spent once, however many varieties grow on the terrain.
test("two varieties on one terrain spend its undersides' budget once an image", async (t) => {
  const reads = async (varieties: number) => {
    const { store, entry } = grassOn()
    for (let v = 1; v < varieties; v++) store.entries.push({ ...entry, grass: `meadow ${v}` })
    const ground = groundHeightAt(entry.samples, 24, 26)
    const models = [slab(24, 26, ground + 0.1)]
    store.models = () => models
    const kit = session(store)
    windSpeed(kit.rt, 0)
    await ready(kit.device)
    // The slab's surface read: its shape given at the next image.
    stillImage(kit)
    await new Promise((done) => setTimeout(done, 0))
    const clock = slowClock(t)
    stillImage(kit)
    const counted = clock.reads()
    clock.restore()
    releaseBladesOfView(kit.rt.gpu)
    return counted
  }
  assert.equal(await reads(2), await reads(1))
})

// A map of the undersides drawn a budget an image goes on being drawn in a still view, the wind
// still and nothing pushing, until it is whole: the view is drawn again for it.
test('a still view is drawn again while its undersides are not drawn whole', async (t) => {
  const { store, entry } = grassOn()
  const ground = groundHeightAt(entry.samples, 24, 26)
  const models = [slab(24, 26, ground + 0.1)]
  store.models = () => models
  const kit = session(store)
  windSpeed(kit.rt, 0)
  await ready(kit.device)
  stillImage(kit)
  await new Promise((done) => setTimeout(done, 0))
  const clock = slowClock(t)
  stillImage(kit)
  assert.equal(bladesMoving(kit.rt), true, 'its map not drawn whole: drawn again')
  // Filling the map is no motion of the blades': a still image converges meanwhile.
  assert.equal(passSlot.movesBySelf!(kit.rt), false, 'the image still')
  clock.restore()
  for (let image = 0; image < 200 && bladesMoving(kit.rt); image++) stillImage(kit)
  assert.equal(bladesMoving(kit.rt), false, 'drawn whole: at rest')
  releaseBladesOfView(kit.rt.gpu)
})

// A variety that sows nothing holds no map of the undersides: none made for it, though objects
// stand over its terrain.
test('a variety that sows nothing makes no map of the undersides', async () => {
  const { store, entry } = grassOn()
  entry.variety = checkedGrass(
    { layer: 'grass', varieties: [{ blades: {}, density: 0 } as never] },
    [{ name: 'rock' }, { name: 'grass' }],
  ).blades[0] as CheckedBlades
  const ground = groundHeightAt(entry.samples, 24, 26)
  const models = [slab(24, 26, ground + 0.1)]
  store.models = () => models
  const kit = session(store)
  await ready(kit.device)
  stillImage(kit)
  await new Promise((done) => setTimeout(done, 0))
  stillImage(kit)
  assert.equal(undersideBytes(kit.rt.gpu), 0)
  releaseBladesOfView(kit.rt.gpu)
})

// The last object over a terrain gone, its map of the undersides goes at the next image.
test("a terrain's map of the undersides goes with the last object over it", async () => {
  const { rt, store, device } = await slabSession()
  assert.ok(undersideBytes(rt.gpu) > 0)
  store.models = () => []
  stillImage({ rt, device } as ReturnType<typeof session>)
  assert.equal(undersideBytes(rt.gpu), 0)
  releaseBladesOfView(rt.gpu)
})

// A view that draws no blade at an image — a view the lit image does not hold — is drawn again
// for neither a map it no longer follows nor a push field it no longer steps.
test('a view that draws no blade at an image is not drawn again for its blades', async (t) => {
  const { store, entry } = grassOn()
  const ground = groundHeightAt(entry.samples, 24, 26)
  const models = [slab(24, 26, ground + 0.1)]
  store.models = () => models
  const kit = session(store)
  windSpeed(kit.rt, 0)
  await ready(kit.device)
  stillImage(kit)
  await new Promise((done) => setTimeout(done, 0))
  const clock = slowClock(t)
  stillImage(kit)
  clock.restore()
  assert.equal(bladesMoving(kit.rt), true)
  ;(kit.rt.run as { diagnostic: string }).diagnostic = 'wireframe'
  assert.equal(stillImage(kit), 0)
  assert.equal(bladesMoving(kit.rt), false, 'a wireframe view: at rest')
  releaseBladesOfView(kit.rt.gpu)
})

// A view at rest whose last image saw still air is drawn again once the wind rises, though another
// view drew the world's image the wind rose at: its blades, sown at its last image, are bent anew.
test('a view at rest is drawn again once the wind rises, another view having drawn it', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  windSpeed(rt, 0)
  const aside = { ...rt.gpu, viewKey: {} }
  const besides = { ...rt, gpu: aside } as unknown as WebgpuPagesRuntime
  const cam = camera()
  for (let k = 0; k < 2; k++) {
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
    encodeBlades(besides, device, device.createCommandEncoder(), cam)
  }
  assert.equal(bladesMoving(besides), false, 'still air: at rest')
  // The wind rises; the main view alone draws the world's next image.
  windSpeed(rt, 3)
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(besides), true, 'the wind rose since its image: drawn again')
})

// One view at rest in still air: the page writes the world's wind (`world.wind`, its family's
// writer): the frame's entry draws the view again (`followSettings`), and the image it draws bends
// its blades — they move by themselves from then on.
test('a lone view at rest is drawn again when the page writes the wind, and its blades move', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const context = trackSettings(rt.context as object) as Record<string, unknown>
  const write = settingWriter(WIND_RULES, context as never)
  write('windSpeed' as never, 0 as never)
  const gate = createFrameGateCore(1),
    { camera: rig } = creeRig(),
    source = new Object3D()
  /** The frame's entry, then its keep: whether the view held its image. */
  const held = () => {
    const kept = gate.enterFrame(context as never, rig, [800, 600], source, [])
    gate.keep()
    return kept
  }
  const cam = camera()
  for (let k = 0; k < 4 && !held(); k++) {
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
  }
  assert.equal(held(), true, 'the view rests')
  assert.equal(bladesMoving(rt), false, 'still air: nothing draws it again')
  write('windSpeed' as never, 3 as never)
  assert.equal(held(), false, 'the wind written: drawn again')
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoveBySelf(rt), true, 'the image drawn bends its blades')
  assert.equal(bladesMoving(rt), true, 'and draws it again while the wind blows')
})
