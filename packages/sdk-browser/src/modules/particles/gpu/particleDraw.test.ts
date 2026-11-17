// The CPU half of the WebGPU particle draw (#755); the GPU's part is the recette's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import type { TranslucencyPass } from '../../../../../sdk-core/src/world/constants/index.ts'
import { translucencyPassBit } from '../../../blend/translucencyPasses.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { createWebgpuParticleDraw } from './webgpuParticleDraw.ts'
import { emptyBuffer } from './poolBuffers.ts'
import { PLAIN_LOOK } from '../../../gpu/core/engineShaders.particles.fixture.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { askParticles, encodeParticles } from './webgpuParticleFrame.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { families } from '../../../session/host/families.ts'
import { PARTICLE_DRAW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** The device the pools' step states are made on. */
const { device: states } = fakeDevice()

/** Smoke 2 m ahead with three stepped particles, fire 20 m ahead with two, an empty pool at 50 m. */
function scene(fire: Partial<ParticleEmitterSpec> = {}) {
  const pool = (z: number, n: number, spec: Partial<ParticleEmitterSpec> = {}) => {
    const made = new ParticleEmitter({ capacity: 8, origin: [0, 0, z], lifetime: 2, ...spec }).pool
    made.birth(n)
    return made
  }
  return [pool(-2, 3, { blend: 'premultiplied' }), pool(-20, 2, fire), pool(-50, 0)]
}

/** One of the kit's encoders, and what its render passes took: each pass's label, then each
 *  indirect draw as `pipeline buffer offset` (`log`); the views each pass attaches. */
function renderRecorder() {
  const kit = fakeDevice()
  const log = () =>
    kit.passes.flatMap(({ label, commands }) => {
      let pipeline: GPURenderPipeline | undefined
      return [
        `${label}`,
        ...commands.flatMap(([name, [first, at]]) => {
          if (name === 'setPipeline') pipeline = first as GPURenderPipeline
          return name === 'drawIndirect'
            ? [[pipeline?.label, (first as GPUBuffer).label, at].join(' ')]
            : []
        }),
      ]
    })
  const attached = () => kit.passes.map(({ colors }) => colors.map((color) => color?.view))
  return { encoder: kit.device.createCommandEncoder(), log, attached }
}

const view = {} as GPUTextureView,
  // A pool's step state, the first member of its arena: the draw reads its instances from the window
  // its step wrote in its arena's state; its look, the plain one.
  kept = () =>
    ({
      arena: {
        state: states.createBuffer({
          label: 'state',
          size: 64,
          usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE,
        }),
        tables: states.createBuffer({ label: 'tables', size: 16, usage: GPUBufferUsage.STORAGE }),
        generation: 0,
      },
      member: 0,
      slots: { start: 0, size: 64 },
      look: PLAIN_LOOK,
      lookKey: '',
      ring: { born: 0 },
    }) as never
const frame = (encoder: GPUCommandEncoder) => ({
  encoder,
  target: view,
  depth: view,
  size: [8, 8],
  viewProj: IDENTITY,
  world: IDENTITY,
  eye: [0, 0, 0],
})

test('WebGPU: one pass, fire then the nearer smoke, each with its blend; none without particles', async () => {
  const gpu = fakeDevice(),
    pools = scene()
  const draw = createWebgpuParticleDraw(
    gpu.device,
    kept,
    (e) => assert.fail(`${e}`),
    emptyBuffer(gpu.device),
  )
  const { encoder, log, attached } = renderRecorder()
  assert.equal(draw.draw([], frame(encoder)) + draw.draw([pools[2]], frame(encoder)), 0)
  assert.deepEqual(log(), [], 'no particle alive: no pass, no pixel')
  assert.equal(draw.draw(pools, frame(encoder)), 0, 'the look’s first draw starts its compile')
  await tick()
  assert.equal(draw.draw(pools, frame(encoder)), 2)
  assert.deepEqual(
    log(),
    [
      PARTICLE_DRAW_PASS,
      `${PARTICLE_DRAW_PASS} additive state 0`,
      `${PARTICLE_DRAW_PASS} premultiplied state 0`,
    ],
    'far to near',
  )
  // The translucency target alone.
  assert.deepEqual(attached(), [[view]])
  const blends = gpu.renderPipelines.map(({ fragment }) => {
    const { color, alpha } = (fragment!.targets as GPUColorTargetState[])[0].blend!
    return [color.dstFactor, alpha.srcFactor, alpha.dstFactor].join(' ')
  })
  // The layers' blends: fire adds its light and leaves the transmittance, smoke covers as an
  // alphaComposite layer does and lets the rest through.
  const over = 'one-minus-src-alpha'
  assert.deepEqual(blends, ['one zero one', `${over} zero ${over}`])
})

test('WebGPU: a pass of the depth of field draws the pools of that pass alone', async () => {
  const gpu = fakeDevice(),
    pools = scene({ translucencyPass: 'beforeDepthOfField' })
  const draw = createWebgpuParticleDraw(
    gpu.device,
    kept,
    (e) => assert.fail(`${e}`),
    emptyBuffer(gpu.device),
  )
  draw.draw(pools, frame(fakeDevice().device.createCommandEncoder()))
  await tick()
  // The fire is drawn before the depth of field, the smoke (the default pass) after it.
  const drawnOn = (pass: TranslucencyPass) => {
    const { encoder, log } = renderRecorder()
    const passes = translucencyPassBit(pass)
    return [draw.draw(pools, { ...frame(encoder), passes }), log().slice(1)] as const
  }
  assert.deepEqual(drawnOn('beforeDepthOfField'), [1, [`${PARTICLE_DRAW_PASS} additive state 0`]])
  assert.deepEqual(drawnOn('afterDepthOfField'), [
    1,
    [`${PARTICLE_DRAW_PASS} premultiplied state 0`],
  ])
})

test('WebGPU: the routed draw is asked off the frame, and the image that routes finds it compiled', async () => {
  const gpu = gatedDevice(),
    pools = scene()
  const draw = createWebgpuParticleDraw(
    gpu.device,
    kept,
    (e) => assert.fail(`${e}`),
    emptyBuffer(gpu.device),
  )
  await gpu.land()
  const routedMade = () =>
    gpu.renderPipelines.filter(({ fragment }) => fragment!.entryPoint === 'fsRouted')
  assert.deepEqual(routedMade(), [], 'no image routed a pool: none made')
  draw.askRouted(pools)
  assert.equal(pipelinesCompiling(gpu.device), true, "the session's first image waits for them")
  await gpu.land()
  assert.equal(pipelinesCompiling(gpu.device), false)
  const filter = { attachments: () => [], maskGroup: {} } as never
  const { encoder, log } = renderRecorder()
  assert.equal(draw.draw(pools, { ...frame(encoder), filter }), 2)
  assert.equal(log().length, 3, 'one pass, two routed draws')
  assert.equal(routedMade().length, 2, 'one per blend')
  assert.equal(gpu.compiled.sync, 0, 'compiled off the frame')
})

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
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  draw.askRouted(pools)
  assert.equal(pipelinesCompiling(gpu.device), false, "the entry's ask holds no frame")
  const filter = { attachments: () => [], maskGroup: {} } as never
  const routed = () => draw.draw(pools, { ...frame(renderRecorder().encoder), filter, gate })
  assert.equal(routed(), 0, 'compiling: its pools left out of the image')
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for it')
  const read = swapsSettled(gpu.device)
  assert.ok(read, "a page's read waits for it")
  await gpu.land()
  await read
  assert.deepEqual(
    told,
    [CAUSE.programLanded, CAUSE.programLanded],
    'the landing of each blend drawn draws the view again, once',
  )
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

test("WebGPU: the step is made at the frame's entry on the particles' code the frame waited for (#1353), its draw cutting at the plane the way the session's switch says", async () => {
  const [smoke] = scene(),
    main = {},
    gpu: { particles?: object } = {},
    rt = {
      context: { particles: [] },
      gpu,
      run: {},
      views: { main },
      setup: { clipping: 'pixel' },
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
  const made = gpu.particles as ReturnType<typeof createWebgpuParticles>,
    encoder = kit.device.createCommandEncoder()
  await tick()
  smoke.advance(0.01)
  made.run([smoke], encoder)
  made.draw([smoke], frame(encoder))
  await tick()
  await tick()
  const draws = kit.renderPipelines.map(
    ({ vertex }) => (vertex.module as unknown as { code: string }).code,
  )
  assert.ok(draws.length > 0 && draws.every((code) => code.includes('particleClipped')))
})
