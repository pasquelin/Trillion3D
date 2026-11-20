// The world of a frame rig that a test draws by hand (#1598): what `runFrames` asks of the world —
// a clock that runs, listeners of its frames (`onFrame`), a frame time reader that reads nothing.

/** A listener of the world's frames, handed each drawn frame's metrics. */
type FrameListener = (frame: { metrics: Record<string, unknown> }) => void

/** A fresh world for a `FrameRig`'s test double, and `draw`, which hands every listener of its
 *  frames one drawn frame's `metrics`. */
export function frameWorld() {
  const listeners = new Set<FrameListener>()
  const reader = { read: () => null, flush: async () => {}, close: () => {} }
  const world = {
    clock: { paused: false },
    onFrame: (listener: FrameListener) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    diagnostic: { time: { open: async () => reader } },
  }
  const draw = (metrics: Record<string, unknown>) =>
    listeners.forEach((listener) => listener({ metrics }))
  return { world, draw }
}
