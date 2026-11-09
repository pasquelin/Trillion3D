import { Group, type Object3D } from '../object/object3d.ts'
import { Mesh } from '../object/mesh.ts'
import { Geometry } from '../geometry/geometry.ts'
import type { Material } from '../material/material.ts'
import { lengthTable, LENGTH_STEPS, resolveSegments } from './curve.ts'
import { acrossAt, tileShares, type SliceContext } from './slices.ts'
import { bakedLists, bakeSegment } from './bake.ts'
import { heldLists, rewritten, shapeSegment } from './segmentGeometry.ts'
import { readSource, type SourceShape } from './sourceShape.ts'
import { keptPoints, meets } from './points.ts'
import type { SplineAxis, SplineGround, SplineMeshOptions, SplinePoint } from './splineTypes.ts'

/** One segment as its spline holds it: the mesh that draws it, the numbers it was baked from, the
 *  copies it holds and the box it spans across the ground. */
type Segment = {
  mesh: Mesh
  numbers: Float64Array
  key: string
  copies: number
  footprint: Float64Array
  /** The source read its lists were shaped for: lists of another hold other vertices. */
  shape: SourceShape | null
}

const keyOf = (numbers: Float64Array) => numbers.join(',')

/** `ground`, checked: none, or what gives a height. */
function groundOf(ground: SplineGround | null) {
  if (ground !== null && typeof ground?.heightAt !== 'function')
    throw new TypeError("A spline mesh's ground gives its heights by heightAt(x, z)")
  return ground
}

/**
 * A mesh laid along a curve: copies of a source mesh bent along each segment between two control
 * points, widened, banked and stretched as the points say — Unreal's landscape spline meshes, and
 * its spline mesh component with `tile` off. Each segment is a mesh of its own under this node,
 * wearing the source's material and fields, drawn, shadowed and met by rays as any mesh of the
 * world, and, with `collision`, a static body of its triangles.
 *
 * The bend is baked once on the CPU, where the physics needs it too: a still spline costs no frame
 * anything, its segments static meshes cut with their levels as a page's are. An edit bakes again
 * the segments whose numbers changed — a point moved bends the segments on either side, and those
 * beyond whose automatic tangents it moved —, every other segment left as it is, its mesh and its
 * body untouched; a segment rewritten on two frames in a row is uploaded in place by the world
 * (`geometry.usage`). A setting written bakes every segment again.
 */
export class SplineMesh extends Group {
  /** Always `true`: tells a spline mesh apart from any other node. */
  readonly isSplineMesh = true as const
  /** The kind of node, `'SplineMesh'`. @defaultValue 'SplineMesh' */
  override type = 'SplineMesh'
  private _source: Mesh
  private shape!: SourceShape
  private _points: readonly SplinePoint[] = []
  private _forwardAxis: SplineAxis
  private _upAxis: SplineAxis
  private _tile: boolean
  private _scaleHeight: boolean
  private _collision: boolean
  private _ground: SplineGround | null
  private held: Segment[] = []

  /**
   * @param source - The mesh laid along the curve, wearing a page's material: its geometry bent,
   *   its material and its fields worn by every segment. A compiled model's geometry is laid once its
   *   vertices are loaded (`geometry.loadVertices()`), worn with a material: `object.mesh(geometry,
   *   asphalt)`.
   * @param options - The points and the settings left at their defaults otherwise.
   */
  constructor(source: Mesh, options: SplineMeshOptions = {}) {
    super()
    this._source = source
    this._forwardAxis = options.forwardAxis ?? 'x'
    this._upAxis = options.upAxis ?? 'y'
    this._tile = options.tile ?? true
    this._scaleHeight = options.scaleHeight ?? true
    this._collision = options.collision ?? true
    this._ground = groundOf(options.ground ?? null)
    this.read(source, this._forwardAxis, this._upAxis)
    this._points = keptPoints(options.points ?? [])
    this.lay(true)
  }
  /** The mesh laid along the curve; set another, or the same once it changed, to lay it again and
   *  dress every segment in its material and fields. */
  get source() {
    return this._source
  }
  set source(source: Mesh) {
    this.relay(source, this._forwardAxis, this._upAxis, true)
  }
  /** The control points, in order, as kept: frozen copies of those written. Writing a list bakes
   *  again only the segments it changes. */
  get points(): readonly SplinePoint[] {
    return this._points
  }
  set points(points: readonly SplinePoint[]) {
    this._points = keptPoints(points)
    this.lay(false)
  }
  /** The source's axis laid along the curve, Unreal's `ForwardAxis`. @defaultValue 'x' */
  get forwardAxis(): SplineAxis {
    return this._forwardAxis
  }
  set forwardAxis(axis: SplineAxis) {
    this.relay(this._source, axis, this._upAxis, false)
  }
  /** The source's axis kept up, towards the spline's own `+y` turned by the roll; the third is its
   *  side, centred on the curve. @defaultValue 'y' */
  get upAxis(): SplineAxis {
    return this._upAxis
  }
  set upAxis(axis: SplineAxis) {
    this.relay(this._source, this._forwardAxis, axis, false)
  }
  /** Copies of the source laid end to end along each segment, as many as its length holds — 20 at
   *  most, Unreal's landscape spline's —, each stretched a little to fit; `false`, one copy
   *  stretched over each segment, as Unreal's spline mesh component lays it. @defaultValue true */
  get tile() {
    return this._tile
  }
  set tile(tile: boolean) {
    this._tile = tile
    this.lay(true)
  }
  /** Whether a point's width scales the source's height with its width and length; `false` keeps
   *  its height, Unreal's `No Z Scaling`. @defaultValue true */
  get scaleHeight() {
    return this._scaleHeight
  }
  set scaleHeight(scale: boolean) {
    this._scaleHeight = scale
    this.lay(true)
  }
  /** Whether each segment is a static body of its own triangles, made again with them when an edit
   *  bakes it; `false`, the spline is drawn and met by rays alone. @defaultValue true */
  get collision() {
    return this._collision
  }
  set collision(collision: boolean) {
    this._collision = collision
    for (const segment of this.held) this.collide(segment)
  }
  /** The ground the curve lies on — a terrain's heights —, or none: with one, every slice of the
   *  curve stands at the ground's height under it plus the height its points give, its slope
   *  following the ground's; where it gives no finite height, the points' alone. A ground that
   *  changes says where (`groundChanged`). @defaultValue null */
  get ground() {
    return this._ground
  }
  set ground(ground: SplineGround | null) {
    this._ground = groundOf(ground)
    this.lay(true)
  }
  /** The mesh of each segment, in order: the one between point `k` and point `k + 1` at `k`. */
  get segments(): readonly Mesh[] {
    return this.held.map(({ mesh }) => mesh)
  }
  /**
   * Moves point `index` to `point`: the segments it changes are baked again, no other.
   * @param index - The point's rank, from 0.
   * @param point - Where it stands now, and its tangent, width and roll.
   */
  setPoint(index: number, point: SplinePoint) {
    if (!(Number.isInteger(index) && index >= 0 && index < this._points.length))
      throw new RangeError(`A spline mesh has no point ${index}`)
    this.points = this._points.map((held, k) => (k === index ? point : held))
  }
  /**
   * The ground changed between `minX`, `minZ` and `maxX`, `maxZ` of the spline's frame: the
   * segments that span any of it are laid on it again, no other.
   */
  groundChanged(minX: number, minZ: number, maxX: number, maxZ: number) {
    for (const segment of this.held)
      if (meets(segment.footprint, minX, minZ, maxX, maxZ) && this._ground) this.bake(segment)
  }
  /** A node of this class laying the same source, its own segments made by `copy`. */
  protected override blank(): this {
    return new SplineMesh(this._source) as this
  }
  /** Takes `source`'s values and, from a spline mesh, its source, settings and points: its segments
   *  are its own, laid again, never copies of the source's. */
  override copy(source: Object3D, _recursive = true) {
    super.copy(source, false)
    if (!(source instanceof SplineMesh) || source === this) return this
    ;[this._tile, this._scaleHeight] = [source._tile, source._scaleHeight]
    ;[this._collision, this._ground, this._points] = [
      source._collision,
      source._ground,
      source._points,
    ]
    this.relay(source._source, source._forwardAxis, source._upAxis, true)
    return this
  }
  /** Lays `source` along `forward`, `up` up from now on, every segment again — and, `dressed`, in
   *  its material and fields. Refused, nothing changed, where it cannot be laid. */
  private relay(source: Mesh, forward: SplineAxis, up: SplineAxis, dressed: boolean) {
    this.read(source, forward, up)
    ;[this._source, this._forwardAxis, this._upAxis] = [source, forward, up]
    if (dressed) for (const { mesh } of this.held) this.dress(mesh)
    this.lay(true)
  }
  /** Reads `source` laid along `forward`, `up` up: refused, nothing changed, where it cannot be. */
  private read(source: Mesh, forward: SplineAxis, up: SplineAxis) {
    if (source?.primitive !== 'triangles')
      throw new TypeError('A spline mesh lays a mesh of triangles along its curve')
    if (source.skeleton || source.bank || Object.keys(source.geometry.morphAttributes).length)
      throw new TypeError(
        'A spline mesh lays a static mesh: its source bends by bones or morph targets',
      )
    const worn = Array.isArray(source.material) ? source.material : [source.material]
    if (!worn.every((matter) => (matter as Partial<Material> | undefined)?.isMaterial === true))
      throw new TypeError(
        "A spline mesh's source wears a page's material: a compiled model's mesh is laid as object.mesh(its geometry, a material)",
      )
    this.shape = readSource(source.geometry, forward, up)
  }
  /** Lays every segment the points make: those whose numbers did not change kept as they are,
   *  unless `all`; the others baked, in the meshes of those that left where any are free. */
  private lay(all: boolean) {
    const numbers = resolveSegments(this._points),
      before = this.held
    const byKey = new Map<string, Segment[]>()
    for (const segment of all ? [] : before) {
      const alike = byKey.get(segment.key)
      if (alike) alike.push(segment)
      else byKey.set(segment.key, [segment])
    }
    const kept = numbers.map((n) => byKey.get(keyOf(n))?.shift())
    const unchanged = new Set(kept)
    const free = new Set(before.filter((segment) => !unchanged.has(segment)))
    // A segment baked again takes the mesh that stood at its rank, where free: an edit rewrites
    // its lists in place. The others take any mesh left, else a new one.
    const reused = numbers.map((_, k) =>
      !kept[k] && free.delete(before[k]) ? before[k] : undefined,
    )
    this.held = numbers.map((n, k) => {
      if (kept[k]) return kept[k]
      const other = reused[k] ?? free.values().next().value
      if (other) free.delete(other)
      return this.bake(other ?? this.segment(), n)
    })
    for (const { mesh } of free) this.remove(mesh)
    this.held.forEach(({ mesh }, k) => {
      mesh.name = `segment ${k}`
      if (mesh.parent !== this) this.add(mesh)
    })
  }
  /** A new segment's mesh, dressed as the source. */
  private segment(): Segment {
    const mesh = this.dress(new Mesh(new Geometry(), this._source.material))
    const footprint = new Float64Array(4)
    return { mesh, numbers: new Float64Array(0), key: '', copies: -1, footprint, shape: null }
  }
  /** Dresses `mesh` in the source's material and fields, its own geometry kept, standing shown at
   *  this node's origin. */
  private dress(mesh: Mesh) {
    const geometry = mesh.geometry
    mesh.copy(this._source, false)
    mesh.geometry = geometry
    mesh.position.set(0, 0, 0)
    mesh.quaternion.set(0, 0, 0, 1)
    mesh.scale.set(1, 1, 1)
    mesh.visible = true
    return mesh
  }
  /** Bakes `segment` from `numbers` (its own by default): in its lists where it holds as many
   *  copies, in new ones otherwise. */
  private bake(segment: Segment, numbers = segment.numbers) {
    const table = lengthTable(numbers),
      shape = this.shape
    const c: SliceContext = {
      ...{ segment: numbers, table, sourceWidth: shape.width },
      ...{ scaleHeight: this._scaleHeight, ground: this._ground },
    }
    const shares = tileShares(
      table[LENGTH_STEPS],
      (at) => shape.length * acrossAt(c, at),
      this._tile,
    )
    const copies = Math.max(shares.length - 1, 0),
      geometry = segment.mesh.geometry
    const same = copies === segment.copies && shape === segment.shape
    const lists = same ? heldLists(geometry) : bakedLists(shape, copies)
    segment.footprint = bakeSegment(shape, c, shares, lists)
    if (same) rewritten(geometry)
    else shapeSegment(geometry, shape, copies, lists)
    Object.assign(segment, { numbers, key: keyOf(numbers), copies, shape })
    this.collide(segment)
    return segment
  }
  /** Gives `segment` its static body, or takes it away, as `collision` and its triangles say. */
  private collide({ mesh, copies }: Segment) {
    const wanted = this._collision && copies > 0
    if (wanted !== !!mesh.physics) mesh.physics = wanted ? 'static' : null
  }
}
