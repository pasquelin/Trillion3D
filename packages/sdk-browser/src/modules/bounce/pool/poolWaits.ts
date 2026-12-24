import type { createPoolChanges, PoolView } from './poolChanges.ts'

type PoolChanges = ReturnType<typeof createPoolChanges>
/** What a pass's statistics say of the light (`POOL_WORK`): the frame of the oldest trace among the probes that still owe one,
 *  `Infinity` where none owes; the probes that hold nothing; the slots given to cells since the pool was made. */
export type PoolReading = { oldest: number; unfilled: number; given: number }

/** A change being waited for: every probe is to be traced at frame `need` or after, `rounds` times over — twice where the light moved, as
 *  a filter read the maps beside it as they were. */
type Wait = {
  need: number
  rounds: 0 | 1 | 2
  /** The frame of the pass the last change was settled by, `Infinity` while it is not. */
  settled: number
}
/** A view: its wait, and what its last pass left. */
type View = PoolView &
  Wait & {
    /** Whether its last image wanted this pool. */
    wants: boolean
    /** Its first pass whose statistics are not read. */
    unread: number
    /** Whether what it waits for is its own move or turn. */
    flying: boolean
    /** The cells its images took a probe for: some may hold nothing, or all do and the maps beside them are to be filtered again. */
    cells: 'none' | 'empty' | 'filled'
  }

const wait = (): Wait => ({ need: 0, rounds: 0, settled: 0 })
const newView = (): View => ({
  ...{ ...wait(), moved: false, turned: false, last: 0, wants: false },
  ...{ unread: 0, flying: false, cells: 'none' },
})

/** `it` waits, from `frame`, for every probe to be traced `rounds` times. */
function raise(it: Wait, frame: number, rounds: 1 | 2) {
  it.need = Math.max(it.need, frame)
  if (rounds > it.rounds) it.rounds = rounds
  it.settled = Infinity
}

/** `it` judged on the statistics of the pass of `frame`, `oldest` the oldest trace still owing one: a round is made once none is older
 *  than the wait, and all are where none owes. */
function judge(it: Wait, frame: number, oldest: number) {
  if (it.rounds === 0 || frame < it.need || oldest < it.need) return
  it.rounds = it.rounds === 2 && oldest !== Infinity ? 1 : 0
  if (it.rounds === 0) it.settled = frame
  else it.need = frame + 1
}

/**
 * WHICH VIEWS WAIT FOR A POOL'S LIGHT (#1773). The probes are the scene's, and any view's pass may trace them. A view holds if and only
 * if nothing it or the world asked is untaken by a pool its image wants, and it was drawn since the pass that settled the last change
 * it depends on: the world's, its own move or turn, the cells its own images opened. A change is settled by the traces themselves:
 * the oldest among the probes that still owe one is no older than it, twice over where the light moved. So a view in flight,
 * which keeps every probe owing, neither wakes a still view nor lets it hold on old light.
 *
 * A flight also has the probes nothing read lately given back, so the jitter of a still view opens the same cells again and again: such
 * a view holds once they are filled, and is drawn once more when the flight is over, for the maps beside them.
 */
export function createPoolWaits(asked: PoolChanges['asked']) {
  const views = new WeakMap<object, View>()
  const world = wait()
  /** The views that wait for anything, and those whose last pass's statistics are not read: both empty at rest. */
  const waiting = new Set<View>(),
    unread = new Set<View>()
  let drawn: View | undefined,
    given = 0,
    /** The frame of the last pass that carries statistics back. */
    counted = 0
  /** Whether a view other than `view` moves: its own wait is not over. */
  const flownBeside = (view: View) => {
    for (const other of waiting) if (other !== view && other.flying && other.wants) return true
    return false
  }
  /** The views judged on the statistics of the pass of `frame`: the changes, then the cells of those beside which none moves any more. */
  const judgeViews = (frame: number, { oldest, unfilled }: PoolReading) => {
    for (const view of waiting) {
      if (view.cells === 'empty' && unfilled === 0) view.cells = 'filled'
      judge(view, frame, oldest)
      if (view.rounds === 0) view.flying = false
    }
    for (const view of waiting) {
      if (view.cells === 'filled' && !flownBeside(view)) {
        view.cells = 'none'
        raise(view, frame, 1)
        judge(view, frame, oldest)
      }
      if (view.rounds === 0 && view.cells === 'none') waiting.delete(view)
    }
  }
  return {
    /** The view of the image in hand, and what it did since its own last image: `moved`, `turned`. */
    viewDrawn(view: object, moved: boolean, turned: boolean) {
      drawn = views.get(view)
      if (!drawn) views.set(view, (drawn = newView()))
      drawn.wants = false
      drawn.moved ||= moved
      drawn.turned ||= turned
    },
    /** The image in hand wants the pool's light, whether or not its pass can be encoded. */
    wanted() {
      if (drawn) drawn.wants = true
    },
    /** The view the image in hand is drawn for, none where none was named. */
    get drawn() {
      return drawn
    },
    /** The pass of `frame` is encoded, and took `change`; `told`, whether a buffer was free to carry its statistics back. */
    encoded(frame: number, change: ReturnType<PoolChanges['take']>, told: boolean) {
      if (told) counted = frame
      if (change.restart || change.inputs || change.discard) raise(world, frame, 2)
      if (!drawn) return
      if (change.moved || change.turned) {
        raise(drawn, frame, change.moved ? 2 : 1)
        drawn.flying = true
        waiting.add(drawn)
      }
      drawn.last = frame
      if (!unread.has(drawn)) drawn.unread = frame
      unread.add(drawn)
    },
    /** The statistics of the pass of `frame` are back: the cells given since the last ones are of the views that drew meanwhile. */
    read(frame: number, reading: PoolReading) {
      for (const view of unread) {
        if (view.unread > frame) continue
        if (reading.given !== given) {
          view.cells = 'empty'
          waiting.add(view)
        }
        if (view.last <= frame) unread.delete(view)
        else view.unread = frame + 1
      }
      given = reading.given
      judge(world, frame, reading.oldest)
      judgeViews(frame, reading)
    },
    /** Whether what the world changed is not settled. */
    get world() {
      return world.settled === Infinity
    },
    /** Whether `view` is to be drawn again for this pool's light. A last pass no statistics are to tell of may have opened
     *  cells: another is. */
    waits(view: object) {
      const it = views.get(view)
      if (!it?.wants) return false
      if (asked.restart || asked.inputs || asked.discard || it.moved || it.turned) return true
      if (it.cells === 'empty' || (it.cells === 'filled' && !flownBeside(it))) return true
      return it.last > counted || it.last < Math.max(world.settled, it.settled)
    },
  }
}
