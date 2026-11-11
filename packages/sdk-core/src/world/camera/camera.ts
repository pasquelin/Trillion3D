import { Object3D } from '../object/object3d.ts'
import { readVec3, Vector3, type Vec3Input } from '../math/vector3.ts'
import { listen } from '../observed.ts'
import { Ray } from '../math/volumes.ts'
import { Matrix4 } from '../math/matrix4.ts'
import {
  conjugateQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { referenceProjection } from './referenceProjection.ts'
import {
  DEFAULT_NEAR,
  drawnView,
  drawnZoom,
  perspectiveSlope,
} from '../../../../math/src/projection/camera.ts'
import {
  hasClipPlane,
  resolveClipPlane,
  resolveViewList,
  resolveViewOwner,
  type ClipPlane,
} from '../../contracts/viewOptions.ts'
import { NO_VIEW_SET, type ViewSet } from './viewSet.ts'
import { resolveCameraPost, sameCameraPost, type CameraPostProcessSettings } from './postProcess.ts'

const view = new Float64Array(4)
/** `setViewTarget`'s offset, and the inverse of the rotation it turns it by. */
const offset = new Float64Array(3),
  inverse = new Float64Array(4)
/** The world point `set` aims at, in the parent's frame. */
const aimed = new Vector3()

/** A named view: where the eye is, what it looks at, and optionally its field. */
export interface CameraPose {
  /** Where the eye stands. */
  position: Vec3Input
  /** The point the eye looks at. */
  target: Vec3Input
  /** How wide the eye sees, top to bottom, in degrees. */
  fov?: number
}

/** What `camera.perspective` and `camera.orthographic` accept. */
export interface CameraParameters {
  /** How wide a perspective camera sees, top to bottom, in degrees. */
  fov?: number
  /** The closest distance the camera draws. */
  near?: number
  /** The farthest distance an orthographic camera draws; a perspective one draws to infinity, and
   *  reads `far` for the ranges that follow its view (the shadow range). */
  far?: number
  /** Width divided by height of the picture: the shape it keeps where `constrainAspectRatio` is on. */
  aspect?: number
  /** Magnification: 2 shows everything twice as big. */
  zoom?: number
  /** How much wider than its field the camera draws, from 0 to 1: each half side of the picture grows by that share. */
  overscan?: number
  /** Left edge of an orthographic camera's view box. */
  left?: number
  /** Right edge of an orthographic camera's view box. */
  right?: number
  /** Top edge of an orthographic camera's view box. */
  top?: number
  /** Bottom edge of an orthographic camera's view box. */
  bottom?: number
  /** An orthographic camera keeps its box's height and centre and takes its width from the
   *  picture's shape, so a resized canvas never stretches the drawing. On by default. */
  fitAspect?: boolean
  /** The picture keeps the shape `aspect` names, black bars around it (`Camera.constrainAspectRatio`). Off by default. */
  constrainAspectRatio?: boolean
}

/** The optics a camera declares; a write of another value redraws the frame, nothing more to call,
 *  and a write of the value held costs nothing. */
const OPTICS = [
  'fov',
  'near',
  'far',
  'aspect',
  'zoom',
  'left',
  'right',
  'top',
  'bottom',
  'overscan',
] as const
/** The name of one optic a camera declares (`OPTICS`): its field of view, planes, aspect, zoom,
 *  orthographic box or overscan, whose write redraws the frame. */
export type Optic = (typeof OPTICS)[number]

/** The vertical field of view, in degrees, of a camera none was given: what a box is framed for by
 *  default (`pose.fromBounds`). */
export const DEFAULT_CAMERA_FOV = 50

/** How a camera projects (`Camera.projection`). */
export type CameraProjection = 'perspective' | 'orthographic'

/** The node's kind each projection names (`Camera.type`). */
const NODE_TYPES: Readonly<Record<CameraProjection, string>> = {
  perspective: 'PerspectiveCamera',
  orthographic: 'OrthographicCamera',
}

/** `projection`, refused by name unless a camera's. */
function projectionOf(projection: CameraProjection) {
  if (projection === 'perspective' || projection === 'orthographic') return projection
  throw new TypeError(
    `projection: must be 'perspective' or 'orthographic', got ${String(projection)}`,
  )
}

/**
 * The eye a world draws from: a node of the scene, looking down its `-z`, and the optics the
 * engine composes its own projection from (`engineCamera.ts`). A write reaches the world's frame.
 */
export class Camera extends Object3D {
  /** Always `true`: tells a camera apart from any other object. */
  readonly isCamera = true as const
  /** The optics' values, behind the properties of the same names. */
  readonly _optics: Record<Optic, number>
  /** Field of view top to bottom, in degrees; a write of another redraws. @defaultValue 50
   *  @unit degrees */
  declare fov: number
  /** Nearest distance drawn, in metres. @defaultValue 0.1 @unit metres */
  declare near: number
  /** Farthest distance an orthographic camera draws, in metres; a perspective one draws to infinity
   *  (see `CameraParameters.far`). @defaultValue 2000 @unit metres */
  declare far: number
  /** Width over height of the picture: the shape a camera that keeps its own draws at
   *  (`constrainAspectRatio`). @defaultValue 1 */
  declare aspect: number
  /** Magnification of the view. @defaultValue 1 */
  declare zoom: number
  /** Left edge of the orthographic box. @defaultValue -1 */
  declare left: number
  /** Right edge of the orthographic box. @defaultValue 1 */
  declare right: number
  /** Top edge of the orthographic box. @defaultValue 1 */
  declare top: number
  /** Bottom edge of the orthographic box. @defaultValue -1 */
  declare bottom: number
  /** How much wider than its field and its box the camera draws, from 0 to 1 (the reference's camera overscan): each half side of the
   *  picture grows by that share, a perspective's field as an orthographic box, so the view shows more around the same centre at the
   *  same size; its rays and its projection follow. A write of another redraws. @defaultValue 0 */
  declare overscan: number
  private _fitAspect: boolean
  private _constrainAspectRatio: boolean
  private _post: Readonly<CameraPostProcessSettings> | null = null
  private _postWeight = 1
  /** The view's plane and lists, replaced whole at each write (`ViewSet`). */
  private _set: ViewSet = NO_VIEW_SET
  /**
   * The point the camera frames, as its offset from the eye in the camera's own frame (a point
   * straight ahead is at `z` = −distance), so it follows the camera when a rig moves it; zero, the
   * default, frames none. An orthographic view's sun shadows centre on it (`shadowOrthoProjectViewOrigin`).
   * `set`, `setViewTarget` and the orbit, trackball and pan-zoom controls write it. A write redraws.
   */
  readonly viewTarget = new Vector3()

  private _projection: CameraProjection
  /** The kind of node, by its projection: `'PerspectiveCamera'` or `'OrthographicCamera'`.
   *  @defaultValue "PerspectiveCamera" */
  declare type: string
  /** The matrices a renderer reads, made at their first read (`projectionMatrix`). */
  declare private _projectionMatrix?: Matrix4
  declare private _matrixWorldInverse?: Matrix4
  constructor(projection: CameraProjection, p: CameraParameters = {}) {
    super()
    this._projection = projectionOf(projection)
    this.type = NODE_TYPES[projection]
    this._optics = {
      fov: p.fov ?? DEFAULT_CAMERA_FOV,
      near: p.near ?? DEFAULT_NEAR,
      far: p.far ?? 2000,
      aspect: p.aspect ?? 1,
      zoom: p.zoom ?? 1,
      left: p.left ?? -1,
      right: p.right ?? 1,
      top: p.top ?? 1,
      bottom: p.bottom ?? -1,
      overscan: p.overscan ?? 0,
    }
    this._fitAspect = p.fitAspect ?? true
    this._constrainAspectRatio = p.constrainAspectRatio ?? false
    listen(this.viewTarget, () => this._link?.pose(this))
  }
  /** `'perspective'` makes far things small; `'orthographic'` keeps every size, its box the camera's
   *  `left`, `right`, `top` and `bottom` (the reference's camera Projection Mode). A write switches
   *  it on the camera as it stands: its `type`, its projection matrix and its rays, and from the
   *  next image the views drawn through it — their culling, shadows, guides and picking —, each
   *  view's temporal history broken once, as the reference cuts a view whose projection switched.
   *  Any other value is refused by name; a write of the one it holds costs nothing.
   *  @defaultValue "perspective" */
  get projection(): CameraProjection {
    return this._projection
  }
  set projection(next: CameraProjection) {
    if (next === this._projection) return
    this._projection = projectionOf(next)
    this.type = NODE_TYPES[next]
    this.updateProjectionMatrix()
  }
  /** An orthographic box as high as declared and as wide as the picture's shape makes it. @defaultValue true */
  get fitAspect() {
    return this._fitAspect
  }
  set fitAspect(value: boolean) {
    if (value === this._fitAspect) return
    this._fitAspect = value
    this.updateProjectionMatrix()
  }
  /** Whether the picture keeps the camera's own shape, its `aspect`: drawn at that shape inside the
   *  canvas, or the view's rectangle, centred, the rest black bars (the reference's Constrain Aspect
   *  Ratio); a ray through a canvas point (`canvasRay`, `world.raycast`) and the transform control
   *  read the picture there. Off, the picture takes the shape it is drawn over. A write of the other
   *  value redraws. @defaultValue false */
  get constrainAspectRatio() {
    return this._constrainAspectRatio
  }
  set constrainAspectRatio(value: boolean) {
    if (value === this._constrainAspectRatio) return
    this._constrainAspectRatio = value
    this._link?.pose(this)
  }
  /** The post-process settings this camera's view takes over the world's (the reference's camera
   *  Post Process Settings): fields of the world's settings, each set where named, blended by
   *  `postProcessBlendWeight` (`CameraPostProcessSettings`); `null`, the default, sets none. Read, a
   *  frozen copy of what was written, the fields left out or `null` dropped. A write of other
   *  settings is checked whole — one refused throws naming its field, the camera keeping what it
   *  held — and redraws; one of the settings it holds, by value, costs nothing and draws nothing.
   *  @defaultValue null */
  get postProcessSettings(): Readonly<CameraPostProcessSettings> | null {
    return this._post
  }
  set postProcessSettings(settings: CameraPostProcessSettings | null) {
    if (sameCameraPost(this._post, settings)) return
    this._post = resolveCameraPost(settings)
    this._link?.pose(this)
  }
  /** How much of its post-process settings the view takes (the reference's Post Process Blend
   *  Weight): a number is taken that share of the way from the world's to the camera's, the rest
   *  wholly once above 0; 0 or less takes none, 1 or more the camera's whole. A write of another
   *  weight redraws; of the one it holds, nothing. @defaultValue 1 */
  get postProcessBlendWeight() {
    return this._postWeight
  }
  set postProcessBlendWeight(weight: number) {
    if (!Number.isFinite(weight))
      throw new TypeError(`postProcessBlendWeight: must be a finite number, got ${String(weight)}`)
    if (weight === this._postWeight) return
    this._postWeight = weight
    this._link?.pose(this)
  }
  /** The plane that clips what this camera's view draws, `null` for none (the default): the side
   *  its `normal` points to is drawn, the rest is cut. It takes effect where the world was made
   *  with the project switch `cutClipPlane` on; a view with a plane is drawn without temporal
   *  jitter. A write redraws. */
  get clipPlane(): ClipPlane | null {
    const [x, y, z, w] = this._set.clipPlane
    return hasClipPlane(this._set.clipPlane)
      ? { base: [x * w, y * w, z * w], normal: [x, y, z] }
      : null
  }
  set clipPlane(plane: ClipPlane | null) {
    this.write({ clipPlane: resolveClipPlane(plane) })
  }
  /** Objects this camera's view does not draw, each with everything under it; none by default.
   *  A write redraws. */
  get hidden(): readonly Object3D[] {
    return this._set.hidden
  }
  set hidden(objects: Iterable<Object3D>) {
    this.write({ hidden: resolveViewList(objects, 'hidden') })
  }
  /** The only objects this camera's view draws, each with everything under it; `null`, the
   *  default, draws every object, and an empty list draws none. `hidden` wins over it. A write
   *  redraws. */
  get showOnly(): readonly Object3D[] | null {
    return this._set.showOnly
  }
  set showOnly(objects: Iterable<Object3D> | null) {
    this.write({ showOnly: objects === null ? null : resolveViewList(objects, 'showOnly') })
  }
  /** The node this camera's view belongs to, `null` (the default) for none: the objects that are the
   *  owner or under it are owned by the view, and hide from it when they set `ownerNoSee`, while an
   *  object that sets `onlyOwnerSee` is drawn for the views that own it alone. A write redraws. */
  get owner(): Object3D | null {
    return this._set.owner
  }
  set owner(object: Object3D | null) {
    this.write({ owner: resolveViewOwner(object) })
  }
  /** What the engine reads of the view beside the eye (`ViewSet`); the engine's own camera takes
   *  a page camera's by this setter (`copyWorldCamera`), a write no one hears. */
  get _viewSet(): ViewSet {
    return this._set
  }
  set _viewSet(set: ViewSet) {
    this._set = set
  }
  private write(change: Partial<ViewSet>) {
    this._set = Object.freeze({ ...this._set, ...change })
    this._link?.pose(this)
  }
  protected override get looksDownNegativeZ() {
    return true
  }
  protected override blank(): this {
    return new Camera(this.projection) as this
  }
  /** Takes `source`'s node values and, from a camera, its projection and optics. */
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    if (!(source instanceof Camera)) return this
    this._projection = source._projection
    this.type = NODE_TYPES[source._projection]
    ;(this as { _optics: Camera['_optics'] })._optics = { ...source._optics }
    this._fitAspect = source.fitAspect
    this._constrainAspectRatio = source.constrainAspectRatio
    this._post = source._post
    this._postWeight = source._postWeight
    this._set = source._set
    this.viewTarget.copy(source.viewTarget)
    this.updateProjectionMatrix()
    return this
  }
  /** Composes `projectionMatrix` again; every optic write already does, and redraws. */
  updateProjectionMatrix() {
    if (this._projectionMatrix) referenceProjection(this._projectionMatrix, this)
    this._link?.pose(this)
  }
  /** The projection the optics compose, the engine's own: depth reversed onto [0, 1], 1 on the
   *  near plane (`referenceProjection.ts`); every optic write composes it again. */
  get projectionMatrix(): Matrix4 {
    return (this._projectionMatrix ??= referenceProjection(new Matrix4(), this))
  }
  /** The inverse of the world matrix as last composed, taken at each read: the view a renderer
   *  reads. */
  get matrixWorldInverse(): Matrix4 {
    return (this._matrixWorldInverse ??= new Matrix4()).copy(this.matrixWorld).invert()
  }
  /**
   * The world ray through a point of the picture, in the engine's own projection
   * (`engineCamera.ts`): from the eye along the view for a perspective camera, straight down the
   * view from the box for an orthographic one. Its direction is a unit vector.
   * @param x - Left edge −1 to right edge 1. @param y - Bottom −1 to top 1.
   * @param aspect - Width over height of the picture drawn. @param out - The ray written.
   */
  rayThrough(x: number, y: number, aspect: number, out = new Ray()) {
    this.updateWorldMatrix(true, false)
    const m = this.matrixWorld,
      zoom = drawnZoom(this)
    if (this.projection === 'perspective') {
      const t = perspectiveSlope(this.fov, zoom)
      out.origin.setFromMatrixPosition(m)
      out.direction.set(x * t * aspect, y * t, -1)
    } else {
      const [cx, cy, w, h] = drawnView(this, aspect, zoom, view)
      out.origin.set(cx + x * w, cy + y * h, 0).applyMatrix4(m)
      out.direction.set(0, 0, -1)
    }
    out.direction.transformDirection(m)
    return out
  }
  /** Puts the eye at `pose.position`, looking at `pose.target`, at the field it names; the target is
   *  the camera's `viewTarget`. */
  set(pose: CameraPose) {
    if (pose.fov !== undefined) this.fov = pose.fov
    this.position.set(...readVec3(pose.position))
    const aim = readVec3(pose.target)
    this.lookAt(...aim)
    // The target is a world point, as `lookAt`'s: in the parent's frame for `setViewTarget`.
    this.setViewTarget(this.parent ? this.parent.worldToLocal(aimed.set(...aim)) : aim)
  }
  /** Makes `target` the camera's `viewTarget`: the point, in the frame its `position` is written
   *  in (its parent's, the world's for a camera under none), as an offset from the eye in the
   *  camera's own frame, as the camera stands now; `null` frames none (a zero offset). */
  setViewTarget(target: Vec3Input | null) {
    if (!target) {
      this.viewTarget.set(0, 0, 0)
      return this
    }
    const [x, y, z] = readVec3(target),
      { position, quaternion, scale } = this
    // The pose's inverse, which is rigid but for the scale: take the position off, turn by the
    // inverse rotation, divide by the scale.
    conjugateQuaternion(inverse, quaternion.elements)
    rotateByQuaternion(offset, inverse, x - position.x, y - position.y, z - position.z)
    this.viewTarget.set(offset[0] / scale.x, offset[1] / scale.y, offset[2] / scale.z)
    return this
  }
}

for (const optic of OPTICS)
  Object.defineProperty(Camera.prototype, optic, {
    get(this: Camera) {
      return this._optics[optic]
    },
    set(this: Camera, value: number) {
      if (value === this._optics[optic]) return
      this._optics[optic] = value
      this.updateProjectionMatrix()
    },
  })
