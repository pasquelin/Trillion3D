// When the bed's motion is drawn (`encodeBedMotion`), and what it holds: where a temporal pass draws a display larger than the image,
// and the water draws its vectors, two textures of a word a texel that take turns, given back with the water's targets; nothing made
// nor run anywhere else, nor while its program compiles, which no frame waits for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice, tellingGate } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { TAA_VIEW_BYTES } from '../../../post/taa/bindingsWgsl.ts'
import { VECTOR_FORMAT } from '../../../post/taa/velocityWgsl.ts'
import { DEPTH_FORMAT } from '../../../scene/targetFormats.ts'
import { bindableBuffer } from '../../../gpu/core/storageBuffer.ts'
import { WATER_BED_FORMAT } from '../waterLayout.ts'
import { encodeBedMotion } from './waterBedMotion.ts'
import { encodeWaterMovers } from './waterMovers.ts'
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { waterTextures, waterTileBuffers, waterViews } from '../waterTargetResources.ts'
import { releaseWaterTargets, type WaterTargets } from '../waterTargets.ts'
import { waterPlaced } from './waterPlaced.ts'
import type { WaterFrame } from './waterFrame.ts'

const [WIDTH, HEIGHT] = [64, 48]

/** A frame of water on a gated device, half its display's side, and the textures of the bed's motion made. */
function bench() {
  const gpu = gatedDevice()
  const { device } = gpu
  noteFirstImage(device)
  const made: { destroyed: boolean }[] = []
  const create = device.createTexture.bind(device)
  device.createTexture = (descriptor) => {
    const texture = create(descriptor)
    // The own vectors' texture is a texel while nothing moves.
    if (descriptor.format !== WATER_BED_FORMAT || texture.width === 1) return texture
    const entry = { destroyed: false }
    made.push(entry)
    const destroy = texture.destroy.bind(texture)
    texture.destroy = () => ((entry.destroyed = true), destroy())
    return texture
  }
  const textures = waterTextures(device, WIDTH, HEIGHT, 1, { masked: false, separate: false })
  const targets = {
    ...{ width: WIDTH, height: HEIGHT, ...textures, views: waterViews(textures) },
    ...waterTileBuffers(device, WIDTH / 8, HEIGHT / 8),
    params: bindableBuffer(device, 'params', 16, GPUBufferUsage.UNIFORM),
  } as unknown as WaterTargets
  const view = (format: GPUTextureFormat, usage: number) =>
    create({ size: [WIDTH, HEIGHT], format, usage }).createView()
  const state = { jitter: new Float64Array([0.25, -0.125]) }
  const rt = {
    run: { viewFrames: 1, gate: tellingGate() },
    gpu: {
      targetSize: [WIDTH, HEIGHT],
      displaySize: [2 * WIDTH, 2 * HEIGHT],
      temporal: { frame: { active: true, laidBefore: false }, places: () => true },
      velocity: {
        ...{ measured: true, movers: false, frame: state },
        uniform: bindableBuffer(device, 'view', TAA_VIEW_BYTES, GPUBufferUsage.UNIFORM),
        vectors: view(
          VECTOR_FORMAT,
          GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        ),
      },
    },
  }
  const frame = {
    ...{ rt, device, targets, listed: true, prepass: true },
    ...{ width: WIDTH, height: HEIGHT },
    encoder: device.createCommandEncoder(),
    depthView: view(DEPTH_FORMAT, GPUTextureUsage.TEXTURE_BINDING),
    settings: { thinWaterVelocityOutputPass: 'depthPrepass', thinWaterSteadyBed: true },
    /** What the image tells of its bed, as its uniform is written with. */
    get placed(): number {
      return waterPlaced(rt as never, targets, frame.settings)
    },
  }
  const encode = () => encodeBedMotion(frame as unknown as WaterFrame)
  /** The program asked and landed. */
  const landed = async () => {
    encode()
    await gpu.land()
  }
  const steps = new ComputeRun()
  /** The movers' vectors kept, as the water's velocity asks them. */
  const movers = () => {
    encodeWaterMovers(frame as unknown as WaterFrame, steps.begin(frame.encoder))
    steps.end()
  }
  return { ...gpu, movers, rt, frame, made, targets, encode, landed }
}

test('the bed’s motion is drawn once its program landed, no frame waiting for it, over two textures that take turns', async () => {
  const { device, rt, made, targets, encode, land } = bench()
  assert.equal(encode(), 0, 'its program compiles')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.equal(made.length, 0, 'nothing is held for it')
  await land()
  const at: number[] = [],
    held: number[] = []
  for (; rt.run.viewFrames <= 3; rt.run.viewFrames++) {
    assert.equal(encode(), 1)
    at.push(targets.bed!.at)
    held.push(targets.bed!.held[2]!)
  }
  assert.deepEqual(at, [1, 0, 1], 'each image writes the texture the last one read')
  assert.deepEqual(held, [0, 1, 1], 'the first image has none before it')
  rt.run.viewFrames++
  encode()
  assert.equal(targets.bed!.held[2], 0, 'nor has one that follows an image without water')
  assert.equal(made.length, 2)
  releaseWaterTargets({ waterTargets: targets }, device)
  await device.queue.onSubmittedWorkDone()
})

test('the own vectors are kept, and told to the bed’s motion, in the images where something moves alone', async () => {
  const { rt, targets, encode, movers, land, landed, compiled } = bench()
  await landed()
  const image = () => {
    movers()
    encode()
    rt.run.viewFrames++
    return [targets.bed!.held[3], targets.bed!.movers.texture.width]
  }
  assert.deepEqual(image(), [0, 1])
  const before = compiled.async
  assert.deepEqual(image(), [0, 1], 'nothing moves: no program, no memory')
  assert.equal(compiled.async, before)
  rt.gpu.velocity.movers = true
  assert.deepEqual(image(), [0, 1], 'its program compiles')
  await land()
  assert.deepEqual(image(), [1, WIDTH])
  rt.gpu.displaySize = [WIDTH, HEIGHT]
  movers()
  assert.equal(targets.bed!.movers.drawn, false, 'at the display’s own size nothing reads them')
  rt.gpu.displaySize = [2 * WIDTH, 2 * HEIGHT]
  rt.gpu.velocity.movers = false
  assert.deepEqual(image(), [0, WIDTH], 'nothing moves any more')
})

test('nothing runs nor is made with the setting off, without a temporal pass, at the display’s size, over a layer it cannot tell, or where the water draws no vectors', async () => {
  const off: Record<string, (b: ReturnType<typeof bench>) => void> = {
    'the setting off': ({ frame }) => void (frame.settings.thinWaterSteadyBed = false),
    'no temporal pass': ({ rt }) => void (rt.gpu.temporal.frame.active = false),
    'something laid over the water of the image before': ({ rt }) =>
      void (rt.gpu.temporal.frame.laidBefore = true),
    'the pass that keeps the layers’ edges not compiled': ({ rt }) =>
      void (rt.gpu.temporal.places = () => false),
    'the display’s own size': ({ rt }) => void (rt.gpu.displaySize = [WIDTH, HEIGHT]),
    'no vectors of the water': ({ frame }) =>
      void (frame.settings.thinWaterVelocityOutputPass = 'none'),
    'no depth of the water apart from the scene’s': ({ frame }) => void (frame.prepass = false),
    'no vectors measured': ({ rt }) => void (rt.gpu.velocity.measured = false),
  }
  for (const [what, set] of Object.entries(off)) {
    const run = bench()
    set(run)
    await run.landed()
    assert.equal(run.encode(), 0, what)
    assert.deepEqual([run.compiled.async, run.made.length], [0, 0], what)
  }
})
