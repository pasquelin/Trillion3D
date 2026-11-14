import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewState } from '../../frame/backend/state/viewState.ts'
import type { PathTracingBlocks } from './blocks.ts'
import type { CloudMapRefusal } from './cloudFrame.ts'
import { pathTracingOn } from './enabled.ts'
import type { createPathTracingGroups } from './encodeGroups.ts'
import { newDenoiseState, releaseDenoise, type DenoiseState } from './encodeDenoise.ts'
import type { PathTracingGpu } from './gpuState.ts'
import { releasePathTracingRays } from './ownRays.ts'
import { hasRayTracing } from '../rays/sceneTrace/runtimeRays.ts'
import type { PathTracingCounters, PathTracingRun } from './restart.ts'

/** What the path tracer keeps of a view between images. */
export interface PathTracingState {
  gpu?: PathTracingGpu
  gpuKey: string
  /** The key the budget refused and the room it had then: the allocation is asked again only when either moved. */
  refused?: { key: string; room: number }
  /** The clouds' map the budget refused: the run traces no clouds until the setting's side moves or the room grows past what the map asks. */
  cloudsRefused?: CloudMapRefusal
  /** The bytes the budget was asked for the tracer's resources, but for its volume tables (`PathTracingGpu.volumeBytes`). */
  bytes: number
  blocks?: PathTracingBlocks
  run?: PathTracingRun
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
}

/** Each view's tracer (`viewState`): every view a session draws — the main one, those added beside
 *  it — accumulates its own image from its own camera, where one tracer for the session restarted
 *  at each image of two views apart and neither ever converged. Its memory and its denoiser's
 *  history go with the view. */
const states = viewState<PathTracingState>((held) => {
  held.gpu?.destroy()
  releaseDenoise(held.denoise)
})

function stateOf(rt: WebgpuPagesRuntime): PathTracingState {
  let state = states.get(rt.gpu)
  if (!state)
    states.set(
      rt.gpu,
      (state = {
        gpuKey: '',
        bytes: 0,
        counters: { iteration: 0, frameIndex: 0, lastDenoiserMode: 1 },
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

/** The state of the drawn view's path tracer on `device`: resources made on another device are of no use to this one, and are given back. */
export function stateOn(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const state = stateOf(rt)
  if (state.gpu && state.gpu.device !== device) {
    state.gpu.destroy()
    state.gpu = undefined
    state.gpuKey = ''
    state.refused = undefined
    state.cloudsRefused = undefined
  }
  return state
}

/** Whether a quiet view is drawn again for the path tracer: it has samples left to gather or a denoiser to run, or has yet to draw its
 *  first image where its scene holds something to trace through (`hasRayTracing`) — with none, the tracer draws nothing and the view
 *  rests on its lighting, until a structure joins the scene, which draws the view again. */
export function pathTracingAccumulating(rt: WebgpuPagesRuntime) {
  if (!pathTracingOn(rt)) return false
  const state = states.get(rt.gpu)
  return state?.run ? state.accumulating : hasRayTracing(rt)
}

/** Lets the drawn view's tracer go, and the tracer's own scene trace: the view is no more drawn by it. */
export function releasePathTracing(rt: WebgpuPagesRuntime) {
  states.release(rt.gpu)
  releasePathTracingRays(rt)
}
