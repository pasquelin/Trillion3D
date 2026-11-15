import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewGpu } from '../../frame/backend/state/view.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { subsurfaceStates } from './frame.ts'
import { subsurfacePrograms } from './pipelines.ts'
import { releasePixelKernels } from './debugPixel.ts'
import { subsurfaceTexts, visualizePrograms } from './visualize.ts'

/** A view's store of the scattering (`viewState`): what it holds for a view, and its release. */
interface ViewHeld {
  get(gpu: { viewKey?: object }): unknown
  release(gpu: { viewKey?: object }): void
}

/** What the view of `gpu` holds in `held`, let go; whether it held some. A view with no key of its
 *  own held none, and is given none. */
function releaseHeld(held: ViewHeld, gpu: { viewKey?: object }) {
  if (!gpu.viewKey || !held.get(gpu)) return false
  held.release(gpu)
  return true
}

/** What a device's programs are made once by (`oncePerDevice`): what it made, and its drop. */
interface MadeOnce<T> {
  known(device: GPUDevice): T | undefined
  forget(device: GPUDevice): void
}

/** What `once` made on `device` let go: dropped, and its `resources` retired with the image that may
 *  still name them; made again at its next ask. Whether it had made any. */
function forgetMade<T>(
  once: MadeOnce<T>,
  device: GPUDevice,
  resources: (made: T) => { destroy(): void },
) {
  const made = once.known(device)
  if (made === undefined) return false
  once.forget(device)
  retire(device, resources(made))
  return true
}

/** A view parked or let go (`PassSlotCode.releaseView`), or the module's stop: what the scattering
 *  holds for the view of `gpu` given back — its textures, buffers, profile table and pixel reading,
 *  and the debug views' text —, each retired with the image that may still name it. Whether it held
 *  any. */
export function releaseSubsurfaceView(gpu: { viewKey?: object }) {
  const state = releaseHeld(subsurfaceStates, gpu)
  return releaseHeld(subsurfaceTexts, gpu) || state
}

/**
 * The subsurface module stopped (`PassSlotCode.release`): what the session holds of the scattering
 * given back at once — in each of its views, the drawn one, the main one and those drawn beside it
 * (`releaseSubsurfaceView`); the programs of the pass, of its debug views and of its pixel reading,
 * with their stand-ins — each retired with the image that may still name it (`retire`). Made again
 * by the first image that draws the pass once the module runs. Whether it held any.
 */
export function releaseSubsurface(rt: WebgpuPagesRuntime) {
  let held = releaseSubsurfaceView(rt.gpu)
  held = releaseSubsurfaceView(viewGpu(rt, rt.views.main)) || held
  for (const view of rt.views.persistent) held = releaseSubsurfaceView(viewGpu(rt, view)) || held
  const device = rt.gpu.device
  if (!device) return held
  held = forgetMade(visualizePrograms, device, (made) => made.block) || held
  releasePixelKernels(device)
  return forgetMade(subsurfacePrograms, device, (made) => made) || held
}
