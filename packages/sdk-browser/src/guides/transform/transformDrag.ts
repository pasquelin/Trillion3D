import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { createControlBase } from '../../camera/controls/base.ts'
import { canvasRay, type CanvasPoint } from '../../session/world/raycast.ts'
import type { buildTransformHandles } from './transformHandles.ts'
import type { createHandlePick } from './transformPick.ts'
import type { TransformEvent, TransformHost } from './transform.ts'
import {
  dragTransform,
  type DragPose,
  type DragStart,
  type TransformHandle,
  type TransformMode,
  type TransformSnap,
} from './transformMath.ts'

/** Scratch values of a pointer move; a press keeps its own copy of the ray. */
const moveRay = new Ray(),
  parentTurn = new Quaternion()
/** The words of the view a hover was picked under: the camera's world matrix, then the handles'. */
const VIEW_WORDS = 32
/** The material a handle wears: its axis, the axis a plane square faces, or the centre's. */
const colourOf = (h: TransformHandle): 'x' | 'y' | 'z' | 'xyz' =>
  h.length !== 2 ? (h as 'x') : (['x', 'y', 'z'] as const).find((c) => !h.includes(c))!

/** What the pointer reads of the control it drives. */
type Control = {
  object: () => Object3D | null
  mode: () => TransformMode
  /** The drag that begins on `handle` along the first ray `from`. */
  start: (handle: TransformHandle, from: Ray) => DragStart
  snap: () => TransformSnap
  fit: () => void
  emit: (type: TransformEvent) => void
  /** The handles' colours were written: they are drawn again. */
  repaint: () => void
}

type Parts = ReturnType<typeof buildTransformHandles>
type Drag = { start: DragStart; pointer: number }

/** `drag` read from now on at handles `ratio` times as long: its reach with them. */
const resized = (drag: Drag, ratio: number) =>
  void (drag.start = { ...drag.start, reach: drag.start.reach * ratio })

/** The point of `event` on the canvas. */
const pointOf = (host: TransformHost, event: PointerEvent): CanvasPoint => {
  const box = host.canvas.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

/** Writes a world pose on the object: the local pose that places it so under its parents. */
function applyPose(object: Object3D, { position, quaternion, scale }: DragPose) {
  const parent = object.parent
  if (parent) {
    parent.worldToLocal(position)
    quaternion.premultiply(parent.getWorldQuaternion(parentTurn).invert())
  }
  object.position.copy(position)
  object.quaternion.copy(quaternion)
  object.scale.copy(scale)
}

/** The camera's and the handles' world matrices, written into `into`. */
function viewOf(host: TransformHost, root: Object3D, into: Float64Array) {
  host.camera.updateWorldMatrix(true, false)
  root.updateWorldMatrix(true, false)
  into.set(host.camera.matrixWorld.elements, 0)
  into.set(root.matrixWorld.elements, 16)
}

/** The handle shown active — under the pointer or dragged — painted so, the one before given its
 *  own colour back; the control told when a colour changed. */
function createHighlight(parts: Parts, control: Control) {
  let lit: TransformHandle | null = null
  return {
    set(next: TransformHandle | null) {
      if (next === lit) return
      if (lit) parts.materials[colourOf(lit)].color.set(parts.colours[colourOf(lit)])
      if (next) parts.materials[colourOf(next)].color.set(parts.colours.active)
      lit = next
      control.repaint()
    },
  }
}

/** The press `event` on `handle`, along its first ray, kept from every later listener: the
 *  pointer captured, `dragStart`. Returns the drag. */
function beginDrag(
  host: TransformHost,
  control: Control,
  event: PointerEvent,
  handle: TransformHandle,
  ray: Ray,
): Drag {
  event.stopImmediatePropagation()
  event.preventDefault()
  host.canvas.setPointerCapture?.(event.pointerId)
  const drag = { start: control.start(handle, ray.clone()), pointer: event.pointerId }
  control.emit('dragStart')
  return drag
}

/** The pointer of `drag` moved: the pose `dragTransform` asks for, on `object` through its parents. */
function moveDrag(control: Control, drag: Drag, object: Object3D, ray: Ray) {
  const pose = dragTransform(drag.start, ray, control.snap())
  if (!pose) return
  applyPose(object, pose)
  control.fit()
  control.emit('change')
}

/** Where the pointer rests over the canvas and the handle lit there (`highlight`), with the view
 *  it was picked under (`viewOf`): picked again once the view moves beneath a still pointer. */
function createHover(
  host: TransformHost,
  root: Object3D,
  highlight: ReturnType<typeof createHighlight>,
  handleAt: (point: CanvasPoint) => TransformHandle | null,
) {
  let last: CanvasPoint | null = null
  const asked = new Float64Array(VIEW_WORDS),
    now = new Float64Array(VIEW_WORDS)
  const at = (point: CanvasPoint) => {
    last = point
    viewOf(host, root, asked)
    highlight.set(handleAt(point))
  }
  return {
    /** Lights the handle under `point`. */
    at,
    /** The pointer left the canvas: nothing lit, nothing picked again. */
    leave() {
      last = null
      highlight.set(null)
    },
    /** The handle under a still pointer picked again where the view or the handles moved. */
    follow() {
      if (!last) return
      viewOf(host, root, now)
      if (!sameValues(now, asked)) at(last)
    },
    /** Lit again where the pointer rests, `held` an object; else none. */
    refresh(held: boolean) {
      if (last && held) at(last)
      else highlight.set(null)
    },
  }
}

/**
 * The pointer of a transform control. The handle under the pointer is picked on the handles alone
 * as it moves (`createHandlePick`), at once, and lit: the handles are drawn over the whole image,
 * so a handle the pointer is on is the one it takes, inside an object or behind one, as Unreal's
 * widget wins before the world. A press — a capture listener, heard before the camera controller on
 * the same canvas — on a handle is kept from every later listener, the camera resting for the
 * whole drag, its controller never having heard it; a touch, which has no hover, picks at its
 * press. Each move writes the pose `dragTransform` asks for, through the object's parents; the
 * release lights what the pointer rests on. A press beside the handles is left alone.
 */
export function trackTransformDrag(
  host: TransformHost,
  parts: Parts,
  control: Control,
  pick: ReturnType<typeof createHandlePick>,
) {
  const base = createControlBase()
  const highlight = createHighlight(parts, control)
  let drag: Drag | null = null
  const rayAt = (point: CanvasPoint) => canvasRay(host.camera, host.canvas, point, moveRay)
  const handleAt = (point: CanvasPoint) => pick(rayAt(point), control.mode())
  const hover = createHover(host, parts.root, highlight, handleAt)
  const press = (event: PointerEvent) => {
    if (!control.object() || drag || event.button !== 0) return
    control.fit()
    const point = pointOf(host, event),
      handle = handleAt(point)
    if (!handle) return
    highlight.set(handle)
    drag = beginDrag(host, control, event, handle, rayAt(point))
  }
  base.listen<PointerEvent>(host.canvas, 'pointerdown', press, { capture: true })
  base.listen<PointerEvent>(host.canvas, 'pointerleave', () => !drag && hover.leave())
  base.listen<PointerEvent>(host.canvas, 'pointermove', (event) => {
    const object = control.object()
    if (!drag && object) hover.at(pointOf(host, event))
    if (!drag || !object || event.pointerId !== drag.pointer) return
    moveDrag(control, drag, object, rayAt(pointOf(host, event)))
  })
  /** Ends the drag under way, if any: the pointer let go, `dragEnd`. */
  const end = () => {
    if (!drag) return
    host.canvas.releasePointerCapture?.(drag.pointer)
    drag = null
    highlight.set(null)
    control.emit('dragEnd')
  }
  const release = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointer) return
    end()
    // The handle moved under the pointer with its object: what it rests on now is lit.
    hover.at(pointOf(host, event))
  }
  for (const type of ['pointerup', 'pointercancel'])
    base.listen<PointerEvent>(host.canvas, type, release)
  return {
    dragging: () => drag !== null,
    end,
    /** After a frame: the handle under a still pointer is picked again where the view or the
     *  handles moved beneath it — an orbit's damping, the handles fitted to a moving object. */
    follow: () => void (!drag && control.object() && hover.follow()),
    /** The handles or their mode changed: what the pointer rests on is lit again, none once no
     *  object holds the handles or the pointer left. */
    refresh: () => void (!drag && hover.refresh(control.object() !== null)),
    /** The handles sized anew, `ratio` times as long: a drag under way scales by them as they show. */
    resize: (ratio: number) => void (drag && resized(drag, ratio)),
    /** Removes every listener from the canvas. */
    dispose: () => base.api.dispose(),
  }
}
