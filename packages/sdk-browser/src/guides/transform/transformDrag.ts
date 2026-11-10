import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { createControlBase } from '../../camera/controls/base.ts'
import { canvasRay, type CanvasPoint } from '../../session/world/raycast.ts'
import type { ViewRect } from '../../session/world/views.ts'
import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import { viewAspect } from '../../session/world/raycast.ts'
import { drawnRect } from '../../session/world/viewRect.ts'
import type { PickView } from './transformPick.ts'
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
/** The materials lit with a handle: its own, and for a plane square the axes it acts along. */
const litWith = (h: TransformHandle) =>
  h.length === 2 ? [h, h[0] as TransformHandle, h[1] as TransformHandle] : [h]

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

/** Where the host's view lies on its canvas (`TransformHost.viewport`), read at each pointer event
 *  into a rectangle of the control's own — a view moved or resized is read at the next one —, the
 *  picture its camera draws in it (`drawnRect`: inside the black bars of a camera that keeps its
 *  own shape), and whether a point lies in that picture: the whole canvas when the host names none. */
function createViewArea(host: TransformHost) {
  const rect: ViewRect = { x: 0, y: 0, width: 0, height: 0 },
    drawn: ViewRect = { x: 0, y: 0, width: 0, height: 0 }
  let framed = false
  return {
    /** The host's rectangle now, none for the whole canvas. */
    read() {
      const viewport = host.viewport
      framed = viewport !== undefined
      if (viewport) Object.assign(rect, viewport)
      return framed ? rect : undefined
    },
    /** The rectangle last read, none for the whole canvas. */
    get last() {
      return framed ? rect : undefined
    },
    /** The picture the camera draws in the rectangle last read, none for the whole canvas. */
    picture() {
      return drawnRect(host.canvas, framed ? rect : undefined, host.camera, drawn)
    },
    /** Whether `point` lies in the picture of the host's rectangle, read now. */
    holds(point: CanvasPoint) {
      this.read()
      const area = this.picture()
      return (
        !area ||
        (point.x >= area.x &&
          point.y >= area.y &&
          point.x < area.x + area.width &&
          point.y < area.y + area.height)
      )
    },
  }
}

/** The view the pointer at `point` is read in, as the pick measures pixels in it (`PickView`): the
 *  host's camera, the picture it draws in its rectangle last read or the whole canvas, the point in
 *  it. One record a control, rewritten at each pick. */
function pickView(host: TransformHost, area: ReturnType<typeof createViewArea>) {
  const view: PickView = { camera: host.camera, aspect: 1, width: 0, height: 0, x: 0, y: 0 }
  return (point: CanvasPoint) => {
    const rect = area.picture(),
      { canvas } = host
    view.camera = host.camera
    view.aspect = viewAspect(canvas, rect)
    view.width = rect ? rect.width : canvas.clientWidth
    view.height = rect ? rect.height : canvas.clientHeight
    view.x = point.x - (rect?.x ?? 0)
    view.y = point.y - (rect?.y ?? 0)
    return view
  }
}

/** What the pointer reads of the handles in the host's view: where it is read (`createViewArea`),
 *  the ray through a point — through the rectangle last read: a drag goes on past its edge —, the
 *  handle under it, the hover, and the pointer resting at a point: the handle under it lit, none
 *  outside the host's view. */
function pointerReads(
  host: TransformHost,
  parts: Parts,
  control: Control,
  pick: ReturnType<typeof createHandlePick>,
  highlight: ReturnType<typeof createHighlight>,
) {
  const area = createViewArea(host)
  const rayAt = (point: CanvasPoint) =>
    canvasRay(host.camera, host.canvas, point, moveRay, area.last)
  const view = pickView(host, area)
  const handleAt = (point: CanvasPoint) => pick(rayAt(point), control.mode(), view(point))
  const hover = createHover(host, parts.root, highlight, handleAt)
  const rest = (point: CanvasPoint) => (area.holds(point) ? hover.at(point) : hover.leave())
  return { area, rayAt, handleAt, hover, rest }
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

/** The handle shown active — under the pointer or dragged — painted so, opaque, the one before
 *  given its own colour and opacity back; the control told when a colour changed. */
function createHighlight(parts: Parts, control: Control) {
  let lit: TransformHandle | null = null
  const paint = (h: TransformHandle, colour: ColorInput, opacity: number) => {
    const material = parts.materials[h]
    material.color.set(colour)
    material.opacity = opacity
    material.transparent = opacity < 1
  }
  return {
    set(next: TransformHandle | null) {
      if (next === lit) return
      if (lit) for (const h of litWith(lit)) paint(h, parts.colours[h], parts.opacities[h])
      if (next) for (const h of litWith(next)) paint(h, parts.colours.active, 1)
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
  const { area, rayAt, handleAt, hover, rest } = pointerReads(host, parts, control, pick, highlight)
  const press = (event: PointerEvent) => {
    if (!control.object() || drag || event.button !== 0) return
    const point = pointOf(host, event)
    // A press on another view of the canvas is that view's.
    if (!area.holds(point)) return
    control.fit()
    const handle = handleAt(point)
    if (!handle) return
    highlight.set(handle)
    drag = beginDrag(host, control, event, handle, rayAt(point))
  }
  base.listen<PointerEvent>(host.canvas, 'pointerdown', press, { capture: true })
  base.listen<PointerEvent>(host.canvas, 'pointerleave', () => !drag && hover.leave())
  base.listen<PointerEvent>(host.canvas, 'pointermove', (event) => {
    const object = control.object()
    if (!drag && object) rest(pointOf(host, event))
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
    rest(pointOf(host, event))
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
