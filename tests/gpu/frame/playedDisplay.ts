// The 120 Hz display the moving-vehicle cadence proof plays (`vehicleCadencePage.ts`): its refresh,
// the window of it the proof judges, the animation frames the page asks for, run when a refresh
// comes at its timestamp — the task the loop posts from them to draw its frame past the rendering
// update is the page's own, waited for by the played queue (`playedQueue.ts` `playRefresh`) —,
// and the device the world asks for, caught so the page hears its submits and when their work is
// done. What the display shows is the pace grid's model, the browser's order with it, fed with them
// (`playedQueue.ts`).

/** The display's refresh, ms. */
export const REFRESH = 1000 / 120
/** The display time from the world's first frame to the first frame judged, refreshes: five
 *  seconds — the car's start, then the frame pace's first two-second window (`frame/framePace.ts`:
 *  it opens once the refresh is measured and the images' costs land, its first change came 2.5 s
 *  past the first frame at a ratio of 3) and one change of it more, two seconds again. The pace's
 *  cadence is promised past them (`docs/sdk/loop.md`, Loop), never while it converges. */
export const UNDER_WAY = 600
/** The frames under way the cadence is judged on at least, whatever the GPU's load: more than a
 *  second's worth on every refresh. */
export const JUDGED = 121

/** The device the world asks for, caught as the page's GPU hands it out. */
export function catchDevice() {
  const caught: { device?: GPUDevice } = {}
  const gpu = navigator.gpu,
    ask = gpu.requestAdapter.bind(gpu)
  gpu.requestAdapter = async (options) => {
    const adapter = await ask(options)
    if (adapter) {
      const make = adapter.requestDevice.bind(adapter)
      adapter.requestDevice = async (descriptor) => (caught.device = await make(descriptor))
    }
    return adapter
  }
  return { caught, restore: () => void (gpu.requestAdapter = ask) }
}

/** The page's display (`REFRESH`): the frames asked, run when a refresh comes. */
export function playDisplay() {
  let asked = new Map<number, FrameRequestCallback>(),
    next = 1
  const scope = globalThis as unknown as {
    requestAnimationFrame: typeof requestAnimationFrame
    cancelAnimationFrame: typeof cancelAnimationFrame
  }
  const [request, cancel] = [scope.requestAnimationFrame, scope.cancelAnimationFrame]
  scope.requestAnimationFrame = (callback) => (asked.set(next, callback), next++)
  scope.cancelAnimationFrame = (id) => void asked.delete(id)
  return {
    get waiting() {
      return asked.size
    },
    /** Runs the frames asked before refresh `k`, at its timestamp. */
    refresh(k: number) {
      const time = k * REFRESH
      ;(document as unknown as { timeline: { currentTime: number } }).timeline.currentTime = time
      const due = asked
      asked = new Map()
      for (const callback of due.values()) callback(time)
    },
    restore() {
      scope.requestAnimationFrame = request
      scope.cancelAnimationFrame = cancel
    },
  }
}
