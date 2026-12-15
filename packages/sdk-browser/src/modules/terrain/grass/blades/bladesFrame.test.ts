// The blades of an image on the tests' device (`bladesFrame.ts`): the push field, the seeding,
// one render pass of every variety's three ranges nearest first into the surfaces, the depth
// pyramid and the depth, then the pyramid built again over them; a second image makes no bind
// group and no buffer; nothing drawn while a program compiles; a grass that ends gives its
// clipmap back, a view released everything; the wind advances by the world's clock alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { groundClipmapBytes } from './groundClipmap.ts'
import { bladeListsBytes } from './bladeLists.ts'
import { GRASS_BLADES_DRAW_PASS, GRASS_BLADES_SEAL_PASS } from './bladePass.ts'
import {
  bladesMoving,
  encodeBlades,
  groundHeightAt,
  groundRange,
  releaseBladesView,
} from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { passSlot } from './bladesCode.ts'
import { ensurePushField } from './pushers.ts'
import { PUSH_UPDATE } from './pushWgsl.ts'
import { createPresentClasses } from '../../../../gpu/core/presentClasses.ts'
import { servedFamily } from '../../../../frame/slots/passSlot.fixture.ts'
import { imageMovers } from '../../../../post/taa/velocityFrame.ts'
import { destroyRetired } from '../../../../gpu/core/frameRetire.ts'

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
  assert.equal(releaseBladesView(rt.gpu), false, 'nothing left')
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
  releaseBladesView(rt.gpu)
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
  ;(rt.context as { windSpeed: number }).windSpeed = 0
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), true, 'the wind fell: the blades stand back up')
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), false, 'still air moves nothing')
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
  ;(rt.context as { windSpeed: number }).windSpeed = 0
  for (let image = 0; image < 3; image++) {
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
    assert.equal(imageMovers(rt, false), false, `still air, image ${image}: the camera alone`)
  }
  ;(rt.context as { windSpeed: number }).windSpeed = 3
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(imageMovers(rt, false), true, 'the wind blows: the blades move by themselves')
})

// The blades' own vectors: one texture a view, the surfaces' size, made by its first image and
// drawn into by every image after, handed to the velocity stage where a pass reads the vectors
// (`Velocity.drawGrass`), none where none does; given back with the view.
test("the blades' vectors are one texture a view, handed to the velocity stage, given back with the view", async () => {
  const { store } = grassOn()
  const { fake, device, rt, clock } = session(store)
  await ready(device)
  const handed: (GPUTextureView | undefined)[] = []
  const velocity = { active: true, drawGrass: (view: GPUTextureView) => void handed.push(view) }
  ;(rt.gpu as { velocity?: object }).velocity = velocity
  const vectors = () =>
    fake.textures.filter(({ label }) => label === 'Trillion3D grass blades vectors')
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(vectors().length, 1)
  assert.deepEqual(
    [vectors()[0]!.width, vectors()[0]!.height, vectors()[0]!.format],
    [64, 48, 'r32uint'],
  )
  const draw = fake.passes.findLast(({ label }) => label === GRASS_BLADES_DRAW_PASS)!
  assert.equal(draw.colors[4]?.view, handed[0], 'the stage reads what the raster drew')
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(vectors().length, 1, 'made once')
  assert.deepEqual([handed.length, handed[1]], [2, handed[0]])
  velocity.active = false
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(handed.length, 2, 'no pass reads the vectors: none handed')
  releaseBladesView(rt.gpu)
  destroyRetired(device)
  assert.ok(fake.destroyed.includes(vectors()[0]!), 'given back with the view')
})
