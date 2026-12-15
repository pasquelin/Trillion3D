// The blades of an image on the tests' device (`bladesFrame.ts`): the push field, the seeding,
// one render pass of every variety's three ranges nearest first into the surfaces, the depth
// pyramid and the depth, then the pyramid built again over them; a second image makes no bind
// group and no buffer; nothing drawn while a program compiles; a grass that ends gives its
// clipmap back, a view released everything; the wind advances by the world's clock alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { engineCameraAt } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import type { GrassBladesEntry, GrassBladesStore } from '../bladesStore.ts'
import type { Terrain } from '../../terrain.ts'
import { createMeadowPushers } from './pushersApi.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { groundClipmapBytes } from './groundClipmap.ts'
import { bladeListsBytes } from './bladeLists.ts'
import { bladeSeedPrograms } from './seedPass.ts'
import { bladeDrawPrograms, GRASS_BLADES_DRAW_PASS, GRASS_BLADES_SEAL_PASS } from './bladePass.ts'
import {
  bladesMoving,
  encodeBlades,
  groundHeightAt,
  groundRange,
  releaseBladesView,
} from './bladesFrame.ts'
import { passSlot } from './bladesCode.ts'
import { stampMainImage } from '../../../../frame/prepare/timing.ts'
import { ensurePushField } from './pushers.ts'
import { PUSH_UPDATE } from './pushWgsl.ts'
import { createPresentClasses } from '../../../../gpu/core/presentClasses.ts'
import { servedFamily } from '../../../../frame/slots/passSlot.fixture.ts'
import { imageMovers } from '../../../../post/taa/velocityFrame.ts'

const blades = checkedGrass({ layer: 'grass', varieties: [{ blades: {} } as never] }, [
  { name: 'rock' },
  { name: 'grass' },
]).blades[0] as CheckedBlades

/** A camera 2 m over the hills' middle, pitched a little down. */
function camera() {
  const a = -0.3
  const world = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0]
  return engineCameraAt([...world, 24, 8, 30, 1], {
    fov: 60,
    aspect: 4 / 3,
    near: 0.1,
    far: 1000,
    zoom: 1,
  })
}

/** A session's runtime over a fake device: the world's blades `store`, its clock, the surfaces
 *  with a thin layer, the pyramid's level 0 their size. */
function session(store: GrassBladesStore) {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const texture = (format: GPUTextureFormat, layers: number) =>
    device.createTexture({
      size: [64, 48, layers],
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
  const colours = texture('rgba16float', 4),
    words = texture('r32uint', 1),
    level0 = texture('r32float', 2),
    depthTexture = texture('depth32float', 1)
  const levels = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM })
  const builds: string[] = []
  const depth = {
    resources: [
      level0.createView({ dimension: '2d-array' }),
      level0.createView(),
      { buffer: levels },
    ],
  }
  const clock = new Float64Array([10])
  const rt = {
    context: { grassBlades: store, worldClock: clock, windSpeed: 3 },
    run: { frame: 1, diagnostic: 'beauty', hizPyramidFresh: true, gpuDrawCalls: 0 },
    timing: { clock: { images: 1, startMs: 0 }, mainImage: 0 },
    views: { active: {} },
    gpu: {
      viewKey: {},
      surfaces: { width: 64, height: 48, colours, words, layers: 3 << 8, hasSubsurface: true },
      depthView: depthTexture.createView(),
      targetSize: [64, 48],
      reflection: undefined,
    },
    vis: {
      gpuHiz: {
        level0,
        level0View: level0.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 }),
        depth: () => depth,
        encodeFull: (open: { pass: GPUComputePassEncoder }) => {
          builds.push('full')
          open.pass.dispatchWorkgroups(1)
        },
        encodePyramid: (open: { pass: GPUComputePassEncoder }) => {
          builds.push('pyramid')
          open.pass.dispatchWorkgroups(1)
        },
      },
    },
  } as unknown as WebgpuPagesRuntime
  stampMainImage(rt)
  return { fake, device, rt, clock, builds }
}

/** The world's next image, as its frame stamps it before any view (`stampMainImage`). */
function nextImage(rt: WebgpuPagesRuntime) {
  ;(rt.timing.clock as { images: number }).images++
  stampMainImage(rt)
}

function grassOn(samples = hillsTerrain(1.5, 4)) {
  const land = new Group() as unknown as Terrain
  const entry: GrassBladesEntry = {
    land,
    samples,
    layer: 1,
    grass: 'meadow',
    variety: blades,
    pushers: createMeadowPushers(),
  }
  const store: GrassBladesStore = { entries: [entry], revision: 1, pushers: null }
  return { store, entry }
}

async function ready(device: GPUDevice) {
  const seed = bladeSeedPrograms(device),
    draw = bladeDrawPrograms(device)
  await Promise.all(
    [seed.tiles, seed.cells, seed.tileArgs, seed.drawArgs, ...draw.ranges, draw.push].map((p) =>
      p.prepare(),
    ),
  )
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
    'r32float',
  ])
  assert.ok(
    draw.colors.every((c) => c?.loadOp === 'load'),
    'over the surfaces the resolve wrote',
  )
  assert.equal(draw.depth?.depthLoadOp, 'load')
  const offsets = commandArgs(draw.commands, 'drawIndirect').map(([, offset]) => offset)
  assert.deepEqual(offsets, [12, 28, 44], 'the nearest range first')
  const entries = commandArgs(draw.commands, 'setPipeline').map(
    ([p]) => (p as { label?: string }).label,
  )
  assert.deepEqual(entries.length, 3)
  assert.ok(fake.computePasses.some(({ label }) => label === GRASS_BLADES_SEAL_PASS))
  assert.deepEqual(builds, ['pyramid'], 'the culling pyramid built again over the blades')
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
  ;(rt.context as { windSpeed: number }).windSpeed = 0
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
