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

/** Starts the loop on a stub window and a canvas of `width` × `height` CSS pixels. */
export function start(
  explorer: object,
  schedule: {
    requestAnimationFrame: (callback: () => void) => unknown
    cancelAnimationFrame: (id: number) => void
    reportError?: (error: unknown) => void
  },
  {
    width = 4,
    height = 4,
    pixelRatio = 1,
    config = { pixelRatio: 1 },
    holds = () => false,
    drawing = true,
    reference,
    frameWaits = () => undefined,
    pendingFrame = async () => false,
  }: {
    width?: number
    height?: number
    pixelRatio?: number
    reference?: MeasuredWorldOptions['reference']
    /** The host's options the loop reads; the rest of a world's options stays out of it. */
    config?: Partial<MeasuredWorldOptions>
    /** Whether the engine holds the frame that began (`Engine.holdsFrame`). */
    holds?: () => boolean
    /** Whether the session draws its frames (`SessionState.drawing`). */
    drawing?: boolean
    /** What the frame that begins waits for (`frameWaits`); none by default. */
    frameWaits?: () => Promise<unknown> | undefined
    /** Whether a frame that waited draws once what it waited for came (`pendingFrame`). */
    pendingFrame?: () => Promise<boolean>
  } = {},
) {
  const view = {
    ...schedule,
    ...listeners,
    matchMedia: () => listeners,
    devicePixelRatio: pixelRatio,
  }
  const canvas = { clientWidth: width, clientHeight: height, ownerDocument: { defaultView: view } }
  const runtime = {
    canvas,
    options: { width, height, pixelRatio, reference },
    ownedControls: [],
    state: { disposed: false, drawing },
    pendingFrame,
    frameWaits,
    engine: {
      holdsFrame: holds,
      skipsFrame: () => false,
      drawsApart: () => false,
    },
  }
  const invalidate = startInteractiveExplorer(
    explorer as never,
    runtime as never,
    config as never,
    {
      emit() {},
      diagnose() {},
    },
  )
  return { canvas, invalidate, runtime }
}
