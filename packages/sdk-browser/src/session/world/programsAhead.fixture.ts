// The ledger of the programs a world asks its device for, frame by frame, and the frames a page leads
// it through (`programsAhead.test.ts`, `composeAhead.test.ts`): the engine's own session over the mock
// device (`engineWorld`), its pipelines compiled off the thread, read where they are asked — the
// device's `create*PipelineAsync`, which every pipeline the engine builds goes through
// (`../../lighting/deferred/fullscreen.ts`).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { FrameMetrics, FrameVerdict } from '../../../../sdk-core/src/contracts/metrics.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import type { engineWorld } from './engineWorldCore.fixture.ts'

/**
 * The one family still asked behind the first image, by name: the surface atlas's — its kernels, the
 * capture of its imprints and the reflections' probe cache that reads the bounce's —, made by its state
 * at the first image that asks the cache and keyed by what that state holds (its atlas formats, its
 * lights' count). Each is started, never waited for: its pass is skipped until it lands. Asking them
 * ahead is a lot of its own.
 */
export const BEHIND = /^Trillion3D (surface atlas|imprint capture|reflection probe cache) /

/** The kernels that compose a moved parent's children, by name
 *  (`../../placement/compose/gpuComposeFrame.ts`, `composeKernels`). */
export const COMPOSE = /^Trillion3D compose (roots|worlds) /

/** A display frame's span. */
const FRAME_MS = 16
/** The verdicts of a frame whose image the display shows. */
const SHOWN: ReadonlySet<FrameVerdict> = new Set(['drawn', 'swapped', 'noiseFinal'])
/** Room for every storage texture the engine's passes bind on a desktop GPU. */
export const DESKTOP = { maxStorageTexturesPerShaderStage: 8 }

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** How late each compile answers, as a slow compiler's would: what prepare holds is still in flight
 *  when the rest is asked, so the order is seen. */
const ANSWER_MS = 4

/** The session's own handle on `device` (`../../gpu/core/sessionHandle.ts`), the device its compile
 *  ledger is kept on (`pipelinesCompiling`): heard as the handle is mapped to the device it shares
 *  (`sharedGpuDevice`), once the session claims it. */
function handleOf(t: TestContext, device: GPUDevice) {
  const heard: { handle?: GPUDevice } = {}
  const set = WeakMap.prototype.set
  const spy = t.mock.method(
    WeakMap.prototype,
    'set',
    function (this: WeakMap<object, unknown>, key: object, value: unknown) {
      if (value === device && key !== device) {
        heard.handle = key as GPUDevice
        spy.mock.restore()
      }
      return set.call(this, key, value)
    },
  )
  return heard
}

/** A program asked of the device: the frame it was asked in (-1 before the first), its name — its
 *  label, else its module's, and its entry point —, and whether a compile the frames wait for was
 *  in flight on the session's handle as it was asked. */
type AskedProgram = { frame: number; name: string; held: boolean }

/** Every pipeline `device` compiles off the thread, by the frame it was asked in (`at.frame`), each
 *  answering `ANSWER_MS` late — or once `answer` settles, where it gives one for the program's name:
 *  a compile held back. */
export function ledgerOf(
  t: TestContext,
  device: GPUDevice,
  answer: (name: string) => Promise<unknown> | undefined = () => undefined,
) {
  const asked: AskedProgram[] = []
  const at = { frame: -1 }
  const session = handleOf(t, device)
  const creates = device as unknown as Record<string, (descriptor: never) => unknown>
  for (const kind of ['createComputePipelineAsync', 'createRenderPipelineAsync']) {
    const create = creates[kind].bind(device)
    creates[kind] = (descriptor: never) => {
      const { label, compute, fragment, vertex } = descriptor as GPUComputePipelineDescriptor &
        GPURenderPipelineDescriptor
      const stage = compute ?? fragment ?? vertex
      // The resolve classes the imprints' capture shades with (`ShadeClasses.imprints`), named apart: asked
      // ahead, they are not of the cache's own family (`BEHIND`).
      const capture = compute?.constants?.IMPRINT_VIEWS ? 'imprint classes ' : ''
      const name = `${capture}${label || stage?.module.label || '?'} ${stage?.entryPoint ?? ''}`
      asked.push({ frame: at.frame, name, held: pipelinesCompiling(session.handle) })
      const landed = answer(name) ?? pause(ANSWER_MS)
      return Promise.resolve(create(descriptor)).then((made) => landed.then(() => made))
    }
  }
  return { asked, at }
}

type World = ReturnType<typeof engineWorld>

/** The frames of `world` as its page leads them, counted in `at` (`ledgerOf`): each made after its
 *  `change`, its image read — whether the display shows it (`read.shown`), the first shown once
 *  `drawn` holds (`read.first`, -1 before it), each one held on an answer (`read.held`) —, `then`
 *  called once it is drawn, before the gap that holds the work it asked. */
export function ledFrames(world: World, at: { frame: number }, drawn: () => boolean) {
  const read = { first: -1, held: [] as number[], shown: false }
  const frame = async (change: () => void = () => {}, then: () => void = () => {}) => {
    change()
    assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
    at.frame++
    const metrics = world.runtime.render() as FrameMetrics | null
    read.shown = !!metrics && SHOWN.has(metrics.frameVerdict ?? 'drawn')
    if (read.first < 0 && read.shown && drawn()) read.first = at.frame
    else if (metrics?.frameVerdict === 'heldOnAnswer') read.held.push(at.frame)
    then()
    await Promise.all([pause(FRAME_MS), world.runtime.settled()])
  }
  return { read, frame }
}
