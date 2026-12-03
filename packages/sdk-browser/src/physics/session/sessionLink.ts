import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { ToPhysics } from '../protocol.ts'
import type { startPhysicsWorker } from '../sessionWorker.ts'
import { along, type createStepClock } from '../step/stepClock.ts'

/**
 * What the session's page side tracks of its worker, fields of one object (`session.ts`).
 *
 * `dirty`: the scene's bodies are reconciled before the next frame; `ready`: the worker said so,
 * and the world the session carries over from the one it replaces is in (`sessionCarry.ts`).
 * `live`: whether the worker asks for steps, as the page last heard; `wakes`: the messages that may
 * wake the world sent so far (`PhysicsResults.heard`: only a rest after all of them says the world
 * rests); `sent`: whether one went since the last advance (an advance of no step runs it).
 * `reached`: the page's step the newest states the worker delivered stand at; `owed`: the steps
 * the frame's time owes, not sent yet. `redraw`: whether what the drawing reads changed since the
 * last frame drew (a tick, the world woken or at rest); `drawnStep` and `drawnOwed`: the time it
 * drew and what it answered, a frame at that time with nothing new draws nothing again (a paused
 * clock); `moving`: what it answered. `received`: page ms spent on ticks since the last frame, its
 * `physics` stage's; `asked`:
 * the scene queries sent; `waterAt`: the page's step the water's waves start at (`setWater`).
 * `revision`: counts the changes of the world a scene query could tell — a tick that moved a body
 * or ran the page's commands (a body moved, added or removed, a collision tile streamed in), the
 * world woken by them or at rest —, so a query asked at one revision answers the same until it
 * moves.
 */
export function createSessionState() {
  return {
    dirty: true,
    ready: false,
    /** The worker said it is ready: `ready` waits for the carried world too (`carryIn`). */
    told: false,
    live: false,
    wakes: 0,
    sent: false,
    reached: 0,
    owed: 0,
    redraw: false,
    revision: 0,
    drawnStep: Number.NaN,
    drawnOwed: Number.NaN,
    moving: false,
    received: 0,
    asked: 0,
    waterAt: 0,
    /** The session ended (`dispose`): a query asked of it is refused at once. */
    ended: false,
  }
}

export type SessionState = ReturnType<typeof createSessionState>

/** The page's end of the worker's channel: what is sent, and what the frames' clock reads of it. */
export function createWorkerLink(
  s: SessionState,
  worker: ReturnType<typeof startPhysicsWorker>,
  writer: CommandWriter,
  clock: ReturnType<typeof createStepClock>,
) {
  const wake = () => {
    // Woken from rest, the simulation stands where the frames' clock does: nothing moved since.
    if (!s.live) s.reached = clock.steps
    s.live = true
    s.sent = true
    s.redraw = true
    s.wakes++
    s.revision++
  }
  /** The one post that wakes the worker; a transfer list rides only the flush's own words. */
  const post = (message: ToPhysics, transfer?: Transferable[]) => {
    worker.postMessage(message, transfer ?? [])
    wake()
  }
  return {
    /** Sends `message`, one argument: a caller handing `send` to `forEach` passes no index. */
    send: (message: ToPhysics) => post(message),
    /** The worker stands at the page's step `at`, at rest after the first `heard` waking
     *  messages. */
    rested(heard: number, at: number) {
      s.reached = Math.max(s.reached, at)
      if (heard === s.wakes) {
        s.live = false
        s.redraw = true
      }
      s.revision++
    },
    /** The fraction of a step the frame's time stands at (`along`), as everything is drawn. */
    at: () => along(clock.drawn, s.reached, clock.pace.fixedStep, s.live),
    /** The steps of the frame's time `steps` (none: the clock stands still), up to the page's
     *  step `to`, the clock's own by default; `apart`, a step the page's hooks wrote for, in a
     *  tick of its own (`onStep`). */
    advance(steps: number, to = clock.steps, apart = false) {
      worker.postMessage({ type: 'advance', to, steps, apart })
      s.sent = false
    },
    flush() {
      const words = s.ready && writer.length ? writer.take() : null
      if (words) post({ type: 'commands', words }, [words.buffer])
    },
  }
}

export type WorkerLink = ReturnType<typeof createWorkerLink>
