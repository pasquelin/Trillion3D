// The device of a frame rig that draws nothing (#1598): what `runFrames` asks of the gpu — a queue that is
// always done, no counts, nothing taken or asked, no answer owed, a timer that opens and closes empty.

/** A fresh idle gpu for a `FrameRig`'s test double. */
export function idleGpu() {
  return {
    held: { device: { queue: { onSubmittedWorkDone: async () => {} } } },
    counts: {},
    take: () => ({}),
    takeAsked: () => [],
    answers: { owed: () => 0, programs: { flying: () => [] as string[], landed: () => 0 } },
    timer: { open() {}, close: async () => null },
  }
}
