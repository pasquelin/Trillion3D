// The engine's one way to a pipeline: compiled off the thread (`buildRenderPipeline`,
// `buildComputePipeline`), once a device whichever session asks it
// (`../../gpu/core/pipelineCache.ts`), and, for one a frame binds, prepared before any frame needs
// it (`preparedPipeline`, `preparedComputePipeline`, by key in
// `../../gpu/core/preparedPipelines.ts`): asked at preparation or when what needs it enters the
// scene (`PreparedPipeline.ask`), it is waited for there — the frame is held on it
// (`pipelinesCompiling`, `../../frame/loop/deviceAnswer.ts`) — and a frame finds it compiled; one
// only started (`started`) holds no frame, nor prepare's end: it compiles on behind the first
// images, its pass drawn once it landed. The deferred lighting and composition, the temporal
// resolve, the distortion and the blend stages build theirs here too; compute stages by entry point
// are built on it in `../../gpu/core/computeStages.ts`. The compiles in flight are held in
// `compileLedger.ts`.

import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { isPipelineError, madeChecked } from '../../gpu/core/errorScope.ts'
import { backoffMs } from '../../gpu/core/backoff.ts'
import { deviceLost } from '../../gpu/core/deviceOwners.ts'
import { cachedBuild } from '../../gpu/core/pipelineCache.ts'
import { sharedGpuDevice } from '../../gpu/core/sessionHandle.ts'
import {
  pipelineLabel,
  programSwapped,
  refuse,
  retryAfter,
  retryLanded,
  track,
  type LandingGate,
} from './compileLedger.ts'
import { FULLSCREEN_ENTRY } from '../../gpu/shader/fullscreenTriangle.ts'

/** Whether a refusal of a compile is final: a lost device is (`deviceLost`, checked where it is read); of the rest only what may pass is tried again — a pipeline the device failed to make for no fault of its own (`GPUPipelineError` that is not `validation`: the error scope reports it `internal`, `madeChecked`) and a `DOMException` (a scope popped out of turn, a device lost mid-compile, memory short). A validation refusal (the shader, entry point, layout or limits: the same answer each time), a creation the device cannot start (a missing feature: `TypeError`) and any other class (a `ReferenceError`, a `RangeError`, a plain `Error`: a programming bug) are refused for good, whether the creation rejects or throws at the call (a call inside an async function turns a throw into a rejection). A refusal said under the engine's own name is read by its `cause`, the device's own (`rasterPipelinesOver`). */
function refusedForGood(error: unknown): boolean {
  if (isPipelineError(error)) return error.reason === 'validation'
  if (error instanceof DOMException) return false
  return error instanceof Error && error.cause !== undefined ? refusedForGood(error.cause) : true
}

/** Whether `device`'s refusal `error` is never tried again: refused for good (`refusedForGood`), or
 *  its device lost. One rule for every compile that retries. */
export const refusedFinal = (error: unknown, device: GPUDevice) =>
  refusedForGood(error) || deviceLost(device)

/**
 * THE ENGINE'S ONE RETRY OF A REFUSAL THAT MAY PASS (`refusedFinal` false): the refusals in a row
 * counted, the next try called once the backoff's wait is over (`backoffMs`, longer at each one),
 * by its own timer off the frame (`retryAfter`) — never at a frame. A refused compile (`Prepared`)
 * and the rasters' rebuild (`../../frame/prepare/lateGraphs.ts`) are tried again by it.
 */
export class RetryRow {
  #refusals = 0
  /** One more refusal in a row: `retry` called once its wait is over, `lost` in its place where
   *  `retry` was collected meanwhile (`retryAfter`). Whether it is the row's first: the one said. */
  refused(retry: () => void, lost: () => void) {
    retryAfter(retry, backoffMs(++this.#refusals), lost)
    return this.#refusals === 1
  }
  /** A try landed: the next refusal starts a row, its wait the shortest again. */
  landed() {
    this.#refusals = 0
  }
}

/** Builds a pipeline of `descriptor` — the one its device made already, or the build in flight, whichever session asked it
 *  (`cachedBuild`), kept for `owner` where one is named —, asynchronously by `later`, the device's method, when the device offers
 *  it; else at the call by `now`, on a scope of its own (`madeChecked`), a refusal of the device rejecting the promise. */
const buildPipeline = <D extends object, P>(
  device: GPUDevice,
  descriptor: D,
  later: ((descriptor: D) => Promise<P>) | undefined,
  now: (descriptor: D) => P,
  owner?: object,
) =>
  cachedBuild(
    sharedGpuDevice(device),
    descriptor,
    () =>
      later
        ? later.call(device, descriptor)
        : madeChecked(
            device,
            () => now.call(device, descriptor),
            (pipeline) => Promise.resolve(pipeline),
          ),
    owner,
  )

/** Builds a render pipeline (`buildPipeline`). */
export const buildRenderPipeline = (
  device: GPUDevice,
  descriptor: GPURenderPipelineDescriptor,
  owner?: object,
) =>
  buildPipeline(
    device,
    descriptor,
    device.createRenderPipelineAsync,
    device.createRenderPipeline,
    owner,
  )

/** Builds a compute pipeline (`buildPipeline`). */
export const buildComputePipeline = (
  device: GPUDevice,
  descriptor: GPUComputePipelineDescriptor,
  owner?: object,
) =>
  buildPipeline(
    device,
    descriptor,
    device.createComputePipelineAsync,
    device.createComputePipeline,
    owner,
  )

/** A pipeline compiled off the frame, once. */
export type PreparedPipeline<P> = {
  /** Compiles it off the thread, once — nothing once it is made, the compile in flight when one
   *  is; a refused compile is asked again by the next call. */
  prepare(): Promise<void>
  /** Compiles it off the thread, once, the frames of its device waiting for it
   *  (`pipelinesCompiling`) — one `prepare` already started included: what needs it entered the
   *  scene, the next frame binds it. A refused compile is not waited for: it is tried again, no frame held, once its wait is over. */
  ask(): PreparedPipeline<P>
  /** Compiles it off the thread once, no frame waiting for it (a candidate compiled ahead of the pass that will bind it): nothing once it is made or in flight; a refused compile is tried again once its wait is over, by its timer (`retryAfter`) while the pipeline is still referenced. */
  start(): PreparedPipeline<P>
  /** Whether it is compiled: a pure read, it starts nothing. */
  readonly ready: boolean
  /** Whether its compile is in flight: neither compiled nor refused. */
  readonly pending: boolean
  /** Whether its compile was refused and it has not landed since: a retry may be in flight or waiting (`unavailable` says there is none). */
  readonly refused: boolean
  /** Whether the device refused its compile for good (`refusedForGood`): it will never be compiled. */
  readonly unavailable: boolean
  /** Whether its compile ended: compiled, or refused (a retry may land it later) — what a part that
   *  waits for its programs before it shows reads, drawing without a refused one meanwhile. */
  readonly ended: boolean
  /** The compiled pipeline, none while it compiles: a use before it landed never compiles it on the
   *  frame — one that nothing prepared nor asked is asked now (the frames wait for it), a refused
   *  one left to its retry timer —, and the draw that binds it
   *  is skipped meanwhile. A step that writes what a later one reads is not skipped alone: its
   *  chain is swapped in whole (`listSwapped`). */
  get(): P | undefined
}

/** What settles a retry nobody names any more (`retryAfter`): the refusal it waited out. Made apart from the pipeline's scope, so as to hold neither it nor its state. */
const refusedWith = (wait: ReturnType<typeof createDeferred<void>>, error: unknown) => () =>
  wait.reject(error)

/**
 * A pipeline compiled off the frame, once (`PreparedPipeline`). A class: its state in its fields,
 * its reads on its prototype — an object literal holding a getter is a dictionary, every read of it
 * a lookup by name —, its calls bound to it as they were.
 */
class Prepared<D, P> implements PreparedPipeline<P> {
  #made: P | undefined
  #compiling: Promise<void> | undefined
  #refused = false
  readonly #row = new RetryRow()
  #final = false
  #refusal: unknown
  /** Whether a refusal that is not final is still within its wait (its retry is scheduled, `retryAfter`; the wait is the backoff's, `backoffMs`); no compile starts meanwhile. */
  #waiting = false
  /** What a `prepare` asked within the wait of a refused compile holds: the settling of the retry that is scheduled, made with the refusal. It is not followed in the ledger: preparation goes on with the stand-in meanwhile (`pipelinesSettled`), only the caller waits. */
  #retryWait: ReturnType<typeof createDeferred<void>> | undefined
  readonly #device: GPUDevice
  readonly #descriptor: D
  readonly #build: (d: D) => Promise<P>
  readonly #label: string
  constructor(device: GPUDevice, descriptor: D, build: (d: D) => Promise<P>) {
    this.#device = device
    this.#descriptor = descriptor
    this.#build = build
    this.#label = pipelineLabel(descriptor as object)
  }
  /** Whether the compile is refused for good: by its error, or because its device was lost (read at each use, as the loss may be heard after the refusal). */
  #isFinal = () =>
    (this.#final ||= this.#refused && this.#made === undefined && deviceLost(this.#device))
  /** A refused compile tried again off the thread, no frame waiting for it, once its wait is over; never one the device refused for good. Called by the retry's timer: reading `ready` starts nothing. */
  #retryRefused = () => {
    this.#waiting = false
    if (!this.#refused || this.#compiling || this.#made !== undefined) return
    if (this.#isFinal()) {
      this.#retryWait?.reject(this.#refusal)
      this.#retryWait = undefined
    } else this.prepare().catch(() => undefined)
  }
  // One compile in flight, every asker sharing it; a build that throws at once — a device
  // without the stage — is a compile refused like a rejected one (`refusedForGood`).
  prepare = (): Promise<void> => {
    if (this.#made !== undefined) return Promise.resolve()
    // Refused for good: no build, the refusal again. Within the wait of a refusal that may pass: no build either, and no stale refusal — the asker waits for the retry scheduled by the timer, which lands or is refused anew.
    if (this.#isFinal()) return Promise.reject(this.#refusal)
    if (!this.#compiling && this.#waiting) {
      // Not held, nor followed in the ledger: the frames wait for no retry, and preparation does not wait for it; the caller does.
      return this.#retryWait!.promise
    }
    if (!this.#compiling) {
      const device = this.#device
      let building: Promise<P>
      try {
        building = this.#build(this.#descriptor)
      } catch (error) {
        building = Promise.reject(error)
      }
      this.#compiling = building.then(
        (built) => {
          this.#made ??= built
          // A pipeline that landed after a refusal: the view lent a stand-in meanwhile and may be at rest.
          if (this.#refused) retryLanded(device)
        },
        (error: unknown) => {
          this.#compiling = undefined
          // Said once: a retry that is refused again is the same refusal.
          if (!this.#refused) refuse(device, this.#label)
          this.#refused = true
          this.#refusal = error
          if (refusedFinal(error, device)) this.#final = true
          else {
            this.#waiting = true
            const wait = (this.#retryWait = createDeferred<void>())
            // The asker handles it; a settling nobody holds is no unhandled rejection.
            wait.promise.catch(() => undefined)
            this.#row.refused(this.#retryRefused, refusedWith(wait, error))
          }
          throw error
        },
      )
      track(device, this.#compiling, false, this.#label)
      if (this.#retryWait) {
        this.#compiling.then(this.#retryWait.resolve, this.#retryWait.reject)
        this.#retryWait = undefined
      }
    }
    return this.#compiling
  }
  start = (): PreparedPipeline<P> => {
    if (this.#made === undefined && this.#compiling === undefined && !this.#refused)
      this.prepare().catch(() => undefined)
    return this
  }
  ask = (): PreparedPipeline<P> => {
    if (this.#made === undefined && !this.#refused)
      track(this.#device, this.prepare(), true, this.#label)
    return this
  }
  get ready() {
    return this.#made !== undefined
  }
  get pending() {
    return this.#made === undefined && this.#compiling !== undefined
  }
  get refused() {
    return this.#refused && this.#made === undefined
  }
  get unavailable() {
    return this.#isFinal()
  }
  get ended() {
    return this.#made !== undefined || this.#refused
  }
  get = (): P | undefined => {
    if (this.#made !== undefined) return this.#made
    this.ask()
  }
}

const prepared = <D, P>(
  device: GPUDevice,
  descriptor: D,
  build: (d: D) => Promise<P>,
): PreparedPipeline<P> => new Prepared(device, descriptor, build)

/** A render pipeline prepared off the frame (`prepared`), kept by its device for `owner` where
 *  one is named (`releasePipelines`). */
export const preparedPipeline = (
  device: GPUDevice,
  descriptor: GPURenderPipelineDescriptor,
  owner?: object,
) => prepared(device, descriptor, (d) => buildRenderPipeline(device, d, owner))

/** A fullscreen pipeline (`fullscreenDescriptor`) prepared off the frame, asked first where `asked` says so (the frames wait for it),
 *  its compile started now and a refusal told to `failed`. */
export function startedFullscreenPipeline(
  device: GPUDevice,
  module: GPUShaderModule,
  bind: GPUBindGroupLayout | readonly GPUBindGroupLayout[],
  entryPoint: string,
  targets: GPUColorTargetState[],
  label: string,
  failed: (error: unknown) => void,
  asked = false,
) {
  const made = preparedPipeline(
    device,
    fullscreenDescriptor(device, module, bind, entryPoint, targets, label),
  )
  if (asked) made.ask()
  made.prepare().catch(failed)
  return made
}

/** A render pipeline prepared off the frame (`prepared`) whose descriptor is made at its first
 *  compile (`make`) — a module nothing draws with yet is never made —, named `label` meanwhile,
 *  kept by its device for `owner` where one is named (`releasePipelines`). */
export const preparedLazyPipeline = (
  device: GPUDevice,
  label: string,
  make: () => GPURenderPipelineDescriptor,
  owner?: object,
) => prepared(device, { label, make }, (lazy) => buildRenderPipeline(device, lazy.make(), owner))

/** A compute pipeline prepared off the frame (`prepared`), kept by its device for `owner` where
 *  one is named (`releasePipelines`). */
export const preparedComputePipeline = (
  device: GPUDevice,
  descriptor: GPUComputePipelineDescriptor,
  owner?: object,
) => prepared(device, descriptor, (d) => buildComputePipeline(device, d, owner))

/**
 * Whether every pipeline of a chain a caller holds from image to image is compiled, each missing one swapped in (`programSwapped`):
 * asked for the session's first image, which waits for it; started after it, no frame held — a chain whose steps write what the next
 * read runs none of them while one is missing, and leaves its outputs, history and flags as the last image left them —, a page's read
 * waiting for it (`swapsSettled`) and its landing telling `gate`, so a view at rest is drawn again with it. Every one followed, whatever
 * the others answer; a compiled chain is only read. Nothing allocated: a caller with no list held asks each stage in turn
 * (`stageSwapped`).
 */
export function listSwapped(
  device: GPUDevice,
  chain: readonly (PreparedPipeline<unknown> | undefined)[],
  gate: LandingGate,
) {
  let ready = true
  for (let at = 0; at < chain.length; at++)
    if (!stageSwapped(device, chain[at], gate)) ready = false
  return ready
}

/** One stage of a chain (`listSwapped`): whether `stage` is compiled, swapped in on `device` while
 *  it is not (`programSwapped`), its landing told `gate`; an absent one counts as compiled. A caller
 *  of many with no list held ANDs them in turn (`ready = stageSwapped(…) && ready`). */
export const stageSwapped = (
  device: GPUDevice,
  stage: Parameters<typeof programSwapped>[1] | undefined,
  gate: LandingGate,
) => !stage || programSwapped(device, stage, gate)

/** Whether every pipeline of a chain is compiled, each started now where it was not (`PreparedPipeline.start`) and none asked: no frame waits for it. The chain a pass will bind later, compiled ahead of it. */
export function chainCompiled(...chain: readonly (PreparedPipeline<unknown> | undefined)[]) {
  return stagesCompiled(chain)
}

/** `chainCompiled` over a chain a caller holds from image to image: nothing allocated. */
function stagesCompiled(chain: readonly (PreparedPipeline<unknown> | undefined)[]) {
  let ready = true
  for (let at = 0; at < chain.length; at++)
    if (chain[at] && !chain[at]!.start().ready) ready = false
  return ready
}

/** Whether no pipeline of the classes `keys` of `classes`, nor of their twins of `twins` where given
 *  (`ShadeClasses.imprints`), still compiles: each started now where it was not
 *  (`PreparedPipeline.start`), every one whatever the first answers, none asked — no frame waits on
 *  them. One the device refused counts as landed: what binds it draws without it, as a class
 *  refused is skipped (`dispatchClasses`). What a wait no frame holds on reads: nothing allocated. */
export function classesLanded(
  classes: { of(key: number): Pick<PreparedPipeline<unknown>, 'start'> },
  keys: readonly number[],
  twins?: { of(key: number): Pick<PreparedPipeline<unknown>, 'start'> },
) {
  let landed = true
  for (let at = 0; at < keys.length; at++) {
    if (classes.of(keys[at]).start().pending) landed = false
    if (twins?.of(keys[at]).start().pending) landed = false
  }
  return landed
}

/** Whether the compile of any pipeline of a chain is in flight. */
export const chainPending = (...chain: readonly (PreparedPipeline<unknown> | undefined)[]) =>
  stagesPending(chain)

/** `chainPending` over a chain a caller holds from image to image: nothing allocated. */
export function stagesPending(chain: readonly (PreparedPipeline<unknown> | undefined)[]) {
  for (let at = 0; at < chain.length; at++) if (chain[at]?.pending) return true
  return false
}

/** A stage as a compile asked ahead reads it (`compileOf`). */
type AheadStage = Pick<PreparedPipeline<unknown>, 'ready' | 'pending' | 'refused' | 'prepare'>

/** The compile of `stage` asked off the frame; none where it is compiled, nor where it was refused
 *  and no compile of it is in flight — refused for good, or waiting for its retry, whose wait is the
 *  retry's timer's alone (`Prepared.prepare`): a list that held that wait in the ledger would keep a
 *  page's read (`swapsSettled`), or the first image, waiting it out. The frame that first needs the
 *  stage asks it again. */
export const compileOf = (stage: AheadStage) =>
  stage.ready || (stage.refused && !stage.pending)
    ? undefined
    : stage.prepare().then(() => undefined)

/** The compiles of the stages of `stages` not compiled yet (`compileOf`), none where every one is:
 *  a compiled stage's ask lands at once, so a list that held it would count a landing for a set
 *  whose new programs were all refused (`swapsLanded`). */
export function compilesOf(stages: readonly AheadStage[]) {
  const compiles: Promise<undefined>[] = []
  for (const stage of stages) {
    const compile = compileOf(stage)
    if (compile) compiles.push(compile)
  }
  return compiles.length ? compiles : undefined
}

/** `pipeline`, its compile started now off the thread with nothing awaiting it — neither a frame
 *  nor prepare's end (`pipelinesSettled` of the held alone) —; a use before it lands asks it
 *  (`PreparedPipeline.get`). */
export const started = <P>(pipeline: PreparedPipeline<P>) => pipeline.start()

type LayoutNode = { next: WeakMap<GPUBindGroupLayout, LayoutNode>; layout?: GPUPipelineLayout }
const layoutRoots = new WeakMap<GPUDevice, LayoutNode>()
/** The pipeline layout of the bind group layouts `bind`, group by group: made once for a list,
 *  shared by every pipeline on it, named `label` where its first asker names it. */
export function pipelineLayoutOf(
  device: GPUDevice,
  bind: readonly GPUBindGroupLayout[],
  label?: string,
) {
  let node: LayoutNode = layoutRoots.get(device) ?? { next: new WeakMap() }
  layoutRoots.set(device, node)
  for (const group of bind) {
    const child: LayoutNode = node.next.get(group) ?? { next: new WeakMap() }
    node.next.set(group, child)
    node = child
  }
  return (node.layout ??= device.createPipelineLayout({
    ...(label ? { label } : {}),
    bindGroupLayouts: [...bind],
  }))
}

/** Triangles drawn whichever way they face: a pass whose quads or ribbons face either way. */
export const UNCULLED_TRIANGLES: GPUPrimitiveState = { topology: 'triangle-list', cullMode: 'none' }

/** The descriptor of a fullscreen-triangle pipeline on one bind group layout, one per group, or the
 *  layout its program declares (`'auto'`), at the targets given, named `label` when it is, its fragment
 *  program's override `constants` set when they are: the one every fullscreen pass is described by. */
export function fullscreenDescriptor(
  device: GPUDevice,
  module: GPUShaderModule,
  bind: GPUBindGroupLayout | readonly GPUBindGroupLayout[] | 'auto',
  entryPoint: string,
  targets: GPUColorTargetState[],
  label?: string,
  constants?: Record<string, number>,
): GPURenderPipelineDescriptor {
  return {
    ...(label !== undefined && { label }),
    layout: bind === 'auto' ? bind : pipelineLayoutOf(device, [bind].flat()),
    vertex: { module, entryPoint: FULLSCREEN_ENTRY },
    fragment: { module, entryPoint, targets, ...(constants && { constants }) },
    primitive: { topology: 'triangle-list' },
  }
}

/** The fullscreen pipeline (`fullscreenDescriptor`) of the fragment stage `entryPoint` of `code`, its module and pipeline named `label`,
 *  prepared off the frame (`preparedPipeline`): the pass's owner asks or starts it. */
export const preparedFullscreen = (
  device: GPUDevice,
  label: string,
  code: string,
  bind: GPUBindGroupLayout | readonly GPUBindGroupLayout[] | 'auto',
  entryPoint: string,
  targets: GPUColorTargetState[],
) =>
  preparedPipeline(
    device,
    fullscreenDescriptor(
      device,
      device.createShaderModule({ label, code }),
      bind,
      entryPoint,
      targets,
      label,
    ),
  )

/** A fullscreen-triangle pipeline on one bind group layout or one per group, at the targets given. */
export function makeFullscreenPipeline(
  device: GPUDevice,
  module: GPUShaderModule,
  bind: GPUBindGroupLayout | readonly GPUBindGroupLayout[],
  entryPoint: string,
  targets: GPUColorTargetState[],
) {
  return buildRenderPipeline(
    device,
    fullscreenDescriptor(device, module, bind, entryPoint, targets),
  )
}

/** Transparent black: the clear a colour attachment takes when none is given, one value for all. */
const TRANSPARENT: GPUColor = [0, 0, 0, 0]

/** The colour attachment of `view` cleared to `clearValue` and stored. */
export const clearedView = (
  view: GPUTextureView,
  clearValue: GPUColor = TRANSPARENT,
): GPURenderPassColorAttachment => ({ view, loadOp: 'clear', storeOp: 'store', clearValue })

/** A colour attachment cleared to `clearValue`, its view set at each draw. */
export const clearedAttachment = (clearValue?: GPUColor) =>
  clearedView(undefined as unknown as GPUTextureView, clearValue)

/** The colour attachment of `view` loaded and stored: what a pass draws is laid over it. */
export const loadedView = (view: GPUTextureView): GPURenderPassColorAttachment => ({
  view,
  loadOp: 'load',
  storeOp: 'store',
})

/** A colour attachment loaded and stored, its view set at each draw. */
export const loadedAttachment = () => loadedView(undefined as unknown as GPUTextureView)

/** `view` cleared to `clearValue` by an empty render pass named `label`. */
export function clearView(
  encoder: GPUCommandEncoder,
  label: string,
  view: GPUTextureView,
  clearValue?: GPUColor,
) {
  encoder.beginRenderPass({ label, colorAttachments: [clearedView(view, clearValue)] }).end()
}

/** A pass named `label` over the one colour attachment `target`. */
function oneTargetPass(label: string, target: GPURenderPassColorAttachment) {
  const descriptor = {
    label,
    colorAttachments: [target] as (GPURenderPassColorAttachment | null | undefined)[],
  } satisfies GPURenderPassDescriptor
  return { target, descriptor }
}

/** A pass's colour target named `label`, cleared to `clearValue` (else to zero) before the first draw — a fullscreen pass's writes every
 *  pixel of it; its view is set at each draw. */
export const clearedColourTarget = (label: string, clearValue?: GPUColor) =>
  oneTargetPass(label, clearedAttachment(clearValue))

/** A pass's colour target named `label`, loaded and stored: what it draws is laid over the image; its view is set at each draw. */
export const loadedColourTarget = (label: string) => oneTargetPass(label, loadedAttachment())

/** A depth-only render pass named `label`: no colour target, its depth view set at each draw, cleared to `clearValue` where one is
 *  given, else loaded, and stored. */
export function depthOnlyPass(label: string, clearValue?: number) {
  const depthStencilAttachment: GPURenderPassDepthStencilAttachment =
    clearValue === undefined
      ? { view: undefined as never, depthLoadOp: 'load', depthStoreOp: 'store' }
      : {
          view: undefined as never,
          depthClearValue: clearValue,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        }
  return { label, colorAttachments: [], depthStencilAttachment } satisfies GPURenderPassDescriptor
}
