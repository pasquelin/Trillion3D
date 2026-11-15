/**
 * THE TRANSFORM CONTROL'S FAMILY (`session/host/families.ts`, `transformControls`): a chunk of its
 * own in the CDN bundle, fetched by the first `controls.transform` — a page that makes none
 * downloads none. It holds what the control does once it has a body: its handles built on the
 * group the page already holds (`transformHandles.ts`), drawn as guides of the foreground, fitted
 * to the object at each frame, picked and dragged (`transformPick.ts`, `transformDrag.ts`). The
 * control itself, its options checked, its state and its events, is the core's (`transform.ts`).
 */
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { reportUncaught } from '../../../diagnostic/events/thrown.ts'
import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { Quaternion } from '../../../../../sdk-core/src/world/math/quaternion.ts'
import type { Ray } from '../../../../../sdk-core/src/world/math/volumes.ts'
import { trackTransformDrag } from './transformDrag.ts'
import { buildTransformHandles, type TransformPart } from './transformHandles.ts'
import { showParts } from './transformFacing.ts'
import { createHandlePick } from './transformPick.ts'
import { handleScreenSize } from './transformView.ts'
import { engineGuide, type GuideHandle } from '../guideSet.ts'
import type { TransformHeld, TransformHost, TransformState, TransformWork } from './transform.ts'
import type { DragStart, TransformHandle, TransformMode, TransformSpace } from './transformMath.ts'

type Parts = ReturnType<typeof buildTransformHandles>

/** What a page's `dragEnd` listener throws as the guides module's stop ends a drag: said and gone
 *  past (`reportUncaught`), the next listener told all the same. */
const saidPast = (error: unknown) =>
  reportUncaught("A transform control's dragEnd listener threw; its handles were let go", error)

/** What draws the handles of the mode shown as guides of the foreground, their faces flat in their
 *  colours and their lines `stemWidth` wide (`Guides.add`), read again from their parts — none while
 *  no object holds them: the mode's group as one guide, and each part that turns with the view
 *  (`showParts`) as one of its own, placed and shown or hidden as it turns; `own` lists them all,
 *  what the pointer picks (`createHandlePick`). `sync` is called whenever what they show changed (a
 *  mode, a colour, a part of the group shown or hidden). */
function createHandleDrawing(host: TransformHost, parts: Parts, state: TransformState) {
  let drawn: GuideHandle | undefined, seenBy: Camera | undefined
  /** The guides of the parts of the mode drawn that turn with the view, beside them. */
  const turned: { part: TransformPart; guide: GuideHandle }[] = []
  const own: GuideHandle[] = []
  const group = () => parts.groups[state.mode]
  const clear = () => {
    drawn?.remove()
    drawn = undefined
    for (const { guide } of turned) guide.remove()
    turned.length = own.length = 0
  }
  return {
    own: own as readonly GuideHandle[],
    /** Takes the handles drawn off the image. */
    clear,
    /** Draws the handles of the mode shown anew, for the views of the host's camera alone; none
     *  while no object holds them, nor while the guides hold no room for them (`GUIDE_CEILING`):
     *  drawn again at the next change, and taken once drawn. */
    sync() {
      clear()
      seenBy = host.camera
      if (!state.object) return
      const layer = { faces: true, foreground: true, camera: seenBy, width: parts.stemWidth }
      // The control's own guides, which a page clearing its guides leaves (`engineGuide`).
      const add = (object: Object3D) => engineGuide(host.guides.add(object, layer))
      try {
        own.push((drawn = add(group())))
        for (const part of parts.turning)
          if (part.mode === state.mode) turned.push({ part, guide: add(part.mesh) })
        for (const { guide } of turned) own.push(guide)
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
 *  shown or hidden, or `anew`; `sync` draws them again where they stand; `start` begins a drag;
 *  `own` lists the guides drawn. */
function createHandlePlacing(host: TransformHost, parts: Parts, state: TransformState) {
  const drawing = createHandleDrawing(host, parts, state)
  const handleFit = createHandleFit(host, parts, state)
  return {
    own: drawing.own,
    clear: drawing.clear,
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

/** What puts the handles on an object, takes them off and changes what a drag does, the control's
 *  own checks made (`transform.ts`). */
function createTransformActions(held: {
  state: TransformState
  fit: (anew?: boolean) => void
  sync: () => void
  drag: ReturnType<typeof trackTransformDrag>
}): TransformWork['actions'] {
  const { state, fit, sync, drag } = held
  return {
    attach(target: Object3D) {
      if (target !== state.object) drag.end()
      const drawn = state.object !== null
      state.object = target
      fit(!drawn)
      drag.refresh()
    },
    detach() {
      drag.end()
      const drawn = state.object !== null
      state.object = null
      if (drawn) sync()
      drag.refresh()
    },
    setMode(next: TransformMode) {
      state.mode = next
      fit(true)
      drag.refresh()
    },
    setSpace(next: TransformSpace) {
      state.space = next
      fit()
    },
    setSize(share: number) {
      if (share === state.size) return
      drag.resize(share / state.size)
      state.size = share
      // Only the handles' scale moves: placed again, as at each frame (`fit`).
      fit()
    },
  }
}

/**
 * The body of a transform control (`createTransformControls`): its handles built on `root` in the
 * look its options asked, fitted and drawn at each frame, picked under the pointer and dragged;
 * what the page asked before it arrived — an object, a mode, a space, a size — taken as it stands,
 * the handles drawn on the object they were put on.
 */
export function startTransformControl(held: TransformHeld): TransformWork {
  const { host, options, look, root, state, emit, tell, controls } = held
  const parts = buildTransformHandles(options, root, look)
  const { fit, sync, start, own, clear } = createHandlePlacing(host, parts, state)
  const pick = createHandlePick(host.guides, parts.parts, own, parts.pickTolerance)
  const control = {
    object: () => state.object,
    start,
    snap: () => controls.snap,
    fit: () => fit(),
    emit,
    repaint: sync,
  }
  const drag = trackTransformDrag(host, parts, control, pick)
  const unhook = host.onFrame(() => {
    fit()
    drag.follow()
  })
  if (state.object) fit(true)
  return {
    actions: createTransformActions({ state, fit, sync, drag }),
    dragging: drag.dragging,
    dispose() {
      // A drag the guides module's stop cuts short ends first, lit no more, every `dragEnd`
      // listener told from the engine's own work (a page's own dispose ended it before).
      drag.end((type) => tell(type, saidPast))
      unhook()
      drag.dispose()
      clear()
    },
  }
}
