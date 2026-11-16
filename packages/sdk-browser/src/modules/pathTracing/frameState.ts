import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewState } from '../../frame/backend/state/viewState.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import type { PathTracingBlocks } from './blocks.ts'
import type { CloudMapRefusal } from './cloudFrame.ts'
import { pathTracingOn } from './enabled.ts'
import type { createPathTracingGroups } from './encodeGroups.ts'
import { newDenoiseState, releaseDenoise, type DenoiseState } from './encodeDenoise.ts'
import type { PathTracingGpu } from './gpuState.ts'
import { pathTracingRefused, releasePathTracingRays } from './ownRays.ts'
import { hasRayTracing } from '../../lighting/rays/sceneTrace/runtimeRays.ts'
import type { PathTracingCounters, PathTracingInputs, PathTracingRun } from './restart.ts'
import { newFrame, type PathTracingFrame, type PathTracingProgress, type PathTracingSettings } from './framePlan.ts'
import type { PathTracingRoom } from './frameAdmit.ts'
import type { DenoiseNeeds } from './denoiseGpu.ts'
import { newShownImage, type ShownImage, type TracedPlan } from './frameShown.ts'
import type { SettledImage } from './frameRun.ts'
import type { PathTracingLights } from './lightRecords.ts'
import { heldClouds, type HeldClouds } from './cloudFrame.ts'

/** What the path tracer keeps of a view between images. */
export interface PathTracingState {
  gpu?: PathTracingGpu
  gpuKey: string
  /** The key the budget refused and the room it had then: the allocation is asked again only when either moved. */
  refused?: { key: string; room: number }
  /** The clouds' map the budget refused: the run traces no clouds until the setting's side moves or the room grows past what the map asks. */
  cloudsRefused?: CloudMapRefusal
  /** The bytes the budget was asked for the tracer's resources, but for those made again in place: its volume tables and its placements (`PathTracingGpu.inPlaceBytes`). */
  bytes: number
  blocks?: PathTracingBlocks
  run?: PathTracingRun
  /** What the image knows of itself (`followRun`), written in place by each: the camera's two matrices, the sky light's uniform in a
   *  list of its own (`skyValues`). */
  readonly inputs: { -readonly [K in keyof PathTracingInputs]: PathTracingInputs[K] } & {
    readonly camera: Float64Array
    skyValues: Float64Array
  }
  counters: PathTracingCounters
  /** The lights of the run: how many (the records themselves are on the GPU). */
  lightCount: number
  /** Whether a restart's lights are still to be encoded (their grid, the view of the payload, the sky's table): an image that left before encoding them leaves them to the next that traces. */
  lightsPending: boolean
  /** Whether a restart's table of placements is still to be written: an image that left before writing it leaves it to the next that gets so far. */
  placementsPending: boolean
  /** Whether the next image still has samples to gather or a denoiser to run: a quiet view is drawn again while it does. */
  accumulating: boolean
  /** The clouds' time the run was begun at: the paths of a run all see the clouds of one instant, or the accumulation would smear them (the reference's restart holds no time and its clouds smear). */
  cloudTime?: number
  /** The image of the ping-pong that holds the latest accumulation, none before the first sample of the run. */
  latest: 0 | 1 | undefined
  groups?: ReturnType<typeof createPathTracingGroups>
  groupsDevice?: GPUDevice
  /** The class keys the hits of the scene are shaded as, and the entries of the resolve's group the shade keeps. */
  classes: ReadonlySet<number>
  /** The rounds a bounce takes after its own, as the scene's surfaces ask (`HitPlacements.passRounds`). */
  passRounds: number
  resolve?: GPUBindGroupEntry[]
  /** The denoiser's resources and history. */
  denoise: DenoiseState
  /** What each image reads, kept and written in place (`frame.ts`, `frameShown.ts`): the settings as read (`raw`) with the
   *  settings the image runs with, made again only where a value or the device's largest texture moved; the view's size; the
   *  room of the resources with what it was worked out of; the progress, the settings with the denoiser off and the plan of the
   *  image. */
  readonly settings: {
    readonly raw: Record<string, unknown>
    side: number
    effective: PathTracingSettings | undefined
    off: { from: PathTracingSettings; to: PathTracingSettings } | undefined
    needs: { from: PathTracingSettings; needs: DenoiseNeeds } | undefined
  }
  readonly size: [number, number]
  room?: { readonly of: readonly unknown[]; readonly room: PathTracingRoom }
  readonly progress: PathTracingProgress
  readonly frame: PathTracingFrame
  readonly plan: { -readonly [K in keyof Omit<TracedPlan, 'traced'>]: TracedPlan[K] }
  /** The image settled (`frame.ts`), the eye, the records written (`writeRecords`), the clouds traced and those at the run's time,
   *  and what the image draws once the lit image is (`shownImage`): the view's own, written in place by each image. */
  readonly settled: { -readonly [K in keyof SettledImage]: SettledImage[K] }
  readonly eye: [number, number, number]
  readonly records: { lights: PathTracingLights | undefined; resolve: GPUBindGroupEntry[] }
  readonly tracedClouds: HeldClouds
  readonly cloudsAt: HeldClouds
  readonly shown: ShownImage
}

/**
 * Each view's path tracer, kept under the view's own key (`viewState`) and released with it: its accumulation, its resources sized to the
 * view and its denoiser's history follow the camera and the size of the view that traced them, as the other histories do. One kept for
 * the runtime was the run of every view drawn: a view beside the main one, another camera and another size, started it over at each of
 * its images, and the main one's at each of its own — no view's samples ever reached their count, each drawn at every image for good.
 * A state let go is retired with the image that may still name it (`retire`), whoever lets it go: the view released, the tracer off,
 * its module stopped.
 */
const states = viewState<PathTracingState>((state) => {
  const { gpu, denoise } = state
  const denoised = denoise.gpu
  const device = gpu?.device ?? denoised?.device
  // Each retired whole with the bytes the budget was asked for it (`retireDisposable`), as their
  // remaking gives them back (`frameAdmit.ts`, `encodeDenoise.ts`).
  retireDisposable(
    device,
    gpu && { bytes: state.bytes + gpu.inPlaceBytes(), dispose: () => gpu.destroy() },
  )
  retireDisposable(device, denoised && { bytes: denoise.bytes, dispose: () => denoised.destroy() })
  denoise.gpu = undefined
  releaseDenoise(denoise)
})

/** The state of the view `rt` draws, made at its first image. */
function stateOf(rt: WebgpuPagesRuntime): PathTracingState {
  let state = states.get(rt.gpu)
  if (!state)
    states.set(
      rt.gpu,
      (state = {
        gpuKey: '',
        bytes: 0,
        inputs: {
          settings: undefined as unknown as PathTracingInputs['settings'],
          size: [0, 0],
          scene: 0,
          lights: 0,
          camera: new Float64Array(32),
          sky: new Float64Array(0),
          skyValues: new Float64Array(0),
          air: 0,
          clouds: '',
          cutBy: undefined as unknown as PathTracingInputs['cutBy'],
          cutoutRevision: 0,
          exposure: 1,
        },
        counters: { iteration: 0, frameIndex: 0, lastDenoiserMode: 1 },
        settings: { raw: {}, side: 0, effective: undefined, off: undefined, needs: undefined },
        size: [0, 0],
        progress: { iteration: 0, lastDenoiserMode: 1, hasHistory: false },
        frame: newFrame(),
        settled: {} as PathTracingState['settled'],
        eye: [0, 0, 0],
        records: { lights: undefined, resolve: [] },
        tracedClouds: heldClouds(),
        cloudsAt: heldClouds(),
        shown: newShownImage(),
        plan: {
          denoiser: undefined,
          planned: undefined as unknown as PathTracingSettings,
          frame: undefined as unknown as PathTracingFrame,
        },
        lightCount: 0,
        lightsPending: false,
        placementsPending: false,
        accumulating: false,
        latest: undefined,
        classes: new Set(),
        passRounds: 0,
        denoise: newDenoiseState(),
      }),
    )
  return state
}

/** The state of the path tracer of the view `rt` draws, on `device`: resources made on another device — the tracer's and its
 *  denoiser's — are of no use to this one, and go at once (that device runs nothing more); neither their bytes nor its refusals are
 *  this device's budget's. */
export function stateOn(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const state = stateOf(rt)
  if (state.gpu && state.gpu.device !== device) {
    state.gpu.destroy()
    state.gpu = undefined
    state.gpuKey = ''
    state.refused = undefined
    state.cloudsRefused = undefined
  }
  const { denoise } = state
  if (denoise.gpu && denoise.gpu.device !== device) {
    releaseDenoise(denoise)
    denoise.refused = undefined
  }
  return state
}

/** Whether the quiet view `rt` draws is drawn again for the path tracer: its own run has samples left to gather or a denoiser to run, or
 *  it has yet to draw its first image of a scene it can trace — one with acceleration structures, read or to come (`hasRayTracing`). A
 *  scene with none it never traces: the view is lit as it is without the tracer, and rests. Nor while the device refuses the tracer its
 *  own trace (`pathTracingRefused`) or its resources (`PathTracingState.refused`): a refusal changes nothing the view shows and wakes
 *  nothing; the next image drawn for anything else asks again. */
export function pathTracingAccumulating(rt: WebgpuPagesRuntime) {
  if (!pathTracingOn(rt) || pathTracingRefused(rt)) return false
  const state = states.get(rt.gpu)
  if (state?.refused) return false
  return state?.run ? state.accumulating : hasRayTracing(rt)
}

/** Lets the path tracer's resources of the view `rt` draws go, and its own scene trace: the view is no more drawn by it. */
export function releasePathTracing(rt: WebgpuPagesRuntime) {
  states.release(rt.gpu)
  releasePathTracingRays(rt)
}

/** A view parked or let go (`passSlot.releaseView`): its tracer — its accumulation, targets, tables
 *  and denoiser — let go, retired with the image that may still name it; made anew by the view's
 *  next traced image. The session's own scene trace stays: the views drawn on cast through it. */
export const releasePathTracingView = (gpu: { viewKey?: object }) => void states.release(gpu)

/** The path tracing module stopped (`passSlot.release`, `./pathTracingCode.ts`): every view's tracer
 *  of the session `rt` let go (`releaseEveryView`), and its own scene trace with its mask hold.
 *  Whether the session held any of them. */
export function releaseSessionPathTracing(rt: WebgpuPagesRuntime) {
  const held = releaseEveryView(rt, states.release)
  return releasePathTracingRays(rt) || held
}
