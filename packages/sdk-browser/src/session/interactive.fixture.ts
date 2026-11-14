// The interactive loop on a stub window, its frames a queue the test runs (`interactive.ts`).
import { startInteractiveExplorer } from './interactive.ts'
import type { MeasuredWorldOptions } from './options.ts'
import type { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'

const listeners = { addEventListener() {}, removeEventListener() {} }
/** The window's frames, a queue the test runs. */
export const queued = (frames: ReturnType<typeof frameQueue>) => ({
  requestAnimationFrame: frames.request,
  cancelAnimationFrame: frames.cancel,
})

/** The runtime the loop runs on, over a stub window whose frames are `schedule` and a canvas of `width` × `height` CSS pixels:
 *  a loop that waits for nothing, which `rest` overrides (its engine, what its frames wait for). */
export function runtimeOn(
  schedule: {
    requestAnimationFrame: (callback: () => void) => unknown
    cancelAnimationFrame: (id: number) => void
    reportError?: (error: unknown) => void
  },
  {
    width = 4,
    height = 4,
    pixelRatio = 1,
    reference,
  }: {
    width?: number
    height?: number
    pixelRatio?: number
    reference?: MeasuredWorldOptions['reference']
  } = {},
  rest: object = {},
) {
  const view = {
    ...schedule,
    ...listeners,
    matchMedia: () => listeners,
    devicePixelRatio: pixelRatio,
  }
  const canvas = { clientWidth: width, clientHeight: height, ownerDocument: { defaultView: view } }
  return {
    canvas,
    options: { width, height, pixelRatio, reference },
    ownedControls: [],
    state: { disposed: false },
    pendingFrame: async () => false,
    frameWaits: () => undefined,
    ...rest,
  }
}

/** Starts the loop on a stub window and a canvas of `width` × `height` CSS pixels. */
export function start(
  explorer: object,
  schedule: Parameters<typeof runtimeOn>[0],
  {
    width = 4,
    height = 4,
    pixelRatio = 1,
    config = { pixelRatio: 1 },
    holds = () => false,
    reference,
  }: {
    width?: number
    height?: number
    pixelRatio?: number
    reference?: MeasuredWorldOptions['reference']
    /** The host's options the loop reads; the rest of a world's options stays out of it. */
    config?: Partial<MeasuredWorldOptions>
    /** Whether the engine holds the frame that began (`Engine.holdsFrame`). */
    holds?: () => boolean
  } = {},
) {
  const engine = { holdsFrame: holds, skipsFrame: () => false, drawsAfterUpdate: () => false }
  const runtime = runtimeOn(schedule, { width, height, pixelRatio, reference }, { engine })
  const invalidate = startInteractiveExplorer(
    explorer as never,
    runtime as never,
    config as never,
    {
      emit() {},
      diagnose() {},
    },
  )
  return { canvas: runtime.canvas, invalidate }
}
