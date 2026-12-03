// The pools' pictures on the device (`pictures.ts`): one texture a picture whatever the pools that
// share it, copied once with its mip levels drawn ahead of the draw's pass, bound in each pool's
// group; a pool drawn once its picture is ready; the picture given back with its last pool; one past
// the device's textures refused by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { viewTexture } from '../../../../../../tests/kit/fakeDevice/fakeWorldPose.ts'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type { HostImage } from '../../../../../sdk-core/src/contracts/hostImage.ts'
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { createParticlePictures, type PictureHold } from './pictures.ts'
/** The format the pictures are held in: display colours read as linear light. */
const PICTURE_FORMAT = 'rgba8unorm-srgb'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import {
  gatedDevice,
  NO_GATE,
  tellingGate,
} from '../../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { askParticles } from './webgpuParticleFrame.ts'
import { writtenBytes } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { DRAW } from '../drawWords.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const target = {} as GPUTextureView

/** A pool of four particles whose flipbook shows `image`. */
function pool(image: HostImage) {
  const made = new ParticleEmitter({ capacity: 8, lifetime: 2, flipbook: { image } }).pool
  made.birth(4)
  return made
}

/** `pools` stepped and drawn on `gpu` for an image; the draws encoded. */
function frame(
  gpu: ReturnType<typeof fakeDevice>,
  step: ReturnType<typeof createWebgpuParticles>,
  pools: ParticlePool[],
) {
  const encoder = gpu.device.createCommandEncoder()
  for (const p of pools) p.advance(0.01)
  step.run(pools, encoder, { viewProj: IDENTITY, eye: [0, 0, 0], time: 0, gate: NO_GATE })
  const size = [8, 8]
  return step.draw(pools, {
    encoder,
    target,
    depth: target,
    size,
    viewProj: IDENTITY,
    world: IDENTITY,
    eye: [0, 0, 0],
    gate: NO_GATE,
  })
}

test('pools of one picture share its texture, its levels drawn before the draw; given back with the last', async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const [wide, small] = [
    { width: 64, height: 32 },
    { width: 16, height: 16 },
  ]
  const pools = [pool(wide), pool(wide), pool(small)]
  let draws = 0
  for (let i = 0; i < 6 && draws < 3; i++, await tick()) draws = frame(gpu, step, pools)
  assert.equal(draws, 3, 'drawn once their pictures are ready')
  const pictures = gpu.textures.filter((t) => t.format === PICTURE_FORMAT)
  assert.deepEqual(
    pictures.map((t) => [t.width, t.height, t.mipLevelCount]),
    [
      [64, 32, 7],
      [16, 16, 5],
    ],
    'one texture a picture, its whole mip chain',
  )
  assert.equal(gpu.imageCopies.length, 2, 'each copied once')
  // Six levels of the first and four of the second drawn, each by a pass of its own, before the
  // pass that draws the pools.
  const passes = gpu.passes.map(({ commands }) =>
    commands.some(([name]) => name === 'drawIndirect') ? 'pools' : 'level',
  )
  assert.deepEqual(passes.slice(0, passes.indexOf('pools')), Array(10).fill('level'))
  assert.equal(passes.lastIndexOf('level') < passes.indexOf('pools'), true)
  // Each pool's group binds its picture.
  const bound = gpu.bindGroups
    .filter((g) => [...g.entries].length === 7)
    .slice(-3)
    .map((g) => viewTexture([...g.entries][4].resource))
  assert.deepEqual(bound, [pictures[0], pictures[0], pictures[1]])
  // Each pool's words carry its ring's next birth number, which gives a slot its particle's: four.
  const words = gpu.writes.filter(({ buffer }) => buffer.label.endsWith(' draw')).at(-1)!
  const bytes = writtenBytes(words)
  assert.equal(new Uint32Array(bytes.buffer, bytes.byteOffset)[DRAW.at.born], 4)
  // Retired with the image that may still name it, destroyed once it is submitted.
  frame(gpu, step, pools.slice(1))
  destroyRetired(gpu.device)
  assert.ok(!gpu.destroyed.includes(pictures[0]), 'still named by a pool')
  frame(gpu, step, pools.slice(2))
  destroyRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(pictures[0]), 'given back')
  assert.ok(!gpu.destroyed.includes(pictures[1]))
})

test('a picture past the device’s textures refuses its pool by name', async () => {
  const heard: unknown[] = []
  const gpu = fakeDevice({ limits: { maxTextureDimension2D: 64 } }),
    step = createWebgpuParticles(gpu.device, (e) => heard.push(e))
  const huge = pool({ width: 65, height: 1 })
  for (let i = 0; i < 3; i++, await tick()) frame(gpu, step, [huge])
  assert.equal(huge.refused, true)
  assert.match(String(heard[0]), /PARTICLE_FLIPBOOK/)
  assert.equal(heard.length, 1, 'told once')
})

test('the frame entry asks the levels’ program where a pool has a picture: the session’s first image waits for it', async () => {
  const gpu = gatedDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  await gpu.land()
  const halves = () =>
    gpu.renderPipelines.filter(
      ({ fragment }) => [...fragment!.targets][0]?.format === PICTURE_FORMAT,
    )
  step.askPictures([new ParticleEmitter({ capacity: 1 }).pool])
  assert.equal(pipelinesCompiling(gpu.device), false, 'no picture: nothing asked')
  step.askPictures([pool({ width: 4, height: 4 })])
  assert.equal(pipelinesCompiling(gpu.device), true)
  await gpu.land()
  assert.equal(halves().length, 1)
  assert.equal(gpu.compiled.sync, 0, 'compiled off the frame')
  // The frame entry asks them for the world's pools.
  const asked: string[] = [],
    main = {}
  const ask = (name: string) => () => void asked.push(name)
  const particles = {
    askPictures: ask('pictures'),
    askRouted: ask('routed'),
    askHoldout: ask('holdout'),
  }
  const rt = {
    context: { particles: [pool({ width: 4, height: 4 })] },
    views: { main, active: main },
    gpu: { particles },
    run: { diagnostic: 'beauty' },
    blendState: { filtersDisplay: false, planModes: [] },
  }
  askParticles(rt as never, gpu.device)
  assert.deepEqual(asked, ['pictures'])
})

test("the levels' program compiling after the session's first image holds no frame: the pool has no picture, a page's read waits for it, its landing draws the view again", async () => {
  const gpu = fakeDevice()
  const pictures = createParticlePictures(gpu.device, (e) => assert.fail(`${e}`))
  noteFirstImage(gpu.device)
  const gate = tellingGate()
  const { told } = gate
  const pictured = pool({ width: 4, height: 4 }),
    kept: PictureHold = {}
  pictures.ask([pictured])
  assert.equal(pipelinesCompiling(gpu.device), false, "the entry's ask holds no frame")
  const encoder = gpu.device.createCommandEncoder()
  const levelled = () => pictures.of(pictured, kept, encoder, gate)
  assert.equal(levelled(), undefined, 'compiling: its pool left out')
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for it')
  const read = swapsSettled(gpu.device)
  assert.ok(read, "a page's read waits for it")
  await read
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  assert.ok(levelled(), 'its levels drawn: its picture given')
  assert.equal(told.length, 1, 'a compiled program is only read')
  pictures.dispose()
})

test('a pool whose picture has no levels yet is not drawn; one given another picture binds it', async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const make = gpu.device.createRenderPipelineAsync.bind(gpu.device)
  // The levels' program never lands: the picture never has its levels.
  gpu.device.createRenderPipelineAsync = (descriptor) =>
    descriptor.label?.includes('halve') ? new Promise(() => {}) : make(descriptor)
  const plain = new ParticleEmitter({ capacity: 8, lifetime: 2 }).pool
  plain.birth(4)
  const [first, second] = [
    { width: 8, height: 8 },
    { width: 4, height: 4 },
  ]
  const pictured = pool(first)
  const draws: number[] = []
  for (let i = 0; i < 4; i++, await tick()) draws.push(frame(gpu, step, [plain, pictured]))
  assert.deepEqual(draws, [0, 0, 1, 1], 'stepped, then its look compiled: the plain pool alone')
  gpu.device.createRenderPipelineAsync = make
  const other = fakeDevice(),
    later = createWebgpuParticles(other.device, (e) => assert.fail(`${e}`))
  const changing = pool(first)
  for (let i = 0; i < 6 && frame(other, later, [changing]) < 1; i++) await tick()
  const respawn = (spec: object) =>
    changing.respawn(new ParticleEmitter({ capacity: 8, lifetime: 2, ...spec }).pool.spawn, true)
  respawn({ flipbook: { image: second } })
  assert.equal(frame(other, later, [changing]), 1)
  const textures = other.textures.filter((t) => t.format === PICTURE_FORMAT)
  const last = [...other.bindGroups.filter((g) => [...g.entries].length === 7).at(-1)!.entries]
  assert.equal(viewTexture(last[4].resource), textures[1], 'its group binds the new picture')
  destroyRetired(other.device)
  assert.ok(other.destroyed.includes(textures[0]), 'the one it named given back')
  // Its flipbook gone, its picture goes too.
  respawn({})
  frame(other, later, [changing])
  destroyRetired(other.device)
  assert.ok(other.destroyed.includes(textures[1]))
})
