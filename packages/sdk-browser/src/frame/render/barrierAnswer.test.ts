// A page's read waits for the programs its scene asks that an interactive frame is drawn without: a light that changes the translucent
// layers' key after the first image — a rectangle here — swaps their program in, no frame held (`compiledOrSwapped`); a capture of one
// image asked right after is drawn again once it lands (`barrierAnswer`, `swapsSettled`), never read with the layers lit as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { camera, quadScene } from '../backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from '../prepare/prepare.ts'
import { directLightResources } from '../prepare/contractLight.ts'
import { renderWebgpuPages } from './render.ts'
import { flushWebgpuPages } from './flush.ts'
import { captureColorView } from '../io/colorCapture.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { barrierAnswer, skyCubeOwed } from './barrierAnswer.ts'
import { NEXT_IMAGE } from '../../lighting/deferred/compileLedger.ts'
import {
  advanceCapture,
  cubesAwaited,
  newCaptureState,
  oweCubes,
  type CubeBarrier,
} from '../../modules/sky/skyLight/schedule.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A lamp the scene opens lit by: the layers' first program leaves the rectangle code out. */
const LAMP: SceneLight = {
  id: 'lamp',
  kind: 'point',
  position: [0, 0, 2],
  color: [1, 1, 1],
  intensity: 5,
  range: 10,
  castsShadow: false,
}
/** A rectangle added after the first image: the layers' key asks the rectangle code. */
const PANEL: SceneLight = {
  ...LAMP,
  id: 'panel',
  kind: 'rect',
  direction: [0, 0, -1],
  right: [1, 0, 0],
  size: [1, 1],
}

/** The blend-only quad, one translucent layer, opened lit by `LAMP` on a device with the async compiles a browser's has, its first
 *  image shown. */
async function litPane() {
  installGpuGlobals()
  const gpu = fakeDevice({ ...BACKEND, asyncPipelines: true })
  const scene = quadScene()
  scene.metadata.primitives[0].pass = 'clustered-blend'
  scene.material.transparent = true
  scene.material.opacity = 0.5
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...scene,
    gpuDevice: gpu.device,
    maxResidentPages: 2,
    viewport: [32, 32],
  })
  rt.lights.store.add(LAMP)
  await prepareWebgpuBackend(rt, gpu.device)
  for (let i = 0; i < 2; i++) {
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt)
  }
  return { rt, gpu }
}

test('a capture of one image right after a rectangle light is added reads the layers lit by the program that shades it', async () => {
  const { rt, gpu } = await litPane()
  const programs = rt.vis.blendPipelines!
  assert.equal(rt.blendState.blendGpu.length, 1, 'one translucent layer')
  const inPlace = programs.lit(directLightResources(rt), rt.blendState.lobed)
  // The rectangle's program compiles held apart until the test lets it land, as a slower compile would.
  let release = () => {}
  const apart = new Promise<void>((done) => (release = done))
  const build = gpu.device.createRenderPipelineAsync.bind(gpu.device)
  gpu.device.createRenderPipelineAsync = async (descriptor) => {
    const label = String(descriptor.fragment?.module.label ?? descriptor.vertex.module.label)
    if (label.startsWith('BLEND_') && !label.includes('RECTLESS')) await apart
    return build(descriptor)
  }
  // The program the capture's last image lit the layers with.
  const seen = { lit: undefined as unknown }
  const lit = programs.lit
  programs.lit = (key, lobed, gate) => {
    const drawn = lit(key, lobed, gate)
    if (rt.capture.capturing) seen.lit = drawn
    return drawn
  }
  Object.assign(rt.context, { cutViewCaptureDelay: 1 })
  rt.lights.store.add(PANEL)
  let ended = false
  const capturing = captureColorView(rt, camera(), { width: 16, height: 16 }).then(
    () => void (ended = true),
  )
  for (let turn = 0; turn < 100 && !ended; turn++) await new Promise((next) => setImmediate(next))
  assert.equal(ended, false, 'the read waits for the program the rectangle asks')
  release()
  await capturing
  assert.notEqual(seen.lit, inPlace, 'the image read is lit by the rectangle’s program')
  assert.equal(seen.lit, programs.lit(directLightResources(rt), rt.blendState.lobed))
})

/** A capture sliced as the defaults slice it: a cube in 16 frames, swapped in at the 17th. */
const SLICED = { timeSlice: true, facesPerFrame: 2, mips: 8 }
/** The most images a barrier is let draw here: one that chases what moves after it never ends. */
const BOUND = 200

/** A runtime whose sky light's capture answers a barrier from `state` (`cubesAwaited`), its view the
 *  one that makes the capture, its camera, device and sky as `run` and `views` say. */
function skyBarrier(state: ReturnType<typeof newCaptureState>) {
  const main = {}
  const views = { main, active: main as object }
  const run = {
    diagnostic: 'beauty',
    lastCamera: undefined as object | undefined,
    lost: true,
  }
  const rt = {
    views,
    capture: { capturing: false },
    gpu: {},
    context: {},
    run,
    skyLight: {
      capture: { awaited: (barrier: CubeBarrier) => cubesAwaited(state, true, barrier) },
    },
  } as unknown as WebgpuPagesRuntime
  return { rt, run, views }
}

// The sky light's capture is asked last by a barrier (`skyCubeOwed`): its first answer notes the
// moves the barrier waits for in the target it holds (`cubesAwaited`). A barrier ended on a lost
// device or with no camera asks it nothing, so notes nothing.
test('a barrier on the sky light ended by a lost device or no camera notes no target', () => {
  const state = newCaptureState()
  // A move counted: the ready cube was begun before it.
  state.changes = 1
  const { rt, run } = skyBarrier(state)
  const barrier: CubeBarrier = new Map()
  run.lastCamera = {}
  assert.equal(skyCubeOwed(rt, barrier), undefined, 'a lost device ends it')
  assert.equal(barrier.get(state), undefined, 'nothing noted')
  run.lost = false
  run.lastCamera = undefined
  assert.equal(skyCubeOwed(rt, barrier), undefined, 'no camera ends it')
  assert.equal(barrier.get(state), undefined, 'nothing noted')
  run.lastCamera = {}
  assert.equal(skyCubeOwed(rt, barrier), NEXT_IMAGE, 'a barrier that waits on the cube')
  assert.equal(barrier.get(state), 1, 'notes the moves counted at its first answer')
})

// A page's flush noted a sun's move, then ended through a guard before the capture's answer — the
// view switched away from the one that makes the capture — with the cube that holds the move not
// ready. Back on that view the sun moves again and the page reads. Before, the count the first
// barrier noted stayed: the read ended at once on a cube without the last sun.
test('a barrier ended through a guard after noting leaves the next read waiting for the cube that holds the later change', () => {
  const state = newCaptureState()
  state.changes = 1
  const { rt, run, views } = skyBarrier(state)
  run.lost = false
  run.lastCamera = {}
  const first: CubeBarrier = new Map()
  assert.equal(skyCubeOwed(rt, first), NEXT_IMAGE, 'the first read waits on the cube')
  assert.equal(first.get(state), 1, 'the move counted then noted')
  views.active = {}
  assert.equal(skyCubeOwed(rt, first), undefined, 'ended by the guard, its count left noted')
  // The view at rest made the cube that holds the first move ready; then the sun moved again.
  state.stamps[state.ready] = 1
  state.changes = 2
  views.active = views.main
  const next: CubeBarrier = new Map()
  assert.equal(
    skyCubeOwed(rt, next),
    NEXT_IMAGE,
    'the next read waits for the cube of the later move',
  )
  assert.equal(next.get(state), 2, 'its own count noted')
  state.stamps[state.ready] = 2
  assert.equal(skyCubeOwed(rt, next), undefined, 'ended on the cube that holds it')
})

// Two flushes under way at once — a page's wait for its pages and the lifecycle's flush, neither
// waiting for the other — under a sun the page moves at every image: their loops ask the sky light's
// capture in turn, each with the target it holds. Before, each answer of the other barrier
// noted the moves counted then again: the cube the next answer waited for was always one begun
// later, and neither flush ended.
test('two flushes under way at once under a sky moved at every image both end', () => {
  const state = newCaptureState()
  // A sliced capture past its first whole frames.
  for (let frame = 0; frame < 2; frame++) advanceCapture(state, SLICED)
  // The sun moved before both began: the ready cube does not hold it.
  oweCubes(state, 'change')
  const { rt, run } = skyBarrier(state)
  run.lost = false
  run.lastCamera = {}
  const open = new Set<CubeBarrier>([new Map(), new Map()])
  let images = 0
  for (; open.size > 0 && images < BOUND; images++) {
    // Each flush asks before its image; one answered nothing has ended.
    for (const barrier of [...open]) if (!skyCubeOwed(rt, barrier)) open.delete(barrier)
    if (open.size === 0) break
    // The image: the sun moved, the capture stepped.
    oweCubes(state, 'change')
    advanceCapture(state, SLICED)
  }
  assert.equal(open.size, 0, `both flushes ended: ${images} images`)
  assert.ok(images <= 2 * 17, `within the cubes of the newest one's first answer: ${images} images`)
})

// A barrier says whether it waits on the sky light's cubes: a flush by the target it holds, a
// capture's read by its name, its view never making the capture. Before, the target was optional: a
// caller that left it out skipped the sky's wait unsaid. Checked by the type check.
test('a barrier names its wait on the sky: a flush its target, a capture its read', () => {
  const unsaid = (rt: WebgpuPagesRuntime) =>
    // @ts-expect-error -- a barrier that names no wait on the sky
    barrierAnswer(rt)
  assert.equal(typeof unsaid, 'function', 'never called: the type check is the test')
})
