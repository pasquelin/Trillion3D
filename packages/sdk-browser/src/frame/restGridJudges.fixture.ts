// The rest grid's judges: what a row's ticks drew (`Seen`), judged against the rule alone.
//   R1 REST — every view rests within K images, then stays still.
//   R2 CHANGE — every view that shows the change draws it, at most K images, then rests; a view that
//      draws for no change of its image (woken by another view's move, a capture, another view's
//      resource) is RED; a view that draws for a scene change it does not show, naming it, is LISTED
//      with the images it paid (the engine draws every view on a scene write: proving a change cannot
//      reach a view is an option, not the rule); a first image later than the next tick is LISTED
//      with its delay (a program made after the change is swapped in; the in-motion rows hold that
//      no tick goes without one); a module's code the change fetched and that arrived during the row
//      draws the views again once, the view drawn on without it before (`frame/slots/run.ts`): that
//      image, one a code, is LISTED with the code's family, never counted in K.
//   R3 NO-OP — no view draws an image.
//   RA ANIMATED — while a setting whose meaning says the image animates is on, every view is drawn
//      at every tick, and once K has passed for the term the engine declares of it alone: anything
//      else still drawn then is RED (the grain must not keep the shadows awake).
// A capture's own images (`aside:-1`) are its work, never another view drawn; its images beyond one
// a tick are LISTED with their number and tick. A view that never rests, drawn at its last tick by a
// term that draws every image, is noted undeclared: nothing the row wrote says its image animates.
import { CAUSE, EVERY_IMAGE_TERMS } from '../diagnostic/why/names.ts'
import { rowOf, type Seen, type ViewSeen } from './restGridRows.fixture.ts'

/** Whether `key` names a view a capture draws aside. */
const isCapture = (key: string) => key.startsWith('aside:')

/** R1: every view rests within `k` images, then stays still. */
function judgeRest(id: string, seen: Seen, k: number, rule = 'R1') {
  const over = Object.values(seen.views).some((view) => view.drawn > k)
  const expected = `every view rests within ${k} images, then still for good`
  return rowOf(id, rule, expected, seen, {
    red: over || seen.restFrom < 0,
    notes: undeclaredNotes(seen),
  })
}

/** The notes of the views that show a change: red where one is never drawn (stale) or draws more
 *  than `k` and an image for each code of `arrived` (the families whose code arrived during the
 *  row), listed where those images were drawn or its first image comes after the next tick. */
function shownNotes(seen: Seen, showing: readonly string[], k: number, arrived: readonly string[]) {
  const notes: string[] = []
  let red = false,
    listed = false
  for (const key of showing) {
    const view = seen.views[key]
    if (!view?.drawn) {
      notes.push(`${key} never drawn: stale`)
      red = true
    } else if (view.drawn > k + arrived.length) red = true
    else if (view.drawn > k) {
      notes.push(
        `${key} drew ${view.drawn - k} images past K for the code of [${arrived}] arriving`,
      )
      listed = true
    } else if (view.first > 1) {
      notes.push(`${key} first drawn ${view.first - 1} ticks after the change`)
      listed = true
    }
  }
  return { notes, red, listed }
}

/** Whether `cause` is a change of the scene (`WHY_CAUSES`' first run, to `placementsComposed`):
 *  the page's writes to it and the engine's own moves of it, which every view is drawn for. */
const sceneCause = (cause: string) => CAUSE[cause as keyof typeof CAUSE] <= CAUSE.placementsComposed

/** The notes of the views that do not show it: listed where one draws for a change of the scene
 *  it names, red where one draws naming none (woken by another view, a capture, a resource of
 *  another view); a capture's images beyond one a tick listed. */
function otherNotes(seen: Seen, showing: readonly string[]) {
  const notes: string[] = []
  let red = false,
    listed = false
  for (const [key, view] of Object.entries(seen.views)) {
    if (isCapture(key) && view.extra) {
      notes.push(
        `${key}: the capture drew ${view.extra} images beyond one a tick at t${view.extraAt}`,
      )
      listed = true
    }
    if (showing.includes(key) || isCapture(key) || !view.drawn) continue
    if (view.causes.some(sceneCause)) {
      notes.push(`${key} paid ${view.drawn} images for a scene change it does not show`)
      listed = true
    } else {
      notes.push(`${key} woken by [${view.because}], no change of its image among [${view.causes}]`)
      red = true
    }
  }
  return { notes, red, listed }
}

/** The term that draws every image (`EVERY_IMAGE_TERMS`) `view`'s last image was drawn by, if any. */
function lastTerm(view: ViewSeen) {
  const by = view.drawnBy.at(-1)
  return by && (EVERY_IMAGE_TERMS as readonly string[]).includes(by) ? by : undefined
}

/** Where the world never rested: each view still drawn at its last tick by a term that draws every
 *  image, which nothing the row wrote declares (`restGridDeclared.fixture.ts`). */
function undeclaredNotes(seen: Seen) {
  if (seen.restFrom >= 0) return []
  return Object.entries(seen.views).flatMap(([key, view]) => {
    const term = lastTerm(view)
    return term && view.last === seen.ticks
      ? [
          `${key} drawn at every image for ${term}: undeclared, nothing the row wrote says its image animates`,
        ]
      : []
  })
}

/**
 * R2: the views of `shows` — 'all', every view drawn but a capture's — draw the change, at most `k`
 * images each and one for each code of `arrived` (`shownNotes`), then every view rests; the other
 * views are judged by `otherNotes`. `shows` empty: a change no view shows.
 */
export function judgeChange(
  id: string,
  seen: Seen,
  k: number,
  shows: readonly string[] | 'all',
  arrived: readonly string[] = [],
) {
  const showing = shows === 'all' ? Object.keys(seen.views).filter((key) => !isCapture(key)) : shows
  const shown = shownNotes(seen, showing, k, arrived),
    other = otherNotes(seen, showing)
  const who = showing.length ? `${showing.join(', ')} drawn` : 'no view shows it'
  const expected = `${who}, at most ${k} images, then still; no view drawn with no cause of its own`
  const rule = showing.length ? 'R2' : 'R2 (no view shows it)'
  return rowOf(id, rule, expected, seen, {
    red: shown.red || other.red || seen.restFrom < 0,
    listed: shown.listed || other.listed,
    notes: [...shown.notes, ...other.notes, ...undeclaredNotes(seen)],
  })
}

/**
 * RA: while what the row wrote animates the image — a setting whose meaning says so, `term` the
 * one the engine declares of it (`EVERY_IMAGE_TERMS`) —, every view but a capture's is drawn at
 * every tick, and from the tick after `k` by `term` alone: any other reason still drawing a view
 * then is red, named. `k` 0: nothing but the animation from the first tick (the value written
 * again).
 */
export function judgeAnimated(id: string, seen: Seen, k: number, term: string) {
  const notes: string[] = []
  const views = Object.entries(seen.views).filter(([key]) => !isCapture(key))
  for (const [key, view] of views) {
    const ticks = new Set(view.drawnAt).size
    if (ticks < seen.ticks) notes.push(`${key} drawn at ${ticks} ticks of ${seen.ticks}`)
    const others = view.drawnBy.filter((by, at) => view.drawnAt[at] > k && by !== term)
    if (others.length)
      notes.push(`${key} drawn past t${k} for [${[...new Set(others)]}] beside ${term}`)
  }
  if (!views.length) notes.push('no view drawn')
  const from = k ? `from t${k + 1}` : 'from t1'
  const expected = `every view drawn at every tick of ${seen.ticks}, ${from} for ${term} alone`
  return rowOf(id, 'RA', expected, seen, { red: notes.length > 0, notes })
}

/** R2, where a change makes the image move for as long as it lasts: each view of `shows` draws
 *  at every tick while it does (the rule's exception: an image that changes at every tick). */
export function judgeMoving(id: string, seen: Seen, shows: readonly string[]) {
  const wrong = shows.some((key) => (seen.views[key]?.drawn ?? 0) < seen.ticks)
  const expected = `${shows.join(', ')} drawn at every tick while the image moves`
  return rowOf(id, 'R2 (moving)', expected, seen, { red: wrong })
}

/** R2, once what moved the image stood still: every view rests within `k` images. */
export const judgeStood = (id: string, seen: Seen, k: number) =>
  judgeRest(id, seen, k, 'R2 (stood)')

/** R3: no view draws an image, each still from the next tick; one drawn with no cause of its own
 *  says what woke it. */
export function judgeNoOp(id: string, seen: Seen, rule = 'R3') {
  const drawn = Object.entries(seen.views).filter(([, view]) => view.drawn > 0)
  const notes = drawn.map(([key, view]) =>
    view.causes.length ? `${key} drawn for [${view.causes}]` : `${key} woken by [${view.because}]`,
  )
  const expected = 'no image in any view, every view still from t1'
  return rowOf(id, rule, expected, seen, { red: drawn.length > 0 || seen.restFrom !== 1, notes })
}

/**
 * R1 at an opening. What loads while a world opens — its first cut, its metrics, its textures, its
 * sky — lands at images the engine records as changes of each view (`changed`, `lastChanges`): a
 * view's convergence counts from its last one. Each view draws at most `k` images from its last
 * change on (the change's own image included), then stays still.
 */
export function judgeOpening(id: string, seen: Seen, k: number, changed: Record<string, number>) {
  const keys = Object.keys(changed).filter((key) => seen.views[key])
  const after = (key: string) =>
    seen.views[key].viewImages.filter((image) => image >= changed[key]).length
  const over = keys.some((key) => after(key) > k)
  const expected = `every view draws at most ${k} images from its last change, then still for good`
  const notes = keys.map(
    (key) => `${key} changed last at its image ${changed[key]}, ${after(key)} from it`,
  )
  return rowOf(id, 'R1', expected, seen, {
    red: over || seen.restFrom < 0,
    notes: [...notes, ...undeclaredNotes(seen)],
  })
}
