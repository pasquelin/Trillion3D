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

/** An image drawn: its GPU time and the CPU time of its frame, ms, the refresh it was drawn at and
 *  the engine timer's reading it was placed by, null where the timer had none. */
type Drawn = { gpu: number; cpu: number; drawn: number; timer: number | null }

/**
 * The images the played display shows, in the order the device runs what the page submits: a
 * frame's work starts once the work before it ended and its commands were submitted, its frame's
 * CPU time after its refresh (the time the engine's pace reads as such); a canvas texture taken at
 * refresh `k` shows the image owed first once all the work submitted before the take has ended —
 * at the first refresh after that, after `k`, and after the image before it. An image no take
 * showed before the next was drawn is dropped, never shown — unless that next frame `held` its
 * submit for it (`frame/loop/slot.ts`): its work then starts at the next refresh, after the takes
 * before that refresh's frame, and the image before it stays owed.
 */
export function playImages<T extends Drawn>() {
  const shown: { image: T; at: number }[] = [],
    dropped: T[] = [],
    owed: T[] = []
  let free = 0,
    last = -Infinity,
    held: number | undefined
  const take = (k: number) => {
    const image = owed.shift()
    if (!image) return
    last = Math.max(k + 1, Math.ceil(free / REFRESH - 1e-9), last + 1)
    shown.push({ image, at: last })
  }
  return {
    shown,
    dropped,
    /** The images taken and not yet shown at refresh `k`. */
    queued: (k: number) => shown.filter(({ at }) => at > k).length,
    /** The images shown that were drawn at refresh `from` or later and placed by the engine's
     *  timer: the ones a cadence is judged on. An image drawn but still owed at its slot is
     *  none. */
    timedFrom: (from: number) =>
      shown.filter(({ image }) => image.drawn >= from && image.timer !== null).length,
    /** Refresh `k` ran: its takes before its frame, the work a frame held for them sent, its
     *  frame's image if it drew one — its submit held till the next refresh where `holds` —, its
     *  takes after (`watchCanvas`). */
    refresh(k: number, takes: readonly boolean[], image?: T, holds = false) {
      for (const began of takes) if (!began) take(k)
      if (held !== undefined) free = Math.max(free, k * REFRESH) + held
      held = undefined
      if (image) {
        if (!holds) dropped.push(...owed.splice(0))
        owed.push(image)
        if (holds) held = image.gpu
        else free = Math.max(free, k * REFRESH + image.cpu) + image.gpu
      }
      for (const began of takes) if (began) take(k)
    },
  }
}
