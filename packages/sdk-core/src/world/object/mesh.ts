import { noteBodySet, Object3D } from './object3d.ts'
import { noteContentWrite } from '../../scene/core/nodeEdits.ts'
import type { Listeners } from '../../runtime/listeners.ts'
import { Geometry } from '../geometry/geometry.ts'
import { Material } from '../material/material.ts'
import type { Box3 } from '../math/box3.ts'
import { ObjectPhysics, type PhysicsOption } from '../../physics/body/engine.ts'
import type { Skeleton } from '../animation/engine.ts'
import type { BankTrack } from '../../scene/core/animationBanks.ts'
import type { WaterSurface } from '../../fluids/waterSurface.ts'
import type { WaterBodyOptions } from '../../fluids/waterBody.ts'

/** How the triangles a mesh draws are read from its geometry. */
export type Primitive =
  'triangles' | 'points' | 'lineStrip' | 'lineSegments' | 'lineLoop' | 'sprite'

/** What a mesh in a world hears: a holder whose changes it is told of, when the holder tells any
 *  (the engine's own surfaces tell nothing). */
type Heard = { readonly _listeners?: Listeners }

/**
 * Shape and matter placed in the scene. Replacing either, or writing into either, reaches the
 * world: the geometry's and the material's changes are heard for as long as this mesh wears them.
 * The engine draws its own meshes with its own surfaces (`M`); a page's wear a `Material`.
 */
export class Mesh<M extends object = Material> extends Object3D {
  /** Always `true`: tells a mesh apart from any other object. */
  get isMesh(): true {
    return true
  }
  /** Whether the mesh casts shadows: on unless set `false`; set `false`, it still receives the
   *  shadows of others. @defaultValue true */
  override get castShadow() {
    return super.castShadow
  }
  override set castShadow(value: boolean) {
    super.castShadow = value
  }
  /** The kind of node: `'Mesh'`, or the primitive it reads its geometry as (`'points'`,
   *  `'lineStrip'`…). @defaultValue "Mesh" */
  declare readonly type: string
  // Written only when a morph exists or a body is set: a mesh holds its shape and matter alone.
  /** The weight of each morph target, when the geometry declares any. */
  declare morphTargetInfluences?: number[]
  /** The rank of each morph target by its name. */
  declare morphTargetDictionary?: Record<string, number>
  /** The track of its scene's animation banks it plays, when it is an instanced skinned object's
   *  mesh: the GPU poses it from that track every frame, its skeleton never read
   *  (`../../scene/core/animationBanks.ts`). */
  declare bank?: BankTrack
  /** What the camera's test against the water reads of this mesh when its material is thin water: its underwater material,
   *  its overlap priority and its depth (`../../fluids/waterBody.ts`, all defaults when unset). */
  declare waterBody?: WaterBodyOptions | null
  declare private _physics?: ObjectPhysics | null
  // Written only when set: a mesh that bends by no bones and rides no waves holds neither.
  declare private _skeleton?: Skeleton
  declare private _waves?: WaterSurface | null
  /** What the geometry and materials call while the mesh is in a world; made on its first entry. */
  declare private _heard?: (values?: boolean) => void
  private _geometry: Geometry
  private _material: M | M[]

  /** How the geometry's vertices are read: triangles, points or lines. */
  readonly primitive: Primitive
  constructor(
    geometry: Geometry = new Geometry(),
    material: M | M[] = new Material('meshBasic') as unknown as M,
    primitive: Primitive = 'triangles',
  ) {
    super()
    this.castShadow = true
    this.primitive = primitive
    this.type = primitive === 'triangles' ? 'Mesh' : primitive
    this._geometry = geometry
    this._material = material
    this.updateMorphTargets()
  }
  /** Tells the world this mesh is in that its content changed: only the values of its material's
   *  graph where `values` (`SceneLink.values`); noted as a content write (`noteContentWrite`). */
  private heard(values = false) {
    noteContentWrite(this)
    const link = this._link
    if (values && link?.values) link.values(this)
    else link?.content(this)
  }
  /** Its geometry and materials start telling it their changes (`on`), or stop. */
  private hear(on: boolean) {
    const heard = (this._heard ??= (values?: boolean) => this.heard(values))
    const materials = Array.isArray(this._material) ? this._material : [this._material]
    for (const holder of [this._geometry, ...materials] as Heard[])
      if (on) holder._listeners?.subscribe(heard)
      else holder._listeners?.unsubscribe(heard)
  }
  /** Only a mesh in a world is heard: out of one, nothing it holds keeps a reference to it. */
  protected override linked(inWorld: boolean) {
    this.hear(inWorld)
  }
  /** One zero weight per morph target of the first morphed attribute, named by rank. */
  updateMorphTargets() {
    const morphs = this._geometry.morphAttributes
    const first = Object.keys(morphs)[0]
    if (first === undefined) return
    const influences: number[] = (this.morphTargetInfluences = [])
    const dictionary: Record<string, number> = (this.morphTargetDictionary = {})
    morphs[first].forEach((target, rank) => {
      influences.push(0)
      dictionary[target.name || String(rank)] = rank
    })
  }
  /** The mesh's shape; set another geometry to change it. Setting the one it wears does nothing:
   *  its changes in place reach the world through the geometry itself (`Geometry._changed`). */
  get geometry() {
    return this._geometry
  }
  set geometry(geometry: Geometry) {
    if (geometry === this._geometry) return
    this.wear(() => (this._geometry = geometry))
  }
  /** The mesh's material, or one per group; set another to change it. */
  get material(): M | M[] {
    return this._material
  }
  set material(material: M | M[]) {
    this.wear(() => (this._material = material))
  }
  /** Puts on another geometry or material: heard from the new one when in a world, which is told. */
  private wear(change: () => void) {
    const inWorld = !!this._link
    if (inWorld) this.hear(false)
    change()
    if (inWorld) this.hear(true)
    this.heard()
  }
  /** The bones it bends by, when its geometry carries `skinIndex` and `skinWeight`: the GPU
   *  moves each vertex by its joints every frame. Set another, or none, and the world is told:
   *  where it is drawn is no longer where its geometry lies. */
  get skeleton(): Skeleton | undefined {
    return this._skeleton
  }
  set skeleton(skeleton: Skeleton | undefined) {
    if (skeleton === this._skeleton) return
    this._skeleton = skeleton
    this.heard()
  }
  /** The water surface whose waves carry it (`world.physics.waterSurface`): each vertex, a rest
   *  point of the plane at the surface's level, is moved on the GPU where the waves carry that
   *  point — the numbers buoyancy reads. Unset, a mesh that lies flat on the world's
   *  water at its level is carried by it, and set to it; `null`, never. Set on a mesh already in
   *  a world, the world is told, as a skeleton is. */
  get waves(): WaterSurface | null | undefined {
    return this._waves
  }
  set waves(waves: WaterSurface | null | undefined) {
    if (waves === this._waves) return
    this._waves = waves
    this.heard()
  }
  /**
   * The mesh as a body of the world's physics, `null` when it is none. Set `'static'`,
   * `'dynamic'`, `'kinematic'` or options; the shape is inferred from the geometry. Set to the
   * one it holds, the body is made again of it as it stands: what the page changed in place (its
   * shape's arrays, `quad`, its materials) reaches the simulation.
   * @defaultValue null
   * @example box.physics = 'dynamic'; box.physics.applyImpulse(0, 5, 0);
   */
  get physics(): ObjectPhysics | null {
    return this._physics ?? null
  }
  set physics(option: PhysicsOption | ObjectPhysics | null) {
    const before = this._physics
    this._physics =
      option === null || option instanceof ObjectPhysics ? option : new ObjectPhysics(option)
    // The same body set again: made again, never only its matter sent (`content`).
    if (before && before === this._physics) before._host?.rebuild(before)
    this.heard()
    noteBodySet(this, before, this._physics)
  }
  /** A shallow clone shares this mesh's geometry and material, and keeps its primitive. */
  protected override blank(): this {
    return new Mesh(this.geometry, this.material, this.primitive) as this
  }
  // The copy: the morph weights copied, the geometry and skeleton shared, the
  // materials listed anew.
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    // A bare node or a group gives its transform alone: it wears no shape and no matter.
    if (!(source instanceof Mesh)) return this
    const mesh = source as Mesh<M>
    if (mesh.morphTargetInfluences) this.morphTargetInfluences = mesh.morphTargetInfluences.slice()
    if (mesh.morphTargetDictionary) this.morphTargetDictionary = { ...mesh.morphTargetDictionary }
    // The skeleton is shared: a copy bends by the same bones.
    if (mesh.skeleton) this.skeleton = mesh.skeleton
    // A copy plays the same track: one pose for every instance of it.
    if (mesh.bank) this.bank = mesh.bank
    if (mesh.waves) this.waves = mesh.waves
    // The body's fields are its own: a copy edited does not move the original's.
    if (mesh.waterBody) this.waterBody = { ...mesh.waterBody }
    const worn = mesh.material
    if (Array.isArray(worn) || worn !== this._material)
      this.material = Array.isArray(worn) ? worn.slice() : worn
    if (mesh.geometry !== this._geometry) this.geometry = mesh.geometry
    return this
  }
  override localBounds(): Box3 | null {
    return this._geometry.boundingBox ?? this._geometry.computeBoundingBox()
  }
}
