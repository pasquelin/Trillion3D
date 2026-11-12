/**
 * THE PLACEMENTS A FRAME'S DIFF WALKS (`castDiff.ts`, `castDiffWgsl.ts`). The reference invalidates the
 * instances its scene's updates name — moved, added, removed — and walks no other; the diff of the
 * boxes and the instances' state per view walk here the placements whose box, world, word or arrival
 * may have changed since each last ran, as the writers of those list them:
 * - the roots pass, the roots whose boxes it derived (`RootBoxesGpu.derived`,
 *   `../../../placement/roots/rootBoxes.ts`): the boxes the diff compares and the worlds whose digest it
 *   takes; every root once it derives them all, or once a world moved that it could not follow;
 * - the words' upload (`rootWords.ts`), the runs of words it wrote and the placements its count moved
 *   over (`noteWords`); every placement with a buffer made anew (`walkEvery`);
 * - the placements past those the state last followed, which it starts to track (a root that joins is
 *   named to the roots pass, which derives its box for the diff);
 * - the arrivals the state per view has not told yet, read where they stand (`markArrivals`).
 * A memory made anew, views of another count, or a walk whose image was dropped unsubmitted
 * (`walkPending`), walk every placement; a run of the state counts once submitted (`pendingState`),
 * so the run that clears the transitions another set is never lost with an image. A placement none
 * of them lists is one either kernel leaves as it is — its box, world, word and arrival those it was last
 * walked with, its state per view holding no transition to clear —: it appends nothing and rewrites
 * its memory with the words it holds. The walk of the listed placements is the walk of every one,
 * word for word (`castDiffListed.test.ts`).
 */
import { createChangedRuns, type ChangedRuns } from '../../../geometry/residency/ranges.ts'
import { movedList, takeMoved, type MovedList } from '../../../placement/roots/rootMoves.ts'

/** The runs of the state per view an event owes: the one that sets its transitions, the one that clears them. */
const STATE_RUNS = 2

/** What the CPU follows of the diff and of the instances' state per view between their runs, beside
 *  the shadow changes (`castChanges.ts`). */
export function createCastFollow() {
  return {
    /** The placements and the world writes the diff last followed, and whether a word was written
     *  since: a change the diff has still to name. */
    followedRoots: 0,
    followedWrites: 0,
    owed: false,
    /** The runs the state per view is still owed — two after a word was written, the placements or
     *  the views moved: the run, then the one that clears the transitions it set —, and the placements
     *  and views it last followed. */
    stateOwed: 0,
    stateFollowedRoots: 0,
    stateFollowedViews: 0,
    /** The placements the next diff walks besides the boxes the roots pass derived, taken when it
     *  runs; those the state walks, kept until it owes no run. Every one at first. */
    named: movedList(),
    stateNamed: movedList(),
    /** The frame's walk: the lists and the arrivals, each placement once. */
    walk: createChangedRuns(),
    /** A walk was taken and the command buffer that carries it not submitted yet (`walkSubmitted`):
     *  the next walk that finds it so — an image dropped, the walk with it — walks every placement,
     *  as the walk of every one would have named what the lost one took. */
    walkPending: false,
    /** That walk runs the state per view: its run counts once submitted, a dropped one is owed again.
     *  Counted at its encoding, a dropped run left the transitions the next one set to no run that
     *  clears them, and a later walk of other placements kept them set. */
    pendingState: false,
  }
}
type CastFollow = ReturnType<typeof createCastFollow>

/** A run of the state per view done: its list forgotten once it owes no run. */
function stateRan(f: CastFollow) {
  f.stateOwed--
  if (f.stateOwed <= 0) clearList(f.stateNamed)
}

/** The command buffer that carries the last walk was submitted (`commitOnSubmit`): its state run
 *  counts. Whether it ran the state, whose arrivals are then told (`mobilityArrivals.ts`). */
export function walkSubmitted(f: CastFollow) {
  const ran = f.pendingState
  f.walkPending = false
  f.pendingState = false
  if (ran) stateRan(f)
  return ran
}

/** What a frame asks of the kernels: the placements, whether the diff runs, whether the state does. */
type CastWalkAsk = { roots: number; diff: boolean; state: boolean }

/** Placements `[from, to)` noted in `list`, unless it names every one. */
function noteRanks(list: MovedList, from: number, to: number) {
  if (list.whole) return
  for (let rank = from; rank < to; rank++) list.ranks.mark(rank)
}

/** The words of placements `[first, first + count)` were written: both kernels walk them. */
export function noteWords(follow: CastFollow | undefined, first: number, count: number) {
  if (!follow) return
  noteRanks(follow.named, first, first + count)
  noteRanks(follow.stateNamed, first, first + count)
}

/** Every word written anew, the state per view of the buffer gone: both kernels walk every placement. */
export function walkEvery(follow: CastFollow | undefined) {
  if (!follow) return
  follow.named.whole = true
  follow.stateNamed.whole = true
}

/** `list` naming nothing. */
function clearList(list: MovedList) {
  list.whole = false
  list.ranks.clear()
}

/**
 * The CPU's side of a frame's ask (`followRoots`): `fresh`, the memory made anew; `wrote`, a word was
 * written; `roots`, `written` and `views`, the placements, the roots pass's writes and the views now.
 * Whether the diff runs: a world written since it last ran, a word written, the roots moved, or a
 * memory made anew. The state per view owes its runs where a word was written or the placements or
 * the views moved: the placements past those it followed start to be tracked, and every one turns
 * with a view of another count.
 */
export function askCasts(
  f: CastFollow,
  fresh: boolean,
  wrote: boolean,
  roots: number,
  written: number,
  views: number,
) {
  if (fresh) walkEvery(f)
  if (wrote) f.owed = true
  const diff = fresh || f.owed || f.followedRoots !== roots || f.followedWrites !== written
  if (fresh || wrote || f.stateFollowedRoots !== roots || f.stateFollowedViews !== views) {
    if (f.stateFollowedViews !== views) f.stateNamed.whole = true
    noteRanks(f.stateNamed, f.stateFollowedRoots, roots)
    f.stateOwed = STATE_RUNS
    f.stateFollowedRoots = roots
    f.stateFollowedViews = views
  }
  return diff
}

/** `list`'s placements marked in `into`, and taken from it: whether it named every one. */
function takeInto(list: MovedList | undefined, into: ChangedRuns) {
  if (!list) return false
  const ranks = takeMoved(list)
  if (!ranks) return true
  for (let k = 0; k < ranks.length; k++) into.mark(ranks[k])
  return false
}

/** `list`'s placements marked in `into`, kept in it: whether it names every one. */
function markKept(list: MovedList, into: ChangedRuns) {
  if (list.whole) return true
  const { count, pairs } = list.ranks.runs()
  for (let run = 0; run < count; run++)
    for (let rank = pairs[2 * run]; rank <= pairs[2 * run + 1]; rank++) into.mark(rank)
  return false
}

/**
 * The placements a frame's kernels walk, increasing, each once — a view the next walk overwrites —,
 * or every placement (`undefined`). With `ask.diff`: the boxes the roots pass derived (`derived`, a root
 * that joins among them: every send names it to the pass) and the diff's own list, taken; with
 * `ask.state`: the state's list, kept while it owes runs; either way the arrivals `arrivals` marks.
 * Both kernels walk the one list: a placement one of them did not need is one it leaves as it is.
 */
export function takeCastWalk(
  f: CastFollow,
  derived: MovedList | undefined,
  ask: CastWalkAsk,
  arrivals: (into: ChangedRuns) => void,
) {
  const { walk } = f
  if (f.walkPending) walkEvery(f)
  let every = false
  if (ask.diff) {
    const boxes = takeInto(derived, walk)
    every = takeInto(f.named, walk) || boxes
  }
  if (ask.state) every = markKept(f.stateNamed, walk) || every
  if (every) {
    walk.clear()
    return undefined
  }
  arrivals(walk)
  return walk.take()
}

/** The kernels of `ask` encoded: the diff's followed placements and world writes (`written`)
 *  remembered, the walk and its state run pending until its command buffer is submitted. */
export function castsWalked(f: CastFollow, ask: CastWalkAsk, written: number) {
  f.walkPending = true
  f.pendingState = ask.state
  if (ask.diff) {
    f.followedRoots = ask.roots
    f.followedWrites = written
    f.owed = false
  }
}
