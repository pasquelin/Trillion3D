import { newGraphClocks, takeGraphClocks, type GraphClocks } from './clocks.ts'

/** What a pass's test runs on: a runtime's context and run, whatever else it holds. */
type Clocked = { context: object; run: object }

/**
 * The world's clock of a pass's test, set on `rt`: the world's time (`EngineContext.worldClock`)
 * stands at 1 s — a paused world — until `step` moves it on, a frame of a running world or a
 * resume; the view drew no image yet (`WebgpuRun.drawnTime`). `image(encode)` is one image of the
 * view in the frame's order: its clocks taken (`takeGraphClocks`, into `clocks`, the run's own),
 * `encode` run, its time stamped once it is submitted (`../../frame/render/gpuCut.ts`).
 */
export function clockedView(rt: Clocked, clocks: GraphClocks = newGraphClocks()) {
  const now = Float64Array.of(1)
  const context = rt.context as { worldClock?: Float64Array }
  const run = rt.run as { graphClocks: GraphClocks; drawnTime: number }
  context.worldClock = now
  run.graphClocks = clocks
  run.drawnTime = Number.NaN
  return {
    /** Moves the world's time on by `seconds`. */
    step: (seconds = 0.016) => void (now[0] += seconds),
    /** One image of the view: what `encode` gives. */
    image<T>(encode: () => T) {
      takeGraphClocks(clocks, context.worldClock, 0)
      const made = encode()
      run.drawnTime = clocks.time
      return made
    },
  }
}
