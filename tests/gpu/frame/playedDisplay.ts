// The 120 Hz display the moving-vehicle cadence proof plays (`vehicleCadencePage.ts`): its refresh,
// the window of it the proof judges, the animation frames the page asks for, run when a refresh
// comes at its timestamp, the device the world asks for, caught so the page hears when an image's
// work is done, the canvas whose texture the page sees taken, and the images it shows.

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

/** The canvas's texture taken (`getCurrentTexture`), as the page sees it: each take of a refresh,
 *  `false` before the frame of that refresh began — an image the frame pace put on the canvas at
 *  its slot — and `true` after — the frame's own image, with its submit. The page sets `began` as
 *  its frame begins (`world.beforeFrame`) and `read`s the takes once its refresh ran. */
export function watchCanvas(canvas: HTMLCanvasElement) {
  const takes: boolean[] = []
  const context = canvas.getContext('webgpu')!,
    take = context.getCurrentTexture.bind(context)
  const watch = {
    began: false,
    /** The takes since the last read, the next refresh's frame not begun. */
    read() {
      watch.began = false
      return takes.splice(0)
    },
  }
  context.getCurrentTexture = () => {
    // A texture asked again within one present is one take.
    if (takes.at(-1) !== watch.began) takes.push(watch.began)
    return take()
  }
  return watch
}

/** An image drawn: its GPU time and the CPU time of its frame, ms. */
type Drawn = { gpu: number; cpu: number }

/**
 * The images the played display shows, in the order the device runs what the page submits: a
 * frame's work starts once the work before it ended and its commands were submitted, its frame's
 * CPU time after its refresh (the time the engine's pace reads as such); a canvas texture taken at
 * refresh `k` shows the image drawn last before it once all the work submitted before the take
 * has ended — at the first refresh after that, after `k`, and after the image before it. An image
 * no take showed before the next was drawn is dropped, never shown.
 */
export function playImages<T extends Drawn>() {
  const shown: { image: T; at: number }[] = [],
    dropped: T[] = []
  let free = 0,
    last = -Infinity,
    owed: T | undefined
  const take = (k: number) => {
    if (!owed) return
    last = Math.max(k + 1, Math.ceil(free / REFRESH - 1e-9), last + 1)
    shown.push({ image: owed, at: last })
    owed = undefined
  }
  return {
    shown,
    dropped,
    /** The images taken and not yet shown at refresh `k`. */
    queued: (k: number) => shown.filter(({ at }) => at > k).length,
    /** Refresh `k` ran: its takes before its frame, its frame's image if it drew one, its takes
     *  after (`watchCanvas`). */
    refresh(k: number, takes: readonly boolean[], image?: T) {
      for (const began of takes) if (!began) take(k)
      if (image) {
        if (owed) dropped.push(owed)
        owed = image
        free = Math.max(free, k * REFRESH + image.cpu) + image.gpu
      }
      for (const began of takes) if (began) take(k)
    },
  }
}
