// A runtime whose waiting selection runs `dispatch`, shared by the waiting selection tests.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { createImagePart, submitPart } from './encoder.ts'

/** A runtime whose cut runs `dispatch`, on a device whose encoders finish into `finish`. */
export function waiting(
  dispatch: (encoder: GPUCommandEncoder) => ((submitted: boolean) => void) | undefined,
  finish: () => object,
) {
  const device = {
    createCommandEncoder: () => ({ finish }),
    queue: {
      submits: 0,
      submit() {
        this.submits++
      },
    },
  } as unknown as GPUDevice
  const failures: string[] = []
  const view = { scale: { drawn: 1, steered: true } }
  const rt = {
    run: {
      selectionUniforms: {},
      gpuSelection: { dispatch: (_: unknown, encoder: GPUCommandEncoder) => dispatch(encoder) },
    },
    gpu: { device, targetSize: [8, 4] },
    timing: { gpuTiming: undefined },
    capture: { capturing: false },
    views: { active: view, main: view },
    diag: { diagnosticFailure: (code: string) => void failures.push(code) },
  } as unknown as WebgpuPagesRuntime
  return { rt, device, failures }
}

type Waiting = ReturnType<typeof waiting>

/** Puts the run's per-frame counters back to a fresh frame at `imageRevision`. */
export function resetRun(rt: WebgpuPagesRuntime, imageRevision = 0): void {
  Object.assign(rt.run, {
    imageRevision,
    timedSamples: 0,
    frame: 0,
    gpuDrawCalls: 0,
    blendDrawCalls: 0,
    blendSubmittedTriangles: 0,
    lastCamera: null,
    gate: { cam: { eye: [0, 0, 0] } },
  })
}

/** A fresh-frame runtime whose cut submits the roots part, then throws. */
export function waitingCutThrowingAfterRoots(): Waiting {
  const f = waiting(
    () => {
      submitPart(f.rt, f.device, createImagePart(f.rt, f.device))
      throw new Error('cut failed')
    },
    () => ({}),
  )
  resetRun(f.rt)
  return f
}

/** Installs a timer image that is open from its encoder until it closes, recording what closes or releases it into `calls`. */
export function installOpenImageTiming(
  f: Waiting,
  calls: string[],
  hooks: { closesOnSubmit?: boolean; unreachedPart?: () => void } = {},
): void {
  let reached = false
  let open = false
  ;(f.rt.timing as { gpuTiming?: unknown }).gpuTiming = {
    createEncoder: () => ((open = true), f.device.createCommandEncoder()),
    isSampled: () => open,
    markSubmitted: () => void (reached = true),
    hasSubmittedPart: () => reached,
    submitted: () => void ((open &&= !hooks.closesOnSubmit), calls.push('closed')),
    unreachedPart: hooks.unreachedPart ?? (() => void calls.push('unreached')),
    cancelUnsubmitted: () => void calls.push('cancelled'),
    cancelUnused: () => undefined,
  }
}
