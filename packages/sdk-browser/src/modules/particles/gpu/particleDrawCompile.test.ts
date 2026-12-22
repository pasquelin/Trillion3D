// The CPU half of the WebGPU particle draw (#755), the compile side: a routed draw compiling after
// the first image, the project switch's text, a draw that cannot compile, and the step at the
// frame's entry.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createWebgpuParticleDraw } from './webgpuParticleDraw.ts'
import { emptyBuffer } from './poolBuffers.ts'
import { planeClippingFor } from '../../../gpu/core/clipDistances.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { askParticles, encodeParticles } from './webgpuParticleFrame.ts'
import {
  heldCompiles,
  noteFirstImage,
  pipelinesCompiling,
} from '../../../lighting/deferred/compileLedger.ts'
import { swappedAfterFirstImage } from '../../../lighting/deferred/swapIn.fixture.ts'
import {
  gatedDevice,
  NO_GATE,
  tellingGate,
} from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { families } from '../../../session/host/families.ts'
import { frame, kept, poolOf, renderRecorder, scene } from './particleDraw.fixture.ts'

test("WebGPU: a routed draw compiling after the session's first image holds no frame: its pools left out, a page's read waiting for it, its landing drawing the view again", async () => {
  const gpu = gatedDevice(),
    pools = scene()
  const draw = createWebgpuParticleDraw(
    gpu.device,
    kept,
    (e) => assert.fail(`${e}`),
    emptyBuffer(gpu.device),
  )
  await gpu.land()
  noteFirstImage(gpu.device)
  const gate = tellingGate()
  const { told } = gate
  draw.askRouted(pools)
  assert.equal(pipelinesCompiling(gpu.device), false, "the entry's ask holds no frame")
  const filter = { attachments: () => [], maskGroup: {} } as never
  const routed = () => draw.draw(pools, { ...frame(renderRecorder().encoder), filter, gate })
  assert.equal(routed(), 0, 'compiling: its pools left out of the image')
  const landed = async (read: Promise<undefined>) => {
    await gpu.land()
    await read
  }
  // The landing of each blend drawn, once.
  await swappedAfterFirstImage(gpu.device, told, landed, 2)
  assert.equal(routed(), 2, 'fire and smoke, routed')
  assert.equal(told.length, 2, 'a compiled program is only read')
})

test('WebGPU: the project switch picks the draw’s text once: none of the plane’s code without it, one set with it', async () => {
  const codes = async (clipping?: 'pixel' | 'distance') => {
    const gpu = gatedDevice(),
      pools = scene()
    const draw = createWebgpuParticleDraw(
      gpu.device,
      kept,
      (e) => assert.fail(`${e}`),
      emptyBuffer(gpu.device),
      clipping,
    )
    draw.draw(pools, { ...frame(gpu.device.createCommandEncoder()), clipPlane: [0, 0, 1, 0] })
    await gpu.land()
    await gpu.land()
    return gpu.renderPipelines.map(
      ({ vertex }) => (vertex.module as unknown as { code: string }).code,
    )
  }
  const [off, pixel, distance] = [await codes(), await codes('pixel'), await codes('distance')]
  assert.deepEqual(
    [off.length, pixel.length, distance.length],
    [2, 2, 2],
    'a pipeline a blend, one set',
  )
  assert.ok(off.every((code) => !code.includes('clipPlane') && !code.includes('clip_distances')))
  assert.ok(pixel.every((code) => code.includes('particleClipped')))
  assert.ok(distance.every((code) => code.includes('enable clip_distances;')))
})

test('WebGPU: a draw that cannot compile is heard, and its pools are refused from then on', async () => {
  const heard: unknown[] = [],
    { device } = fakeDevice(),
    [smoke] = scene()
  device.createRenderPipelineAsync = () => Promise.reject(new Error('NO_PIPELINE'))
  const step = createWebgpuParticles(device, (e) => heard.push(e))
  await tick()
  const { encoder, log } = renderRecorder()
  smoke.birth(1)
  step.run([smoke], encoder)
  assert.equal(step.draw([smoke], frame(encoder)), 0)
  await tick()
  step.draw([smoke], frame(encoder))
  assert.deepEqual([heard.length, smoke.refused, smoke.moving, log().length], [1, true, false, 0])
})

test('WebGPU: the pools step once a frame, on the main view; another view draws them as they are', () => {
  let steps = 0,
    culledBy: { eye: ArrayLike<number>; time: number; world?: ArrayLike<number> } | undefined
  const [smoke] = scene(),
    main = {},
    views = { main, active: {} },
    run = (_: unknown, __: unknown, seen: typeof culledBy) => ((culledBy = seen), steps++, 1),
    gpu = { particles: { run } },
    camera = { eye: [1, 2, 3], world: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1] },
    rt = {
      context: { particles: [smoke] },
      gpu,
      run: { gate: { cam: camera }, graphClocks: { time: 7 } },
      views,
    }
  const { device } = fakeDevice()
  const encode = () => encodeParticles(rt as never, device.createCommandEncoder())
  encode()
  assert.equal(steps, 0, 'another view steps nothing')
  views.active = main
  encode()
  assert.equal(steps, 1)
  assert.deepEqual(
    [culledBy?.eye, culledBy?.time, culledBy?.world],
    [[1, 2, 3], 7, camera.world],
    'culled from the main view, on the world’s clock, sorted along its camera',
  )
})

/** The vertex codes of the pipelines `made` (the particles' step) compiles at its first draw of `smoke`, on `kit`'s device. */
async function firstDrawCodes(
  made: object | undefined,
  kit: ReturnType<typeof fakeDevice>,
  smoke: ReturnType<typeof scene>[number],
) {
  const step = made as ReturnType<typeof createWebgpuParticles>,
    encoder = kit.device.createCommandEncoder()
  await tick()
  smoke.advance(0.01)
  step.run([smoke], encoder)
  step.draw([smoke], frame(encoder))
  await tick()
  await tick()
  return kit.renderPipelines.map(
    ({ vertex }) => (vertex.module as unknown as { code: string }).code,
  )
}

test("WebGPU: the step is made at the frame's entry on the particles' code the frame waited for (#1353), its draw cutting at the plane the way the session's switch says", async () => {
  const [smoke] = scene(),
    main = {},
    gpu: { particles?: object } = {},
    rt = {
      context: { particles: [] },
      gpu,
      run: {},
      views: { main },
      setup: { clipping: 'pixel', planeClipping: 'pixel' },
    }
  const kit = fakeDevice()
  Object.assign(rt.views, { active: main })
  const enter = () => askParticles(rt as never, kit.device)
  enter()
  assert.equal(gpu.particles, undefined, 'a world without pools makes no step')
  rt.context.particles = [smoke] as never
  await families.particles.load() // what the frame that draws a pool waits for (`familyUse.ts`)
  enter()
  assert.ok(gpu.particles, 'the step is made on the code that arrived')
  // The pool's look compiles at its first draw, cut at the plane.
  const draws = await firstDrawCodes(gpu.particles, kit, smoke)
  assert.ok(draws.length > 0 && draws.every((code) => code.includes('particleClipped')))
})

test('without the switch the pools’ draw cuts at a view’s plane all the same, the device’s way: a planar mirror’s view writes its plane', async () => {
  const kit = fakeDevice()
  // The session's way for a mirror's programs, the device's (`planeClippingFor`), decided when the world opens.
  const [smoke] = scene(),
    main = {},
    gpu: { particles?: object } = {},
    setup = { planeClipping: planeClippingFor({ gpuDevice: kit.device }) },
    rt = { context: { particles: [smoke] }, gpu, run: {}, views: { main }, setup }
  Object.assign(rt.views, { active: main })
  await families.particles.load()
  askParticles(rt as never, kit.device)
  const draws = await firstDrawCodes(gpu.particles, kit, smoke)
  // The kit's device has no `clip-distances`: each fragment leaves the pixel behind the plane.
  assert.ok(draws.length > 0 && draws.every((code) => code.includes('particleClipped')))
})

test("WebGPU: the frame's entry asks the programs of the keys the world's pools sort by before any pool lives: the first image waits for them, the image a pool first lives in finds them made (#1677)", async () => {
  const kit = fakeDevice()
  const main = {},
    rt = {
      context: { particles: [poolOf(0, { sort: 'viewDistance' })] },
      gpu: {},
      run: { gate: NO_GATE },
      views: { main, active: main },
      setup: { planeClipping: 'pixel' },
    }
  await families.particles.load()
  askParticles(rt as never, kit.device)
  assert.ok(
    heldCompiles(kit.device).some((label) => label.includes(' sort viewDistance ')),
    'its sort’s kernels, which the first image waits for',
  )
})
