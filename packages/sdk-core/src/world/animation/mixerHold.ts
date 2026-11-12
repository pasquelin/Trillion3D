// A far rig that keeps its pose: while the view of its scene draws every point of the pose last
// written within half a pixel of the true pose (`poseHold.ts`), a mixer's frame only advances its
// actions' times — nothing sampled, blended or written, so no world matrix nor skinning palette
// downstream moves. Decided again each frame from the current view; any change of the actions'
// state, of the rig's parent or of the scene's structure writes the true pose.
import type { Object3D } from '../object/object3d.ts'
import { placeInClip, type Clip } from './clip.ts'
import { CLIP_AT, GOAL, handed } from './handOver.ts'
import type { Action, Mixer } from './mixer.ts'
import { rigReach, type RigReach } from './rigLevers.ts'
import { BLEND_SIN, holdTables, type HoldTable } from './poseHold.ts'
import { lastAtMost } from '../../../../math/src/scalar/search.ts'
import { screenErrorBound } from '../../lod/screenErrorBound.ts'
import { objectEdits } from '../../scene/core/nodeEdits.ts'
import { dotScalar3, dotVector3Xyz } from '../../../../math/src/vector/vector.ts'
import { maxStretch } from '../../../../math/src/projection/projectionOracles.ts'

/** The most a held point may stray from where the true pose draws it, in pixels: under one
 *  pixel's half, it lands on the same pixel centre or the next. */
const MOST_PIXELS = 0.5

/** The camera a scene is drawn through: its eye and unit forward axis in world space, its focal
 *  length in pixels (`focalPixels`, the larger axis), near plane and clip-w weight (1
 *  perspective, 0 orthographic, `screenErrorBound`). */
type HoldView = {
  readonly eye: ArrayLike<number>
  readonly forward: ArrayLike<number>
  readonly focal: number
  readonly near: number
  readonly perspective: number
}

const views = new WeakMap<Object3D, () => HoldView | null>()
/** The view `scene` is drawn in, read by its mixers each frame (`null`: none, every frame
 *  written): what a world registers for its scene. */
export function viewScene(scene: Object3D, view: (() => HoldView | null) | null) {
  if (view) views.set(scene, view)
  else views.delete(scene)
}

/** While `advanceMixers` walks a frame (`walking`), each scene's view read once (`holdWalk`): the
 *  walk's number, and each scene's view with the walk it was read in, the record written over
 *  from frame to frame — V8 makes a `Map` a new table at each `clear`, a frame's garbage for a
 *  world whose mixers play. */
let walking = false,
  walk = 0
const seen = new WeakMap<Object3D, { walk: number; view: HoldView | null }>()
/** Starts or ends a frame's walk of the mixers: inside, a scene's view is read once. */
export function holdWalk(on: boolean) {
  walking = on
  // A small integer, never boxed, however long the world runs.
  if (on) walk = (walk + 1) & 0x3fffffff
}

/** The view registered for the scene `root` hangs under. */
function viewOf(root: Object3D) {
  let top = root
  while (top.parent) top = top.parent
  if (!walking) return views.get(top)?.() ?? null
  const read = seen.get(top)
  if (read?.walk === walk) return read.view
  const view = views.get(top)?.() ?? null
  if (read) {
    read.walk = walk
    read.view = view
  } else seen.set(top, { walk, view })
  return view
}

/** Where each action's pose stands in its table (`HoldTable`): its lap (`placeOf`), the integrals at
 *  its clip time, and the interval it was found in, where the next read starts. */
type Placement = {
  lap: number[]
  moved: number[]
  turned: number[]
  leaps: number[]
  hint: number[]
}
const placement = (): Placement => ({ lap: [], moved: [], turned: [], leaps: [], hint: [] })

/** One playing action as the last update left it. */
type Played = {
  action: Action
  weight: number
  scale: number
  loop: Action['loop']
  mode: Action['blendMode']
  time: number
}

/** A mixer's state at its last update: its playing actions as they were — weight, speed, loop,
 *  blend, time —, its root's parent, the scene's edit count; the tables of its clips, where the
 *  pose last written stands in them (`at`, read when `placed`) and where the true pose of this
 *  frame stands (`next`, read when `ready`); `steady` while this frame changed none of it. */
type Hold = {
  count: number
  /** The playing actions as they were, the first `count` of them (entries are reused). */
  played: Played[]
  parent: Object3D | null
  edits: number
  clips: Clip[]
  reach: RigReach | null
  /** The rig `reach` was read from, to tell a scene edit that touched it from one that did not. */
  rig: Rig | null
  /** The tables of its clips once read (`holdTables`: `null` when an action is additive). */
  tables: HoldTable[] | null | undefined
  at: Placement
  placed: boolean
  next: Placement
  ready: boolean
  steady: boolean
  /** Frames held since the pose was written; frames left to write without asking (`WAITS`). */
  held: number
  wait: number
}
const holds = new WeakMap<Mixer, Hold>()

/** `holdFrame`'s answers: write the true pose, hold, or write it and record nothing (no view, or
 *  a rig the view keeps far from holding, `WAITS`). */
export const WRITE = 0,
  HELD = 1,
  UNRECORDED = 2
/** How many frames a rig whose pose strays `p` pixels a frame is written without being asked
 *  whether it holds: `2 log₂(p / MOST_PIXELS)`, at most `WAITS`. Writing is always the true pose;
 *  a view that brings the rig closer to holding is only found that much later. */
const WAITS = 30

/**
 * This frame of `mixer`, `seconds` long: `HELD` when its actions' state is the last update's and
 * the pose last written stays within `MOST_PIXELS` of the true pose at the current view — each
 * playing action then advanced by `seconds`, as `advance` would, and nothing else done. Else
 * `WRITE`, or `UNRECORDED`.
 */
export function holdFrame(mixer: Mixer, actions: readonly Action[], seconds: number) {
  const hold = holds.get(mixer)
  if (hold && hold.wait > 0) {
    hold.wait--
    return UNRECORDED
  }
  const root = mixer.root,
    view = viewOf(root)
  if (!view) return UNRECORDED
  if (!hold) return WRITE
  hold.steady = hold.ready = false
  if (!unchanged(hold, actions, root)) return WRITE
  if (hold.tables === undefined) hold.tables = tablesOf(hold, root)
  const tables = hold.tables
  if (!tables || !(hold.count > 0)) return WRITE
  if (!hold.placed) placeWritten(hold, tables)
  hold.steady = true
  lag(hold, tables, root, view, hold.at, seconds, hold.next)
  const pixels = drift.pixels
  hold.ready = pixels !== FAR
  if (pixels < MOST_PIXELS) {
    hold.steady = hold.ready = false
    for (let i = 0; i < hold.count; i++) {
      const played = hold.played[i],
        action = played.action
      // Its clock moved in place (`Action._timeTo`): a number handed to its setter is boxed.
      played.time = handed[GOAL] = action._time + seconds * action._timeScale
      action._timeTo()
    }
    hold.held++
    return HELD
  }
  // A lap's end or a leap says nothing of the view: only a bound found too large does.
  const perFrame = pixels / (hold.held + 1)
  if (perFrame > MOST_PIXELS && pixels < Number.MAX_VALUE)
    hold.wait = Math.min(WAITS, Math.floor(2 * Math.log2(perFrame / MOST_PIXELS)))
  return WRITE
}

/** Records `mixer`'s state after an update that wrote its pose. */
export function holdWritten(mixer: Mixer, actions: readonly Action[]) {
  let hold = holds.get(mixer)
  if (!hold) holds.set(mixer, (hold = empty()))
  // A steady frame's actions are the ones recorded, each advanced to where `next` read it.
  let still = hold.steady
  for (let i = 0; still && i < hold.count; i++) still = hold.played[i].action.playingNow
  if (still) {
    for (let i = 0; i < hold.count; i++) hold.played[i].time = hold.played[i].action._time
    // Swapped by hand: an array written to swap them is one made each steady frame.
    const at = hold.at
    hold.at = hold.next
    hold.next = at
    hold.placed = hold.ready
    hold.steady = hold.ready = false
    hold.held = 0
    return
  }
  let count = 0,
    same = true
  for (let k = 0; k < actions.length; k++) {
    const action = actions[k]
    if (!action.playingNow) continue
    const i = count++
    const was = hold.played[i]
    same &&=
      was?.action === action && was.weight === action._weight && was.mode === action.blendMode
    const now = (hold.played[i] ??= {
      action,
      weight: 0,
      scale: 0,
      loop: action.loop,
      mode: action.blendMode,
      time: 0,
    })
    now.action = action
    now.weight = action._weight
    now.scale = action._timeScale
    now.loop = action.loop
    now.mode = action.blendMode
    now.time = action._time
  }
  const parent = mixer.root.parent
  if (parent !== hold.parent || !editsLeaveRig(hold, mixer.root)) hold.reach = null
  if (!same || count !== hold.count || !hold.reach) hold.tables = undefined
  hold.count = count
  hold.parent = parent
  hold.edits = objectEdits()
  hold.placed = hold.steady = hold.ready = false
  hold.held = 0
}

/** Forgets what `mixer`'s last plain update recorded: an update of the rich kind (`mixerRich.ts`)
 *  wrote a pose the record knows nothing of — a layer, a fade —, so the next plain one writes the
 *  true pose before it may hold again. The record stays, the rig's reach read with it. */
export function holdForgotten(mixer: Mixer) {
  const hold = holds.get(mixer)
  if (hold) hold.count = -1
}

function empty(): Hold {
  return {
    count: -1,
    played: [],
    parent: null,
    edits: -1,
    clips: [],
    reach: null,
    rig: null,
    tables: undefined,
    at: placement(),
    placed: false,
    next: placement(),
    ready: false,
    steady: false,
    held: 0,
    wait: 0,
  }
}

/** Whether `actions` play as at the last update, and the rig stands where it did. */
function unchanged(hold: Hold, actions: readonly Action[], root: Object3D) {
  let n = 0
  for (let k = 0; k < actions.length; k++) {
    const a = actions[k]
    if (!a.playingNow) continue
    const was = hold.played[n]
    if (
      n >= hold.count ||
      was.action !== a ||
      a._weight !== was.weight ||
      a._timeScale !== was.scale ||
      a.loop !== was.loop ||
      a.blendMode !== was.mode ||
      a._time !== was.time
    )
      return false
    n++
  }
  return n === hold.count && root.parent === hold.parent && editsLeaveRig(hold, root)
}

/** The nodes under a root, in traversal order, with their names and parents: what a rig's reach
 *  is read from (`rigReach` walks names and children, `reachSkin` the vertices of its meshes). */
type Rig = { nodes: Object3D[]; names: string[]; parents: (Object3D | null)[] }

function rigOf(root: Object3D): Rig {
  const rig: Rig = { nodes: [], names: [], parents: [] }
  root.traverse((node) => {
    rig.nodes.push(node)
    rig.names.push(node.name)
    rig.parents.push(node.parent)
  })
  return rig
}

/** Whether the rig under `root` is the one `rig` records. */
function rigStands(root: Object3D, rig: Rig) {
  let i = 0
  let same = true
  root.traverse((node) => {
    same &&=
      i < rig.nodes.length &&
      rig.nodes[i] === node &&
      rig.names[i] === node.name &&
      rig.parents[i] === node.parent
    i++
  })
  return same && i === rig.nodes.length
}

/** Whether the scene edits since `hold` was recorded (`objectEdits`) left the rig under `root`
 *  as its reach read it: a name or a parent changed elsewhere says nothing of this rig. */
function editsLeaveRig(hold: Hold, root: Object3D) {
  const edits = objectEdits()
  if (edits === hold.edits) return true
  if (!hold.rig || !rigStands(root, hold.rig)) return false
  hold.edits = edits
  return true
}

/** The tables of the actions `hold` records, the rig's reach kept while its clips are the same. */
function tablesOf(hold: Hold, root: Object3D) {
  const clips = hold.played.slice(0, hold.count).map((p) => p.action.clip)
  if (clips.length !== hold.clips.length || clips.some((c, i) => c !== hold.clips[i]))
    hold.reach = null
  hold.clips = clips
  if (!hold.reach) {
    hold.reach = rigReach(root, clips)
    hold.rig = rigOf(root)
  }
  return holdTables(
    root,
    hold.reach,
    clips.map((clip, i) => ({
      clip,
      weight: hold.played[i].weight,
      additive: hold.played[i].mode === 'additive',
    })),
  )
}

/** Where `action`, `place.at` seconds in, stands, written into `place`: its lap (`floor(time /
 *  d)`, each lap played one way) and its clip time, the one the live pose reads (`placeInClip`) —
 *  each number handed in the record, never as one a call takes or gives back (`handOver.ts`). */
function placeOf(action: Action) {
  const time = place.at
  place.lap = Math.floor(time / (action.clip.duration || 1))
  handed[CLIP_AT] = time
  placeInClip(action.clip, action.loop)
  place.at = handed[CLIP_AT]
}
const place = { lap: 0, at: 0 }

/** Reads `table` at clip time `place.at` into `into`'s entry `i`, from the interval it last stood
 *  in. */
function readAt(table: HoldTable, into: Placement, i: number) {
  const t = place.at,
    { times } = table,
    last = times.length - 1
  let j = into.hint[i] ?? 0
  if (!(j <= last && times[j] <= t && (j === last || t < times[j + 1]))) {
    j++
    if (!(j < last && times[j] <= t && t < times[j + 1])) j = lastAtMost(times, t)
  }
  const dt = Math.min(t, times[last]) - times[j]
  into.hint[i] = j
  into.moved[i] = dt > 0 ? table.moved[j] + table.rate[j] * dt : table.moved[j]
  into.turned[i] = dt > 0 ? table.turned[j] + table.turn[j] * dt : table.turned[j]
  into.leaps[i] = table.leaps[j]
}

/** Reads where the pose last written stands in `tables`. */
function placeWritten(hold: Hold, tables: HoldTable[]) {
  for (let i = 0; i < hold.count; i++) {
    place.at = hold.played[i].time
    placeOf(hold.played[i].action)
    hold.at.lap[i] = place.lap
    readAt(tables[i], hold.at, i)
  }
  hold.placed = true
}

/** `lag` when an action leaves its lap: no bound, and `out` left unread. */
const FAR = Infinity

/** What `lag` reads of the drift between two clip times, before any view: the most a point of the
 *  rig moved, its blended rotation's `x` grown, whether a value leaps, whether an action left the
 *  lap of the pose kept; and the pixels it found (`pixels`), a number kept, never one a call
 *  returns. */
type Drift = { moved: number; turned: number; leaped: boolean; far: boolean; pixels: number }
const drift: Drift = { moved: 0, turned: 0, leaped: false, far: false, pixels: 0 }

/**
 * Writes into `drift.pixels` the most pixels a point of the rig is drawn from its true pose at
 * `view` when the pose standing at `from` is kept until each action's time `to` seconds on, read
 * into `out`: `FAR` when an action leaves the lap of `from`, `Infinity` when a value leaps between
 * them or a blended rotation leaves its linear bound. The drift it read stays in `drift`.
 */
function lag(
  hold: Hold,
  tables: HoldTable[],
  root: Object3D,
  view: HoldView,
  from: Placement,
  to: number,
  out: Placement,
) {
  drift.moved = drift.turned = 0
  drift.leaped = drift.far = false
  for (let i = 0; i < hold.count; i++) {
    const action = hold.played[i].action
    place.at = action._time + to * action._timeScale
    placeOf(action)
    if (place.lap !== from.lap[i]) {
      drift.far = true
      drift.pixels = FAR
      return
    }
    out.lap[i] = place.lap
    out.hint[i] = from.hint[i]
    readAt(tables[i], out, i)
    drift.leaped ||= out.leaps[i] !== from.leaps[i]
    drift.moved += Math.abs(out.moved[i] - from.moved[i])
    drift.turned += Math.abs(out.turned[i] - from.turned[i])
  }
  pixelsOfDrift(hold, root, view)
}

/** Writes into `drift.pixels` the pixels `view` draws the drift in `drift` at. */
function pixelsOfDrift(hold: Hold, root: Object3D, view: HoldView) {
  if (drift.far) drift.pixels = FAR
  else if (drift.leaped || !(drift.turned <= BLEND_SIN)) drift.pixels = Number.MAX_VALUE
  else pixelsOf(hold, root, view)
}

/** The nine entries of a world matrix's linear part, the only ones `maxStretch` reads. */
const LINEAR_ENTRIES = [0, 1, 2, 4, 5, 6, 8, 9, 10]
/** Per parent, the linear entries its stretch was last taken from and that stretch. */
const parentStretches = new WeakMap<Object3D, { linear: Float64Array; stretch: number }>()

/** `maxStretch` of `parent`'s world in its record's `stretch`, taken again only when one of its
 *  linear entries changed (`Object.is`: the same bits give the same stretch): the record, never
 *  the number, handed back. */
function parentStretch(parent: Object3D) {
  const m = parent.matrixWorld.elements
  let memo = parentStretches.get(parent)
  if (memo) {
    let same = true
    for (let k = 0; same && k < LINEAR_ENTRIES.length; k++)
      same = Object.is(memo.linear[k], m[LINEAR_ENTRIES[k]])
    if (same) return memo
  } else parentStretches.set(parent, (memo = { linear: new Float64Array(9), stretch: 0 }))
  for (let k = 0; k < LINEAR_ENTRIES.length; k++) memo.linear[k] = m[LINEAR_ENTRIES[k]]
  memo.stretch = maxStretch(m)
  return memo
}

/** Writes into `drift.pixels` the `drift.moved` metres, in the frame of `root`'s parent, as pixels
 *  at `view` (`screenErrorBound`, the cluster cut's certified bound): anywhere in the ball of the
 *  rig's radius (`hold.reach`) about `root`'s origin as the last frame placed it, the parent
 *  stretching lengths by its largest singular value (`maxStretch`, the stretch the cut projects
 *  through). The bound and the vector products are other modules', which take and give numbers. */
function pixelsOf(hold: Hold, root: Object3D, view: HoldView) {
  const moved = drift.moved
  if (!(moved > 0)) {
    drift.pixels = moved === 0 ? 0 : Number.MAX_VALUE
    return
  }
  const m = root.matrixWorld.elements
  const x = m[12] - view.eye[0],
    y = m[13] - view.eye[1],
    z = m[14] - view.eye[2],
    depth = dotVector3Xyz(view.forward, x, y, z),
    lateral = Math.sqrt(Math.max(0, dotScalar3(x, y, z, x, y, z) - depth * depth))
  const pixels = screenErrorBound(
    moved,
    root.parent ? parentStretch(root.parent).stretch : 1,
    lateral,
    depth,
    hold.reach!.radius,
    view.focal,
    view.near,
    view.perspective,
  )
  drift.pixels = pixels < Infinity ? pixels : Number.MAX_VALUE
}
