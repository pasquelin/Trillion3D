// The played engine's word on its joins (`worldSettles.ts`, #1710), on a world of the engine itself
// over the mock device, its frames driven by the bench: it settles while they go on, and a
// deterministic play's loading ends at the same image however long the machine compiles.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import {
  STEP_MS,
  pageWorld,
  quietPage,
} from '../../../packages/sdk-browser/src/session/world/drawingWorld.fixture.ts'
import { countDeviceAnswers } from '../machine/deviceAnswers.ts'
import { createClock, runFrames, settleLoading, type FrameRig } from './frames.ts'
import { idleGpu } from './idleGpu.fixture.ts'
import type { Programs } from './programWait.ts'
import { worldSettles } from './worldSettles.ts'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

type Asks = Record<string, (descriptor: unknown) => Promise<unknown>>

/** A deterministic play's rig on a world of the engine holding a box, each program asked aside
 *  answered `compileMs` later; the images it drew. */
async function engineRig(t: TestContext, compileMs: number) {
  const env = process.env.BENCH_FIXED_STEP_MS
  process.env.BENCH_FIXED_STEP_MS = String(STEP_MS)
  const scope = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
  const waiting: ((time: number) => void)[] = []
  const page = quietPage(t)
  const device = page.device as unknown as Asks
  for (const make of ['createRenderPipeline', 'createComputePipeline']) {
    const compile = device[make]
    device[`${make}Async`] = async (descriptor) => {
      await new Promise((done) => setTimeout(done, compileMs))
      return compile.call(device, descriptor)
    }
  }
  const answers = countDeviceAnswers({ GPUDevice: { prototype: device } } as never)
  const world = pageWorld(page, { fixedTimeStep: STEP_MS })
  t.after(() => {
    world.dispose()
    delete scope.requestAnimationFrame
    delete scope.cancelAnimationFrame
    if (env === undefined) delete process.env.BENCH_FIXED_STEP_MS
    else process.env.BENCH_FIXED_STEP_MS = env
  })
  const add = (x: number, surface = material.meshStandard()) => {
    const mesh = object.mesh(geometry.box(1, 1, 1), surface)
    mesh.position.set(x, 0, 0)
    world.scene.add(mesh)
  }
  add(0)
  const drawn = { images: 0 }
  world.onFrame(() => void drawn.images++)
  const frame = (time: number) => {
    world.render()
    for (const callback of waiting.splice(0)) callback(time)
  }
  await world.awaitPages()
  scope.requestAnimationFrame = (callback: (time: number) => void) => waiting.push(callback)
  scope.cancelAnimationFrame = () => {}
  const settles = await worldSettles(ROOT, world)
  assert.ok(settles, 'the engine says when its joins are through')
  const gpu = { ...idleGpu(), answers }
  const rig = { browser: { frame, canvases: [] }, gpu, world, settles } as unknown as FrameRig
  return { rig, add, drawn, programs: answers.programs as Programs, settles }
}

test('the engine’s word on its joins settles while the bench drives the frames', async (t) => {
  const { rig, add, drawn, settles } = await engineRig(t, 1)
  const clock = createClock()
  clock.frozen = true
  await runFrames(rig, clock, 4)
  add(2)
  let settled = false
  const wait = settles().then(() => (settled = true))
  for (let frame = 0; frame < 200 && !settled; frame++) await runFrames(rig, clock, 1)
  assert.ok(drawn.images > 4, 'the engine drew the frames')
  assert.ok(settled, 'settled beside the frames, nobody awaiting it in their place')
  await wait
})

/** The image of the loading an object is added at: late, so that its join says when it ends. */
const JOINS_AT = 55

/** The images of a loading, an object joining as it ends, on a machine that takes `compileMs`
 *  a program; the programs it compiled. */
async function loadingImages(t: TestContext, compileMs: number) {
  const { rig, add, drawn, programs } = await engineRig(t, compileMs)
  const clock = createClock()
  clock.frozen = true
  await runFrames(rig, clock, 4)
  const landed = programs.landed()
  const from = drawn.images
  rig.world.onFrame(() => {
    if (drawn.images === from + JOINS_AT) add(2, material.meshPhysical({ clearcoat: 1 }))
  })
  await settleLoading(rig, clock, 60_000)
  return { images: drawn.images - from, programs: programs.landed() - landed }
}

test('a deterministic play’s loading ends at the same image on a fast machine and a slow one', async (t) => {
  const seen: { images: number; programs: number }[] = []
  for (const compileMs of [0, 5, 40])
    await t.test(`${compileMs} ms a program`, async (each) => {
      seen.push(await loadingImages(each, compileMs))
    })
  assert.ok(seen[0].programs > 0, 'the object asked programs of its own')
  assert.deepEqual(seen, [seen[0], seen[0], seen[0]])
})
