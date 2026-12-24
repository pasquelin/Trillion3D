// What the tests of `prepareEngine` share (`prepareEngine.test.ts`, `prepareEngineLevels.test.ts`):
// a page on the mock device, granted as a page's WebGPU grants it (`navigator.gpu`), its compiles
// answering late; the programs that device compiled; a world of a box under a sun.
import type { TestContext } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND, moduleCode } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { canvasOf } from './engineWorld.fixture.ts'
import { fakePage } from './fakePage.fixture.ts'
import { createWorld } from './world.ts'
import type { WorldOptions } from './options.ts'
import './sessionCode.fixture.ts'

/** The options the preparation and the world are made with: a named preset, which runs no
 *  hardware benchmark. */
export const OPTIONS: WorldOptions = { quality: { preset: 'fine' } }

/** How late each compile answers, ms: some land while others are still asked. */
export const ANSWER_MS = 2

/** A page on the mock device: its console quiet, every fetch answered 404, its document making the
 *  canvases of the mock device, its WebGPU granting that device (`asked.devices` the grants). */
export function preparedPage(t: TestContext, adapterInfo?: Readonly<Record<string, string>>) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice({ ...BACKEND, asyncPipelines: true })
  if (adapterInfo) Object.assign(gpu.device, { adapterInfo })
  for (const kind of ['createRenderPipelineAsync', 'createComputePipelineAsync'] as const) {
    const compile = gpu.device[kind].bind(gpu.device) as (descriptor: never) => Promise<unknown>
    const late = (descriptor: never) =>
      new Promise((ms) => setTimeout(ms, ANSWER_MS)).then(() => compile(descriptor))
    Object.assign(gpu.device, { [kind]: late })
  }
  const page = fakePage(t)
  Object.assign(globalThis.document, { createElement: () => canvasOf(gpu.device) })
  const asked = { devices: 0 }
  const adapter = {
    features: new Set<string>(),
    limits: {},
    requestDevice: async () => (asked.devices++, gpu.device),
  }
  const webgpu = { wgslLanguageFeatures: { has: () => true }, requestAdapter: async () => adapter }
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: webgpu })
  t.after(() => Reflect.deleteProperty(navigator, 'gpu'))
  return { gpu, page, asked, given: () => gpu.destroyed.includes(gpu.device) }
}

/** Every program the mock device compiled, each by what it is made of — its descriptor, its label
 *  aside, each module by its code —, in the order asked. */
export const programsOf = ({ renderPipelines, computePipelines }: ReturnType<typeof fakeDevice>) =>
  [...renderPipelines, ...computePipelines].map((descriptor) =>
    JSON.stringify(descriptor, (field: string, value: unknown) =>
      field === 'label' ? undefined : field === 'module' ? moduleCode(value as never) : value,
    ),
  )

/** Settles once the preparation on `gpu` is under way: 20 programs compiled, else 10 000 turns. */
export async function underWay(gpu: ReturnType<typeof fakeDevice>) {
  for (let turn = 0; programsOf(gpu).length < 20 && turn < 10_000; turn++)
    await new Promise((next) => setTimeout(next, 1))
}

/** Settles once no compile is in flight on `device`. */
export async function compiled(device: GPUDevice) {
  for (let left = pipelinesSettled(device); left; left = pipelinesSettled(device)) await left
}

/** A world of `OPTIONS` on the engine's device, its page leading it, holding a box of the default
 *  material under a sun that casts shadows; disposed after `t` at the latest — before its page
 *  hides, by the test, so that the next test's page finds no device resting. */
export function boxWorld(t: TestContext, gpu: ReturnType<typeof fakeDevice>, options = OPTIONS) {
  const world = createWorld(canvasOf(gpu.device), { ...options, interactive: false })
  t.after(() => world.dispose())
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  world.scene.add(light.directional({ intensity: 3, position: [4, 5, 2], castShadow: true }))
  return world
}
