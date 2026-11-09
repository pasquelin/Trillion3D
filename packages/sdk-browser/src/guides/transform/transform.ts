import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { trackTransformDrag } from './transformDrag.ts'
import {
  buildTransformHandles,
  handleShare,
  type TransformPart,
  type TransformStyle,
} from './transformHandles.ts'
import { showParts } from './transformFacing.ts'
import { createHandlePick } from './transformPick.ts'
import { handleScreenSize } from './transformView.ts'
import type { GuideHandle, Guides } from '../guideSet.ts'
import type { ViewRect } from '../../session/world/views.ts'
import { createListeners, type Listeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import type {
  DragStart,
  TransformHandle,
  TransformMode,
  TransformSnap,
  TransformSpace,
} from './transformMath.ts'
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
   *  The whole canvas when unset. @defaultValue undefined */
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
type TransformState = {
  object: Object3D | null
  mode: TransformMode
  space: TransformSpace
  size: number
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
    addEventListener: (type: TransformEvent, listener: () => void) =>
      void heard[type].subscribe(listener),
    removeEventListener: (type: TransformEvent, listener: () => void) =>
      void heard[type].unsubscribe(listener),
    clear() {
      for (const listeners of Object.values(heard)) listeners.clear()
    },
  }
}

type Parts = ReturnType<typeof buildTransformHandles>

/** What draws the handles of the mode shown as guides of the foreground, their faces flat in their
 *  colours and their lines `stemWidth` wide (`Guides.add`), read again from their parts — none while
 *  no object holds them: the mode's group as one guide, and each part that turns with the view
 *  (`showParts`) as one of its own, placed and shown or hidden as it turns. `sync` is called
 *  whenever what they show changed (a mode, a colour, a part of the group shown or hidden). */
function createHandleDrawing(host: TransformHost, parts: Parts, state: TransformState) {
  let drawn: GuideHandle | undefined, seenBy: Camera | undefined
  /** The guides of the parts of the mode drawn that turn with the view, beside them. */
  const turned: { part: TransformPart; guide: GuideHandle }[] = []
  const group = () => parts.groups[state.mode]
  const clear = () => {
    drawn?.remove()
    drawn = undefined
    for (const { guide } of turned) guide.remove()
    turned.length = 0
  }
  return {
    /** Draws the handles of the mode shown anew, for the views of the host's camera alone; none
     *  while no object holds them, nor while the guides hold no room for them (`GUIDE_CEILING`):
     *  picked all the same, drawn again at the next change. */
    sync() {
      clear()
      seenBy = host.camera
      if (!state.object) return
      const layer = { faces: true, foreground: true, camera: seenBy, width: parts.stemWidth }
      try {
        drawn = host.guides.add(group(), layer)
        for (const part of parts.turning)
          if (part.mode === state.mode)
            turned.push({ part, guide: host.guides.add(part.mesh, layer) })
      } catch (error) {
        if (!(error instanceof EngineError) || error.code !== 'GUIDE_CEILING') throw error
        clear()
      }
    },
    /** Whether the host looks through another camera than the one the handles are drawn for. */
    turnedAway: () => host.camera !== seenBy,
    /** Places the drawn handles where they stand now, as guides the control places itself
     *  (`setTransform`) — the parts that turn with the view as they turned, shown or hidden as
     *  they are —: a move asks the world for a frame — the handles are no scene node a move would
     *  dirty —, a pose that stands asks none. */
    place() {
      if (!drawn) return
      const at = group()
      at.updateWorldMatrix(true, false)
      drawn.setTransform(at.matrixWorld)
      for (const { part, guide } of turned) {
        part.mesh.updateWorldMatrix(true, false)
        guide.setTransform(part.mesh.matrixWorld).setVisible(part.mesh.visible)
      }
    },
  }
}

/** The unit direction `camera` sees `point` along: from its eye in a perspective view, its own
 *  in an orthographic one. */
function viewToward(camera: Camera, point: Vector3) {
  const view = camera.getWorldDirection(new Vector3())
  if (camera.projection === 'orthographic') return view
  const eye = camera.getWorldPosition(new Vector3())
  return eye.equals(point) ? view : point.clone().sub(eye).normalize()
}

/** How the handles sit on the object as the camera sees it now, and where a drag starts from. */
function createHandleFit(host: TransformHost, parts: Parts, state: TransformState) {
  const { root } = parts
  const at = new Vector3(),
    turn = new Quaternion(),
    stretch = new Vector3(),
    still = new Quaternion()
  return {
    /** Places, turns and sizes the handles on the object as the camera sees it now; whether a
     *  part of the mode's group was shown or hidden (`showParts`). */
    fit() {
      const { object, mode, space } = state
      if (!object) return false
      host.camera.updateWorldMatrix(true, false)
      object.updateWorldMatrix(true, false)
      object.matrixWorld.decompose(at, turn, stretch)
      root.position.copy(at)
      root.quaternion.copy(space === 'local' || mode === 'scale' ? turn : still)
      const scale = handleScreenSize(host.camera, at, state.size)
      root.scale.set(scale, scale, scale)
      return showParts(host.camera, parts, mode)
    },
    // `press` fits the handles first: `at` and `turn` are the object's world pose now.
    start(handle: TransformHandle, from: Ray): DragStart {
      const { object, mode, space } = state
      const pose = { position: at.clone(), quaternion: turn.clone(), scale: object!.scale.clone() }
      const up = new Vector3(0, 1, 0).applyQuaternion(host.camera.getWorldQuaternion(still.clone()))
      // Toward the object, whatever point was pressed: an outer ring pressed far from the centre
      // turns about the view's axis through the object, as Unreal's and three.js's do.
      const view = viewToward(host.camera, at)
      return { ...pose, mode, handle, space, from, view, up, reach: root.scale.x }
    },
  }
}

/** The handles fitted to the object and drawn: `fit` places them, drawn again where a part was
 *  shown or hidden, or `anew`; `sync` draws them again where they stand; `start` begins a drag. */
function createHandlePlacing(host: TransformHost, parts: Parts, state: TransformState) {
  const drawing = createHandleDrawing(host, parts, state)
  const handleFit = createHandleFit(host, parts, state)
  return {
    start: handleFit.start,
    sync() {
      drawing.sync()
      drawing.place()
    },
    fit(anew = false) {
      if (handleFit.fit() || anew || drawing.turnedAway()) drawing.sync()
      drawing.place()
    },
  }
}

/** What puts the handles on an object, takes them off and changes what a drag does; each gives
 *  back the control `self` names. */
function createTransformActions(
  held: {
    state: TransformState
    fit: (anew?: boolean) => void
    sync: () => void
    drag: ReturnType<typeof trackTransformDrag>
  },
  self: () => TransformControls,
) {
  const { state, fit, sync, drag } = held
  return {
    attach(target: Object3D) {
      if (target !== state.object) drag.end()
      const drawn = state.object !== null
      state.object = target
      fit(!drawn)
      drag.refresh()
      return self()
    },
    detach() {
      drag.end()
      const drawn = state.object !== null
      state.object = null
      if (drawn) sync()
      drag.refresh()
      return self()
    },
    setMode(next: TransformMode) {
      state.mode = next
      fit(true)
      drag.refresh()
      return self()
    },
    setSpace(next: TransformSpace) {
      state.space = next
      fit()
      return self()
    },
    setSize(next: number) {
      const share = handleShare('size', next)
      if (share === state.size) return self()
      drag.resize(share / state.size)
      state.size = share
      // Only the handles' scale moves: placed again, as at each frame (`fit`).
      fit()
      return self()
    },
  }
}

/**
 * A transform control: handles on one object that move, turn or scale it with the mouse, in the
 * world's or the object's own axes, rounded to `snap`, as thick and in the colours the options
 * ask. As Unreal's editor draws its widget, the handles (`helper` marks, `transformHandles.ts`),
 * kept at one screen size, are drawn over the whole image, never in the scene: guides of the
 * foreground (`Guides.add`), after the image's temporal accumulation, so they neither tremble nor
 * sink into an object; and a handle under the pointer wins before the world, picked on the
 * handles alone and lit (`transformPick.ts`, `transformDrag.ts`), before the camera controller
 * hears the press, so an orbit rests while a handle is dragged and resumes after, with no page
 * code. In an orthographic view the parts seen end on or edge on are not drawn (`hideSeenOn`). A
 * drag writes the object's local pose from the world pose it asks for, through its parents.
 * Nothing runs between frames: the handles, and the hover under a still pointer, follow the view
 * after a frame the world drew, and a still scene draws none.
 */
export function createTransformControls(
  host: TransformHost,
  options: TransformControlsOptions = {},
): TransformControls {
  const parts = buildTransformHandles(options)
  const { root } = parts
  const events = createTransformEvents()
  const state: TransformState = {
    object: null,
    mode: options.mode ?? 'translate',
    space: options.space ?? 'world',
    size: options.size === undefined ? 1 / 4 : handleShare('size', options.size),
  }
  const { fit, sync, start } = createHandlePlacing(host, parts, state)
  const pick = createHandlePick(parts.parts, root, parts.pickTolerance, parts.stemWidth)
  const control = {
    object: () => state.object,
    mode: () => state.mode,
    start,
    snap: () => controls.snap,
    fit: () => fit(),
    emit: events.emit,
    repaint: sync,
  }
  const drag = trackTransformDrag(host, parts, control, pick)
  const actions = createTransformActions({ state, fit, sync, drag }, () => controls)
  const unhook = host.onFrame(() => {
    fit()
    drag.follow()
  })
  const controls: TransformControls = {
    snap: { ...options.snap },
    handles: root,
    get object() {
      return state.object
    },
    get dragging() {
      return drag.dragging()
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
    ...actions,
    addEventListener: events.addEventListener,
    removeEventListener: events.removeEventListener,
    dispose() {
      controls.detach()
      unhook()
      drag.dispose()
      events.clear()
    },
  }
  return controls
}
