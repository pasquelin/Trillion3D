import { BufferAttribute, indexList, ownAttribute } from '../buffer/attribute.ts'
import type { VertexAttribute } from '../buffer/attribute.ts'
import { createListeners } from '../../runtime/listeners.ts'
import { Releasable } from '../../runtime/releasable.ts'
import { jsonCopy } from '../../runtime/jsonCopy.ts'
import { Box3 } from '../math/box3.ts'
import { Sphere } from '../math/volumes.ts'
import { Matrix4 } from '../math/matrix4.ts'
import { computeNormals } from './normals.ts'
import { ALL_CORNERS, normalCorners, refusedGroups, releaseIndex } from './corners.ts'
import { readPoints, spanBox, spanSphere } from './bounds.ts'
import { transformVertices } from './transform.ts'

/** The shape alone: named per-vertex attributes, an optional triangle index, material groups,
 *  the morph targets that move it and the range of it drawn. */
export class Geometry extends Releasable {
  /** Always `true`: tells a geometry apart from anything else. */
  readonly isGeometry = true as const
  /** What the resource is, as a reader of the scene tells resources apart. */
  readonly kind = 'geometry' as const
  /** The kind of the geometry, `'Geometry'`. */
  type = 'Geometry'
  /** Its name. */
  name = ''
  /** The per-vertex lists by name: `position`, `normal`, `uv`, `color`; each owns its numbers or
   *  views an interleaved buffer. */
  readonly attributes: Record<string, VertexAttribute> = {}
  /** Per morphed attribute, one attribute per morph target. */
  morphAttributes: Record<string, VertexAttribute[]> = {}
  /** True when a morph target holds displacements, not positions. */
  morphTargetsRelative = false
  /** Which vertices make each triangle, three numbers per triangle; `null` reads them in order.
   *  Set through `setIndex`: a write of the field itself is told to no reader of the geometry. */
  index: BufferAttribute | null = null
  /** Index ranges drawn with `material[materialIndex]` when a mesh carries several. */
  readonly groups: { start: number; count: number; materialIndex: number }[] = []
  /** Its `drawRange`, whose every write cuts the pages again. */
  private readonly range = watchedRange(() => this._changed(false))
  /** The range drawn: `count` corners of the index from `start`, or of the vertices in order
   *  when it has none; `Infinity` draws to the end. Writing it, or either field, draws anew. */
  get drawRange(): { start: number; count: number } {
    return this.range
  }
  set drawRange({ start, count }: { start: number; count: number }) {
    this.setDrawRange(start, count)
  }
  /** Free room for the data of whoever built the geometry. */
  userData: Record<string, unknown> = {}
  /** The box around every vertex, once computed; `null` until then. */
  boundingBox: Box3 | null = null
  /** The ball around every vertex, once computed; `null` until then. */
  boundingSphere: Sphere | null = null
  /** The family member and arguments that built this shape, while it is still what they built:
   *  what a saved scene stores instead of the vertices. Any later change forgets it. */
  recipe: { type: string; args: unknown[] } | null = null
  /** Bumped by every change of shape: what the world compares to cut the pages again. */
  version = 0
  /** `'dynamic'`: uploaded in place, never cut again. What the page declared, never written by the
   *  engine: one changed on consecutive frames is drawn dynamic by the world that saw it while it
   *  is, and cut static once, with its coarser levels, once unchanged for half a second to a
   *  second; its next change turns it dynamic at once. */
  usage: 'static' | 'dynamic' = 'static'
  /** The box a dynamic geometry's vertices move in, when declared: a rewrite within it is written
   *  in place, one past it serves the same pages in a larger box. Culling reads each page's own
   *  vertices, never this box. */
  maxBounds: Box3 | null = null
  /** Who draws this geometry: every mesh holding it hears its changes. */
  readonly _listeners = createListeners()
  /** Who built it, the world or the application: whether its normalised lists read as stored
   *  (`readsStored`). */
  _owner: 'world' | 'host' = 'world'
  /** Tells every holder the geometry changed; the bounds are forgotten when its positions did. A
   *  geometry no holder hears tells none: the telling makes the list of its arguments at each call,
   *  which a soft body drawn at each image paid for nothing. */
  _changed(moved = true) {
    this.version++
    if (moved) this.boundingBox = this.boundingSphere = null
    this.recipe = null
    if (this._listeners.size) this._listeners.emit()
    return this
  }
  /** Stores a per-vertex list under `name`. */
  setAttribute(name: string, attribute: VertexAttribute) {
    this.attributes[name] = attribute
    const moved = name === 'position'
    if (attribute.kind === 'attribute') attribute._onChange = () => this._changed(moved)
    return this._changed(moved)
  }
  /** The per-vertex list stored under `name`, if any. */
  getAttribute(name: string): VertexAttribute | undefined {
    return this.attributes[name]
  }
  /** Removes the per-vertex list stored under `name`. */
  deleteAttribute(name: string) {
    delete this.attributes[name]
    return this._changed(name === 'position')
  }
  /** The triangle list, or `null`. */
  getIndex() {
    return this.index
  }
  /** Whether a per-vertex list is stored under `name`. */
  hasAttribute(name: string) {
    return name in this.attributes
  }
  /** Sets which vertices make each triangle. */
  setIndex(index: BufferAttribute | ArrayLike<number> | null) {
    const next = index === null || index instanceof BufferAttribute ? index : indexList(index)
    releaseIndex(this, next)
    this.index = next
    if (this.index) this.index._onChange = () => this._changed(false)
    return this._changed(false)
  }
  /** Draws `count` indices from `start` with the mesh's material number `materialIndex`. */
  addGroup(start: number, count: number, materialIndex = 0) {
    this.groups.push({ start, count, materialIndex })
    return this._changed(false)
  }
  /** Draws `count` corners from `start` (`drawRange`). */
  setDrawRange(start: number, count: number) {
    this.range.start = start
    this.range.count = count
    return this
  }
  /** Removes every material group. */
  clearGroups() {
    this.groups.length = 0
    return this._changed(false)
  }
  /** Smooth normals: each vertex averages the faces that share it, weighted by their area; a
   *  triangle naming a vertex the positions do not hold adds nothing (`normalCorners`). */
  computeVertexNormals() {
    const position = this.attributes.position
    if (!position) return this
    const normals = computeNormals(readPoints(position), normalCorners(this))
    return this.setAttribute('normal', new BufferAttribute(normals, 3))
  }
  /** Measures the box around every vertex, and every shape a morph target gives it, and keeps
   *  it in `boundingBox`. */
  computeBoundingBox() {
    return (this.boundingBox = spanBox(this.boundingBox ?? new Box3(), this))
  }
  /** Measures the ball centred on the box and reaching the farthest vertex or morphed vertex, and
   *  keeps it in `boundingSphere`. */
  computeBoundingSphere() {
    return (this.boundingSphere = spanSphere(this.boundingSphere ?? new Sphere(), this))
  }
  /** Moves every position, turns every normal: the geometry itself changes, not a pose. */
  applyMatrix4(m: Matrix4) {
    transformVertices(this, m)
    return this._changed()
  }
  /** Moves every vertex by `(x, y, z)`. */
  translate(x: number, y: number, z: number) {
    return this.applyMatrix4(new Matrix4().makeTranslation(x, y, z))
  }
  /** Turns every vertex around the x axis, by `angle` radians. */
  rotateX(angle: number) {
    return this.applyMatrix4(new Matrix4().makeRotationX(angle))
  }
  /** Turns every vertex around the y axis, by `angle` radians. */
  rotateY(angle: number) {
    return this.applyMatrix4(new Matrix4().makeRotationY(angle))
  }
  /** Turns every vertex around the z axis, by `angle` radians. */
  rotateZ(angle: number) {
    return this.applyMatrix4(new Matrix4().makeRotationZ(angle))
  }
  /** Stretches every vertex by `(x, y, z)`. */
  scale(x: number, y: number, z: number) {
    return this.applyMatrix4(new Matrix4().makeScale(x, y, z))
  }
  /** Moves the geometry so its box is centred on the origin. */
  center() {
    const c = this.computeBoundingBox().getCenter()
    return this.translate(-c.x, -c.y, -c.z)
  }
  /** Reads a loaded mesh's vertices, which no session fetches up front; at once for any other.
   *  Before it, reading them (`array`, `getX`) throws `VERTICES_NOT_LOADED`. */
  async loadVertices() {
    const targets = Object.values(this.morphAttributes).flat()
    const lists = [this.index, ...Object.values(this.attributes), ...targets]
    await Promise.all(lists.map((list) => list?._load()))
    return this
  }
  /** A new geometry with copies of every list, its groups, range, data and bounds, and the
   *  recipe that still builds it. */
  clone() {
    const copy = this.shaped((attribute) => attribute.clone())
    if (this.index) copy.setIndex(this.index.clone())
    copy.boundingBox = this.boundingBox?.clone() ?? null
    copy.boundingSphere = this.boundingSphere?.clone() ?? null
    copy.recipe = this.recipe && { type: this.recipe.type, args: [...this.recipe.args] }
    return copy
  }
  /** A geometry drawing the same corners with no index: every corner of the index, in order, a
   *  vertex of its own, and its draw range as it is. Refused where a corner names no vertex
   *  (`refusedGroups`): the copy would hold a vertex that does not exist. */
  toNonIndexed() {
    if (!this.index) return this.clone()
    const order = refusedGroups(this, 'points', ALL_CORNERS, 'A geometry copied without its index')
    const copy = this.shaped((attribute) => ownAttribute(attribute, order))
    copy.groups.length = 0
    return copy
  }
  /** A new geometry of the same owner, name, groups, range and data, its lists made by `own`. */
  private shaped(own: (attribute: VertexAttribute) => BufferAttribute) {
    const copy = new Geometry()
    copy._owner = this._owner
    copy.name = this.name
    for (const [name, attribute] of Object.entries(this.attributes))
      copy.setAttribute(name, own(attribute))
    for (const [name, targets] of Object.entries(this.morphAttributes))
      copy.morphAttributes[name] = targets.map(own)
    copy.morphTargetsRelative = this.morphTargetsRelative
    for (const group of this.groups) copy.groups.push({ ...group })
    copy.drawRange = { ...this.drawRange }
    copy.userData = jsonCopy(this.userData)
    return copy
  }
  /** Gives the geometry back: runs every release hook once and forgets the holders; a disposed
   *  geometry is drawn by nobody. */
  override dispose() {
    super.dispose()
    this._listeners.clear()
  }
}

/** A `{ start, count }` whose every write tells `changed`: a range edited field by field is
 *  heard as one assigned whole. */
function watchedRange(changed: () => void) {
  const held = { start: 0, count: Infinity }
  const field = (name: keyof typeof held): PropertyDescriptor => ({
    enumerable: true,
    get: () => held[name],
    set: (value: number) => {
      if (held[name] === value) return
      held[name] = value
      changed()
    },
  })
  return Object.defineProperties(
    {},
    { start: field('start'), count: field('count') },
  ) as typeof held
}
