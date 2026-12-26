import type { createPoolChanges, PoolView } from './poolChanges.ts'

type PoolChanges = ReturnType<typeof createPoolChanges>
/** What was asked of the next pass, and what a pass took. */
type Asked = PoolChanges['asked']
type Taken = ReturnType<PoolChanges['take']>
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
    /** Let go, and not drawn since: none waits for it. */
    left: boolean
    /** Its first pass whose statistics are not read, and its last pass encoded: `last` is put back to none by an image lost, whose loss
     *  takes nothing from the statistics still to come of those before it. */
    unread: number
    encoded: number
    /** Whether what it waits for is its own move or turn. */
    flying: boolean
    /** The cells its images took a probe for: some may hold nothing, or all do and the maps beside them are to be filtered again. */
    cells: 'none' | 'empty' | 'filled'
  }

const wait = (): Wait => ({ need: 0, rounds: 0, settled: 0 })
const newView = (): View => ({
  ...{ ...wait(), moved: false, turned: false, last: 0, wants: false, left: false },
  ...{ unread: 0, encoded: 0, flying: false, cells: 'none' },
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

/** Whether the light `view` waits for is awaited: it wants it, and was not let go. */
const awaits = (view: View) => view.wants && !view.left

/** Whether a view other than `view` moves: its own wait is not over. */
function flownBeside(waiting: ReadonlySet<View>, view: View) {
  for (const other of waiting) if (other !== view && other.flying && awaits(other)) return true
  return false
}

/** The views judged on the statistics of the pass of `frame`: the changes, then the cells of those beside which none moves any more. */
function judgeViews(waiting: Set<View>, frame: number, { oldest, unfilled }: PoolReading) {
  for (const view of waiting) {
    if (view.cells === 'empty' && unfilled === 0) view.cells = 'filled'
    judge(view, frame, oldest)
    if (view.rounds === 0) view.flying = false
  }
  for (const view of waiting) {
    if (view.cells === 'filled' && !flownBeside(waiting, view)) {
      view.cells = 'none'
      raise(view, frame, 1)
      judge(view, frame, oldest)
    }
    // A view let go whose last image was lost since owes its move again, which only its next image enters here.
    const owed = view.left && (view.moved || view.turned)
    if (owed || (view.rounds === 0 && view.cells === 'none' && !moves(view))) waiting.delete(view)
  }
}

/** Whether `view` moved or turned and the light of it is not settled: untaken, or in flight. */
const moves = (view: View) => view.moved || view.turned || view.flying

/** `view` draws no more: none waits for it. What it waits for stays its own, settled by the passes of others or owed when it is drawn again:
 *  nothing is asked twice. A move no pass took leaves the set, which only its next image enters it in again (`wanted`). */
function leave(waiting: Set<View>, view: View | undefined) {
  if (!view) return
  view.left = true
  if (view.moved || view.turned) waiting.delete(view)
}

/** The cells given since the last statistics, where any were (`given`), are of the views that drew since, up to the pass of `frame`. */
function claimCells(unread: Set<View>, waiting: Set<View>, frame: number, given: boolean) {
  for (const view of unread) {
    if (view.unread > frame) continue
    if (given) {
      view.cells = 'empty'
      waiting.add(view)
    }
    if (view.encoded <= frame) unread.delete(view)
    else view.unread = frame + 1
  }
}

/** Whether `view` is to be drawn again for what it did itself: a move or a turn untaken or not settled, cells it opened. */
const owes = (waiting: ReadonlySet<View>, view: View) =>
  view.moved ||
  view.turned ||
  view.last < view.settled ||
  view.cells === 'empty' ||
  (view.cells === 'filled' && !flownBeside(waiting, view))

/** What the waits of a pool keep. */
const newWaits = () => ({
  views: new WeakMap<object, View>(),
  world: wait(),
  /** The views that wait for anything, and those whose last pass's statistics are not read: both empty at rest. */
  waiting: new Set<View>(),
  unread: new Set<View>(),
  drawn: undefined as View | undefined,
  given: 0,
  /** The frame of the last pass that carries statistics back: a view drawn since may have opened cells, which `told` asks for. */
  counted: 0,
})
type Waits = ReturnType<typeof newWaits>

/** `PoolWaits.viewDrawn`. */
function drawView(s: Waits, view: object, moved: boolean, turned: boolean) {
  let drawn = s.views.get(view)
  if (!drawn) s.views.set(view, (drawn = newView()))
  s.drawn = drawn
  drawn.wants = drawn.left = false
  drawn.moved ||= moved
  drawn.turned ||= turned
}

/** `PoolWaits.encoded`. */
function encodePass(s: Waits, frame: number, change: Taken, told: boolean) {
  const { world, drawn, waiting, unread } = s
  if (told) s.counted = frame
  // A full update a setting forces at every image changes no light: waited for, each would ask the next.
  if (change.restart || change.inputs || (change.discard && !change.forced)) raise(world, frame, 2)
  if (!drawn) return
  if (change.moved || change.turned) {
    raise(drawn, frame, change.moved ? 2 : 1)
    drawn.flying = true
    waiting.add(drawn)
  }
  drawn.last = drawn.encoded = frame
  if (!unread.has(drawn)) drawn.unread = frame
  unread.add(drawn)
}

/** `PoolWaits.open`. */
function isOpen({ world, waiting }: Waits) {
  if (world.settled === Infinity) return true
  for (const it of waiting) if (awaits(it)) return true
  return false
}

/** `PoolWaits.waits`. */
function viewWaits({ views, world, waiting, unread }: Waits, asked: Asked, view: object) {
  const it = views.get(view)
  if (!it?.wants) return false
  if (asked.restart || asked.inputs || asked.discard) return true
  // Back before the statistics of its last passes: they may still tell of cells it opened.
  if (it.left && unread.has(it)) return true
  return it.last < world.settled || owes(waiting, it)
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
export function createPoolWaits(asked: Asked) {
  const s = newWaits()
  const { views, world, waiting, unread } = s
  return {
    /** The view of the image in hand, and what it did since its own last image: `moved`, `turned`. */
    viewDrawn: (view: object, moved: boolean, turned: boolean) => drawView(s, view, moved, turned),
    /** The image in hand wants the pool's light, whether or not its pass can be encoded. */
    wanted() {
      if (!s.drawn) return
      s.drawn.wants = true
      if (moves(s.drawn)) waiting.add(s.drawn)
    },
    /** `view` is let go (`endFlight`): it keeps no other view's light waiting. */
    viewLeft: (view: object) => leave(waiting, views.get(view)),
    /** Whether `view` waits for a light that it wants: its move, its turn, its cells, or the statistics that will tell of them. */
    awaited(view: object) {
      const it = views.get(view)
      return !!it && awaits(it) && (waiting.has(it) || unread.has(it))
    },
    /** The views it holds anything for, read by the tests: none at rest. */
    get kept() {
      return waiting.size
    },
    /** The view the image in hand is drawn for, none where none was named. */
    get drawn() {
      return s.drawn
    },
    /** The pass of `frame` is encoded, and took `change`; `told`, whether a buffer was free to carry its statistics back. */
    encoded: (frame: number, change: Taken, told: boolean) => encodePass(s, frame, change, told),
    /** Whether no statistics tell of the pass of `frame`, all buffers in flight. No image is drawn for them: they are copied once one is back (`told`). */
    untold: (frame: number) => frame > s.counted,
    /** The statistics are copied after the pass of `frame`. */
    told(frame: number) {
      s.counted = frame
    },
    /** The statistics of the pass of `frame` are back: the cells given since the last ones are of the views that drew meanwhile. */
    read(frame: number, reading: PoolReading) {
      claimCells(unread, waiting, frame, reading.given !== s.given)
      s.given = reading.given
      judge(world, frame, reading.oldest)
      judgeViews(waiting, frame, reading)
    },
    /** Whether what the world changed is not settled, or what a view waits for: its move, its turn, the cells its images opened. */
    open: () => isOpen(s),
    /** Whether `view` is to be drawn again for this pool's light. */
    waits: (view: object) => viewWaits(s, asked, view),
  }
}
