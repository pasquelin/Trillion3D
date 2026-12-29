import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { yieldToEventLoop } from '../../frame/scheduling.ts'

/** The longest a wait for a frame lasts on a visible page: past it, a page whose frames stopped
 *  (an iframe scrolled out of view, a host drawing no more) goes on as a hidden one does. */
const FRAME_WAIT_MS = 100

/** Whether the page's frames come: a hidden page has none. */
const pageVisible = () =>
  typeof document !== 'undefined' &&
  document.visibilityState === 'visible' &&
  typeof requestAnimationFrame === 'function'

/**
 * THE FRAMES A STAGE PACES ITSELF ON, the engine's: `frame` is told once a frame, `count` counts
 * them, `next` resolves at the next one. When none comes — a hidden page, at once a task later; a
 * visible one whose frames stopped, `FRAME_WAIT_MS` later — the wait counts as a frame and ends, so
 * a stage paced on frames never waits for good: a barrier that draws none still settles
 * (`../residency/queue.ts`). A session whose image clock is the world's (`standing`: a fixed time
 * step, a reference; `EngineContext.worldImageClock`) paces nothing on the wall clock: each wait
 * counts as a frame at once, so what arrived before a frame is all taken before it, as its frame
 * budget stands (`sessionFrameBudget`, `frameBudget.ts`) — a wait the wall clock ended took another count of pages
 * between the same two frames as the machine went (#1598).
 */
export function createFrameGate(standing = false) {
  let count = 0
  const waiting: (() => void)[] = []
  const frame = () => {
    count++
    for (const end of waiting.splice(0)) end()
  }
  return joined({
    /** Frames so far. */
    get count() {
      return count
    },
    frame,
    /** The next frame, or the end of a wait for one that does not come. */
    next() {
      if (standing) {
        frame()
        return Promise.resolve()
      }
      return new Promise<void>((done) => {
        const at = count
        let timer: ReturnType<typeof setTimeout> | undefined
        waiting.push(() => {
          clearTimeout(timer)
          done()
        })
        const late = () => {
          if (count === at) frame()
        }
        if (pageVisible()) timer = setTimeout(late, FRAME_WAIT_MS)
        else void yieldToEventLoop().then(late)
      })
    },
  })
}
