import { Group, type Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { guidesGate, type Guides } from '../guideSet.ts'
import type { ViewRect } from '../../../session/world/views.ts'
import { createListeners, type Listeners } from '../../../../../sdk-core/src/runtime/listeners.ts'
import { families } from '../../../session/host/families.ts'
import {
  handleShare,
  transformLook,
  type TransformLook,
  type TransformStyle,
} from './transformStyle.ts'
import type { TransformMode, TransformSnap, TransformSpace } from './transformMath.ts'

/** What a transform control needs of a world or of one of its views: `createWorld` and
 *  `world.addView` return one. */
export type TransformHost = {
  /** The canvas the pointer presses on. */
  readonly canvas: HTMLCanvasElement
  /** The camera the canvas is seen through: the handles are sized and drawn for it alone, in the
   *  views that look through it (`GuideLayer.camera`); set another and they follow it. */
  readonly camera: Camera
  /** The guides the handles are drawn as, in the foreground (`Guides.add`). */
  readonly guides: Guides
  /** Runs `hook` after each frame drawn; returns what stops it. */
  onFrame(hook: () => void): () => void
  /** The rectangle of `canvas` the camera is seen through, CSS pixels from its top left — a view
   *  over a part of the canvas (`world.viewport`, `WorldView.viewport`), as three.js's
   *  `TransformControls` reads the pointer in its viewport —: the pointer is read in it, and one
   *  outside it is left alone, so the controls of four views on one canvas each hear their own.
   *  The whole canvas when unset. */
  readonly viewport?: ViewRect
}

/** What `controls.transform` may be told; every field is optional: how the handles look as well
 *  (`TransformStyle`). */
export interface TransformControlsOptions extends TransformStyle {
  /** Move, turn or scale; `'translate'` by default. */
  mode?: TransformMode
  /** Handles along the world axes or the object's own; `'world'` by default. */
  space?: TransformSpace
  /** Steps each drag is rounded to; none by default. */
  snap?: TransformSnap
  /** The handles' length as a share of the canvas height, the same wherever the object stands; a quarter by default. */
  size?: number
}

/** The events a transform control emits: every pose it writes, and the start and end of a drag. */
export type TransformEvent = 'change' | 'dragStart' | 'dragEnd'

/** What `controls.transform` returns: the handles, the object they are on and what a drag does. */
export interface TransformControls {
  /** Steps drags are rounded to: `{ translate, rotate, scale }`, each optional. */
  snap: TransformSnap
  /** The group of the handles — a `helper` mark —, drawn as guides of the foreground while
   *  attached, never in the scene. */
  readonly handles: Object3D
  /** The object the handles are on, or `null`. */
  readonly object: Object3D | null
  /** True while a handle is being dragged. */
  readonly dragging: boolean
  /** What a drag does: `'translate'`, `'rotate'` or `'scale'`. */
  readonly mode: TransformMode
  /** `'world'` or `'local'` axes. */
  readonly space: TransformSpace
  /** The handles' length as a share of the canvas height (`TransformControlsOptions.size`). */
  readonly size: number
  /** Puts the handles on `target`, drawn from now on; a drag under way ends first (`dragEnd`).
   *  @param target - The object to move. */
  attach(target: Object3D): TransformControls
  /** Takes the handles off their object, drawn no more; a drag under way ends first. */
  detach(): TransformControls
  /** Moves, turns or scales from now on. @param next - The mode. */
  setMode(next: TransformMode): TransformControls
  /** Handles along the world's axes or the object's own. @param next - The space. */
  setSpace(next: TransformSpace): TransformControls
  /** Handles `next` of the canvas height long from now on, fitted again at once — a drag under
   *  way scales by the handles as they show —; `INVALID_TRANSFORM_HANDLES` for no share.
   *  @param next - The share, above 0. */
  setSize(next: number): TransformControls
  /** Calls `listener` on each event of `type`. */
  addEventListener(type: TransformEvent, listener: () => void): void
  /** Stops calling `listener` on events of `type`. */
  removeEventListener(type: TransformEvent, listener: () => void): void
  /** Takes the handles off, drawn no more, and every listener off the canvas. */
  dispose(): void
}

/** The object the handles are on, what a drag does, the axes it reads and the handles' length as a
 *  share of the canvas height. */
export type TransformState = {
  object: Object3D | null
  mode: TransformMode
  space: TransformSpace
  size: number
}

/** What a control holds for its family to give it a body (`transformCode.ts`): its host and
 *  options, their look checked, the handles' group, its state, its events and itself. */
export type TransformHeld = {
  host: TransformHost
  options: TransformControlsOptions
  look: TransformLook
  root: Group
  state: TransformState
  emit: (type: TransformEvent) => void
  /** Tells every listener of `type` from the engine's own work, what one throws handed to
   *  `report` and the next told all the same (`Listeners.tell`). */
  tell: (type: TransformEvent, report: (error: unknown) => void) => void
  controls: TransformControls
}

/** A control's body, made by its family (`startTransformControl`): what it does to put the handles
 *  on an object, take them off or change what a drag does, each checked first; its drag; its end,
 *  which ends a drag under way and takes the handles off the image. */
export type TransformWork = {
  actions: {
    attach(target: Object3D): void
    detach(): void
    setMode(next: TransformMode): void
    setSpace(next: TransformSpace): void
    setSize(share: number): void
  }
  dragging(): boolean
  dispose(): void
}

/** The listeners of each event, and how a page hears them. */
function createTransformEvents() {
  const heard: Record<TransformEvent, Listeners> = {
    change: createListeners(),
    dragStart: createListeners(),
    dragEnd: createListeners(),
  }
  return {
    emit: (type: TransformEvent) => heard[type].emit(),
    tell: (type: TransformEvent, report: (error: unknown) => void) => heard[type].tell(report),
    addEventListener: (type: TransformEvent, listener: () => void) =>
      void heard[type].subscribe(listener),
    removeEventListener: (type: TransformEvent, listener: () => void) =>
      void heard[type].unsubscribe(listener),
    clear() {
      for (const listeners of Object.values(heard)) listeners.clear()
    },
  }
}

/** A control's body to come (`TransformWork`): asked of the family now — made at once once it has
 *  arrived, else when it arrives, unless the control was disposed meanwhile —, and asked again by
 *  the next action after a refusal (told on the world's error channel). Until it is made, an action
 *  only writes the state it reads then (`record`). While the guides module's part `transform` is off
 *  on the world's guides (`GuidesGate.transform`) none is asked, nor its code fetched: the part's
 *  stop lets the body go — its handles off the image and out of `root`, its listeners off the
 *  canvas, what the page set kept —, its start asks one again, made as the control stands then. */
function transformBody(held: TransformHeld) {
  const { state, root } = held
  // The guides module's word on the guides the handles are drawn as; none for guides no world holds.
  const gate = guidesGate(held.host.guides)
  let work: TransformWork | undefined,
    asking = false,
    disposed = false
  const may = () => !disposed && gate?.transform !== false
  const begin = (code: { startTransformControl: (held: TransformHeld) => TransformWork }) => {
    if (!work && may()) work = code.startTransformControl(held)
  }
  const ask = () => {
    if (work || asking || !may()) return
    const arrived = families.transformControls.get()
    if (arrived) return begin(arrived)
    asking = true
    // Asking no more the moment the code lands or is refused, before the body is tried: a start
    // that falls right after a landing the part's stop refused asks again.
    const landed = () => void (asking = false)
    void families.transformControls.load().then((code) => (landed(), begin(code)), landed)
  }
  const record: TransformWork['actions'] = {
    attach: (target) => void (state.object = target),
    detach: () => void (state.object = null),
    setMode: (next) => void (state.mode = next),
    setSpace: (next) => void (state.space = next),
    setSize: (share) => void (state.size = share),
  }
  const body = {
    /** A body asked, at the control's making and the part `transform`'s start (`TransformLife`). */
    start: ask,
    /** The actions of the body, or the record of them until it is made. */
    actions: () => (ask(), work?.actions ?? record),
    dragging: () => work?.dragging() ?? false,
    dispose() {
      work?.dispose()
      disposed = true
      if (listed) gate?.controls.delete(listed)
      gate?.kept.delete(body)
    },
    /** The part `transform` stopped: the body let go — its drag ended and its handles taken off
     *  while it still holds them —, then its group emptied, what the page set kept. Whether it had
     *  one or had one on its way — its code asked, not arrived yet —, which the guides then hold
     *  until the start (`GuidesGate.kept`). */
    stop() {
      const made = work
      work = undefined
      made?.dispose()
      root.clear()
      return made !== undefined || asking
    },
  }
  // Listed weakly, held by the control alone: one the page drops with no body is let go
  // (`GuidesGate.controls`).
  const listed = gate?.controls.add(body)
  return body
}

/**
 * A transform control: handles on one object that move, turn or scale it with the mouse, in the
 * world's or the object's own axes, rounded to `snap`, as thick and in the colours the options
 * ask — checked at once, the look refused by name (`transformLook`). As Unreal's editor draws its
 * widget, the handles (`transformHandles.ts`), kept at one screen size, are drawn over the whole
 * image, never in the scene: guides of the foreground (`Guides.add`), after the image's temporal
 * accumulation, so they neither tremble nor sink into an object; and a handle under the pointer
 * wins before the world, picked on the control's own guides by the guides' pick and lit
 * (`transformPick.ts`, `transformDrag.ts`), before the camera controller hears the press, so an
 * orbit rests while a handle is dragged and resumes after, with no page code. In an orthographic
 * view the parts seen end on or edge on are not drawn (`showParts`). A drag writes the object's
 * local pose from the world pose it asks for, through its parents. Nothing runs between frames:
 * the handles, and the hover under a still pointer, follow the view after a frame the world drew,
 * and a still scene draws none. Their body — the handles built, drawn, picked and dragged — is a
 * family fetched by the first control (`transformCode.ts`): until it arrives, `handles` is an
 * empty group, nothing is drawn nor taken, and what the page sets is kept and drawn once it has —
 * a frame or so later. So it stands too while its world's guides module, or the module's part
 * `transform`, is off: made and set all the same, no code fetched, drawn once the part runs.
 */
export function createTransformControls(
  host: TransformHost,
  options: TransformControlsOptions = {},
): TransformControls {
  const look = transformLook(options)
  const state: TransformState = {
    object: null,
    mode: options.mode ?? 'translate',
    space: options.space ?? 'world',
    size: options.size === undefined ? 1 / 4 : handleShare('size', options.size),
  }
  const events = createTransformEvents()
  const root = new Group()
  const controls: TransformControls = {
    snap: { ...options.snap },
    handles: root,
    get object() {
      return state.object
    },
    get dragging() {
      return body.dragging()
    },
    get mode() {
      return state.mode
    },
    get space() {
      return state.space
    },
    get size() {
      return state.size
    },
    attach: (target) => (body.actions().attach(target), controls),
    detach: () => (body.actions().detach(), controls),
    setMode: (next) => (body.actions().setMode(next), controls),
    setSpace: (next) => (body.actions().setSpace(next), controls),
    setSize: (next) => (body.actions().setSize(handleShare('size', next)), controls),
    addEventListener: events.addEventListener,
    removeEventListener: events.removeEventListener,
    dispose() {
      controls.detach()
      body.dispose()
      events.clear()
    },
  }
  const { emit, tell } = events
  const body = transformBody({ host, options, look, root, state, emit, tell, controls })
  body.start()
  return controls
}
