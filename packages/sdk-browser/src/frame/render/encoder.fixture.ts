// Runtimes, devices and timers shared by the encoder submit tests.
import { destroyRetired, retire } from '../../gpu/core/frameRetire.ts'
import { createImageDelay } from '../loop/imageDelay.ts'
import { submitColorCopy } from './encoder.ts'

/** A runtime that holds only what `submitColorCopy` reads for an image of a view drawn beside the main one. */
export function submitting(device: GPUDevice) {
  const quiet = { capturing: false }
  const rt = {
    run: {
      imageRevision: 0,
      timedSamples: 0,
      frame: 0,
      gate: {},
      delay: createImageDelay(),
      gpuDrawCalls: 0,
      imagesCut: 0,
      imageCutParts: 0,
    },
    gpu: { device },
    timing: { frameEncoder: undefined, gpuTiming: undefined, lastQueueSubmitMs: 0 },
    capture: quiet,
    views: { active: {}, main: {} },
    diag: { traceEnabled: false, diagnosticFailure: () => undefined },
    vis: {},
    lights: {},
    bounce: {},
    blendState: {},
    context: {},
  }
  return rt as unknown as Parameters<typeof submitColorCopy>[0]
}

/** `submitting`, the frame's selection riding in it: how the frame settled listed in `settled`,
 *  true where its encoder was submitted. */
export function selecting(device: GPUDevice) {
  const rt = submitting(device)
  const settled: boolean[] = []
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  return { rt, settled }
}

export const stubEncoder = () => ({ finish: () => ({}) }) as unknown as GPUCommandEncoder

/** No encoder is open on `device`: a resource retired now goes at the next walk. */
export function nothingOpen(device: GPUDevice) {
  const probe = { destroyed: false, destroy: () => void (probe.destroyed = true) }
  retire(device, probe)
  destroyRetired(device)
  return probe.destroyed
}

/** A device whose command encoders are stubs, and whose queue takes (`took`) or throws. */
export function makerDevice(queue: 'takes' | 'refuses' | 'throws') {
  const submits = { count: 0 }
  return {
    createCommandEncoder: stubEncoder,
    queue: {
      get submits() {
        return submits.count
      },
      submit: () => {
        if (queue === 'throws') throw new Error('refused')
        if (queue === 'takes') submits.count++
      },
    },
  } as unknown as GPUDevice
}

/** A timer that counts the images it cancelled (`cancelled`), none of whose parts reached the
 *  queue, every encoder sampled: `more` over its calls. */
export function cancellingTimer(rt: ReturnType<typeof submitting>, more: object = {}) {
  const count = { cancelled: 0 }
  ;(rt.timing as { gpuTiming?: unknown }).gpuTiming = {
    isSampled: () => true,
    cancelUnsubmitted: () => void count.cancelled++,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => false,
    ...more,
  }
  return count
}

/** A timer whose calls are listed in `calls`; an encoder is sampled until the image is cancelled or closed. */
export function listedTimer(
  rt: ReturnType<typeof submitting>,
  calls: string[],
  made?: () => GPUCommandEncoder,
) {
  let reached = false
  let open = false
  ;(rt.timing as { gpuTiming?: unknown }).gpuTiming = {
    createEncoder: () => ((open = true), made ? made() : stubEncoder()),
    isSampled: () => open,
    markSubmitted: () => void ((reached = true), calls.push('marked')),
    hasSubmittedPart: () => reached,
    unreachedPart: () => void calls.push('unreached'),
    cancelUnsubmitted: () => void ((open = false), calls.push('cancelled')),
    submitted: (_: unknown, metadata: { submission: number }) =>
      void ((open = false), calls.push(`closed:${metadata.submission}`)),
  }
  Object.assign(rt.gpu, { targetSize: [1, 1] })
  Object.assign(rt.run, { gate: { cam: { eye: [0, 0, 0] } } })
  Object.assign(rt.views.active, { scale: { drawn: 1, steered: true } })
  // The pace is the main loop's (`encoder.ts` `scalePaced`).
  Object.assign(rt.views.main, { scale: { paced: false } })
}
