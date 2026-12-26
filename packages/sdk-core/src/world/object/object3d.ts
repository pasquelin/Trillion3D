import { TransformNode } from './transformNode.ts'
import { collectSlot, reserveSlot, uncollectSlot } from './objectSpace.ts'
import { copyObject, findByName } from './objectCopy.ts'
import { bindPose, readPose, releasePose } from './objectPose.ts'
import { lookAtNode } from '../transform/lookAt.ts'
import { noteFarFieldEdit, noteNodeWrite } from '../../scene/core/nodeEdits.ts'
import * as read from '../transform/read.ts'
import { Vector3 } from '../math/vector3.ts'
import { Euler } from '../math/euler.ts'
import { Quaternion } from '../math/quaternion.ts'
import { Matrix4 } from '../math/matrix4.ts'
import type { Box3 } from '../math/box3.ts'
import type { SceneLink } from './sceneLink.ts'
import {
  defineOffsetSwitches,
  loadPriorityAccessor,
  noteRowField,
  type ShadowCacheInvalidation,
} from './offsetSwitches.ts'
import type { GrassUnder, ObjectMobility } from '../../contracts/objectAbi.ts'
import type { LoadPriority } from '../../contracts/loadPriority.ts'
import { defineRenamedFields } from '../../contracts/renamedNames.ts'
import type { LightGroups } from '../../contracts/lightGroupsAbi.ts'
import type { MarkedDepthStencilWriteMask } from '../../contracts/markedDepthAbi.ts'
import type { ShadowCapsuleBody } from '../../contracts/bodyShadowOptions.ts'
import { groupBodyOf, type ObjectPhysics, type PhysicsOption } from '../../physics/body/engine.ts'
import {
  defineBacked,
  defineStore,
  nodeChecker,
  nodeType,
  switchChecker,
} from '../fields/fieldCheck.ts'

/** The checks of a node's fields its accessors below run, each kind read once: a write of a light or
 *  a mesh is checked as a write by name of it checks it (`fieldCheck.ts`). */
const checkRenderOrder = nodeChecker('renderOrder'),
  checkVisible = switchChecker('visible'),
  checkCastShadow = switchChecker('castShadow'),
  checkCastsShadowMaps = switchChecker('castsShadowMaps'),
  checkFarField = switchChecker('farField'),
  checkEditorHelper = switchChecker('editorHelper')

/** Scratch values of the pose methods below — the world reads too: none of them allocates. */
const aim = new Vector3(),
  turn = new Quaternion(),
  along = new Vector3(),
  applied = new Matrix4(),
  at = new Float64Array(4)

/** The object an `attach` is adding: its pose is told once it is the one kept, never the one between
 *  — a body told another scale is made again, its speed lost. */
let attaching: Object3D | null = null

/** A node of the scene, as a page writes it: `position`, `rotation`, `quaternion` and `scale` are
 *  live values whose writes land in the engine's transform tree, and reach the world it is in. */
export class Object3D extends TransformNode {
  /** Always `true`: tells a scene node apart. */ readonly isObject3D = true as const
  /** The kind of node: `'Mesh'`, `'Group'`…; a mesh's `'Mesh'` or its primitive, a light's its
   *  kind's. @defaultValue "Object3D" */
  type = 'Object3D'
  /** Where the node stands, from its parent. */ readonly position = new Vector3()
  /** How the node is turned, as three angles. */ readonly rotation = new Euler()
  /** How the node is turned, as a quaternion. */ readonly quaternion = new Quaternion()
  /** How the node is stretched on each axis. */ readonly scale = new Vector3(1, 1, 1)
  /** Which way is up for `lookAt`. */ readonly up = new Vector3(0, 1, 0)
  private _renderOrder = 0
  /** Which of two objects shows where their surfaces meet: among see-through things and decals over one pixel, the greater
   *  is laid last; where two objects have a face in one plane and those faces overlap (a poster flat on a wall), the greater
   *  shows, and of two equal orders the one placed later. Outside such a plane it changes nothing for an opaque object.
   *  @defaultValue 0 */
  get renderOrder() {
    return this._renderOrder
  }
  set renderOrder(value: number) {
    const order = checkRenderOrder(this, value) as number
    if (order === this._renderOrder) return
    this._renderOrder = order
    // Its rows carry it beside the switches: their readers hear it as they hear a switch's write.
    noteRowField(this)
  }
  /** Free room for the page's own data. */ userData: Record<string, unknown> = {}
  private _linkedTo: SceneLink | null = null
  constructor() {
    const slot = reserveSlot()
    super(slot.state, slot.id, slot.index, slot.visible)
    collectSlot(this, slot)
    bindPose(this, slot.state.tree)
  }
  /** The world this node is drawn by; set on attach, cleared on detach. */ get _link() {
    return this._linkedTo
  }
  set _link(link: SceneLink | null) {
    if (!this._linkedTo !== !link) this.linked(!!link)
    this._linkedTo = link
  }
  /** It entered a world (`true`) or left one. */ protected linked(_inWorld: boolean) {}
  /** A node's transform tree, for an owner placing nodes by the thousand (`_link.posed`). */
  static _treeOf(node: Object3D) {
    return node.state.tree
  }
  /** Whether the node and its children are drawn. @defaultValue true */ override get visible() {
    return super.visible
  }
  override set visible(value: boolean) {
    this.holdVisible(checkVisible(this, value) as boolean)
  }
  /** Holds `value`, checked already: by the accessor, or when its animation was bound. */
  private holdVisible(value: boolean) {
    const was = super.visible
    super.visible = value
    if (super.visible !== was) this._link?.pose(this)
  }
  private _castShadow = false
  /** Whether the node casts shadows: a mesh and a light do unless set `false` (their own
   *  `castShadow`), a bare node or a group only when set `true`. A mesh set `false` still receives
   *  the shadows of others. @defaultValue false */
  get castShadow() {
    return this._castShadow
  }
  set castShadow(value: boolean) {
    this.holdCastShadow(checkCastShadow(this, value) as boolean)
  }
  /** Holds `value`, checked already. */
  private holdCastShadow(value: boolean) {
    if (value === this._castShadow) return
    noteNodeWrite(this)
    this._castShadow = value
    this._link?.shadow?.(this)
  }
  private _castsShadowMaps = true
  /** Whether the node's surface is drawn into the lights' shadow maps: `true` by default, on every
   *  node. A mesh is one primitive of its model, one material: set `false`, that primitive leaves
   *  the shadow maps and, while another primitive of its model casts into them, nothing else — the
   *  distance fields, the global illumination, the contact shadows and the views still hold it. A
   *  model none of whose primitives casts into the maps (a model of one primitive set `false` is one)
   *  casts nothing at all, the distance fields' shadows included, as one mesh does. A node that casts
   *  none at all says `castShadow = false`, which gates first: `castsShadowMaps = true` never makes a
   *  node with `castShadow = false` cast. A thin opaque trim that costs shadow pages for a shadow
   *  nobody reads wants it off. @defaultValue true */
  get castsShadowMaps() {
    return this._castsShadowMaps
  }
  set castsShadowMaps(value: boolean) {
    this.holdCastsShadowMaps(checkCastsShadowMaps(this, value) as boolean)
  }
  /** Holds `value`, checked already. */
  private holdCastsShadowMaps(value: boolean) {
    if (value === this._castsShadowMaps) return
    noteNodeWrite(this)
    this._castsShadowMaps = value
    this._link?.shadow?.(this)
  }
  private _farField = false
  /** Whether the node is a far-field object: one the primed depth pyramid draws
   *  (`hizPrime`, `hizPrimeFarFieldOnly`), a coarse, small draw of the flagged objects that the cut's
   *  main pass tests against when the view has no pyramid of the image before; `false` by default,
   *  on every node. It changes nothing of the image drawn. A compiled object takes the job's
   *  `farField` of its object settings. @defaultValue false */
  get farField() {
    return this._farField
  }
  set farField(value: boolean) {
    this.holdFarField(checkFarField(this, value) as boolean)
  }
  /** Holds `value`, checked already. */
  private holdFarField(value: boolean) {
    if (value === this._farField) return
    noteNodeWrite(this)
    noteFarFieldEdit()
    this._farField = value
  }
  /** Whether the object's surfaces evaluate their `worldPositionOffset`; `true` by default.
   *  @defaultValue true */
  declare evaluateWorldPositionOffset: boolean
  /** Metres from the camera to the centre of the object's bounds past which its offset stops; `0`, never.
   *  @defaultValue 0 @unit metres */
  declare worldPositionOffsetDisableDistance: number
  /** Whether the offset is a motion for the temporal antialiasing and the motion blur; `true` by default.
   *  @defaultValue true */
  declare worldPositionOffsetWritesVelocity: boolean
  /** How its shadows are kept while its offset moves it: `auto`, `always`, `rigid` or `static`.
   *  @defaultValue "auto" */
  declare shadowCacheInvalidation: ShadowCacheInvalidation
  /** Whether the object is often moving: `movable` has its shadows cached in the dynamic layer from
   *  the frame it joins the scene, `static` and `stationary` in the static layer until it first moves;
   *  each goes back to the static layer once still for `shadowCacheFramesStaticThreshold` frames,
   *  and a node a page moves (an editor's drag) has no motion for the antialiasing from the frame
   *  after its last move. Its geometry rewritten on consecutive frames is drawn dynamic and cut
   *  static again once unchanged for half a second to a second, unless it declares
   *  `usage: 'dynamic'`.
   *  `undefined` (the default) is `movable` for an object a skin or a morph deforms, `static` for
   *  any other. @defaultValue null */
  declare mobility: ObjectMobility | undefined
  /** Whether the object is drawn as a first-person one (the hands and the weapon of a player): it
   *  casts no dynamic shadow of its own, and its pixels wear the first-person mark the shadows treat
   *  apart; `false` by default, and never with `firstPersonWorldSpaceRepresentation`.
   *  @defaultValue false */
  declare firstPerson: boolean
  /** Whether the object stands, in the world, for a first-person one (the body of the player): the
   *  owner's view does not see it, and it casts its shadow into the first-person clipmap of the suns
   *  (`shadowFirstPersonClipmap`), apart from the regular maps, and the view that owns it (the main
   *  camera's) does not draw it; `false` by default, and never with `firstPerson`.
   *  @defaultValue false */
  declare firstPersonWorldSpaceRepresentation: boolean
  /** Whether the object goes on casting its shadows while it is hidden (`visible = false`, or under
   *  a hidden node): no view draws it, the shadow maps do; `false` by default, and read only for an
   *  object that casts shadows and is no `firstPersonWorldSpaceRepresentation`.
   *  @defaultValue false */
  declare castHiddenShadow: boolean
  /** Whether the object is held out of the image's alpha: with the alpha holdout in effect
   *  (`primitiveAlphaHoldout`, `propagateAlpha`) its pixels draw black, lit by nothing, and punch a hole
   *  in it; `false` by default. @defaultValue false */
  declare holdout: boolean
  /** Whether the object stops the contact shadow rays the lights cast from the pixels around it
   *  (`contactShadows`, a light's `contactShadowLength`): `true` by default; `false` lets the rays
   *  through the object's pixels, which then cast no contact shadow, whatever its material.
   *  @defaultValue true */
  declare castContactShadow: boolean
  /** Whether the object enters the scene of the distance fields (the global field, the field shadows): `true` by default; `false` leaves it out of both, whatever its mesh holds. It also needs
   *  a dynamic shadow (`castShadow`) and a distance field of its mesh to be traced.
   *  @defaultValue true */
  declare affectDistanceFieldLighting: boolean
  /** Whether the object's `shadowCapsules` cast a soft shadow on the scene from the lights
   *  (`bodyDirectShadows`); `false` by default. Needs a dynamic shadow. @defaultValue false */
  declare castCapsuleDirectShadow: boolean
  /** Whether the object casts a volumetric translucent shadow, a shadow of its translucent surfaces' opacity into the classic shadow maps of the
   *  lights that let translucent surfaces cast (`translucentObjectShadows`); `false` by default. Needs a dynamic shadow.
   *  @defaultValue false */
  declare castVolumetricTranslucentShadow: boolean
  /** Whether the object's `shadowCapsules` cast a soft shadow on the sky and the indirect light
   *  (`bodyIndirectShadows`); `false` by default. @defaultValue false */
  declare castCapsuleIndirectShadow: boolean
  /** The share of the indirect light that stays under the object's indirect body shadow, from 0 to 1;
   *  0.1 by default. @defaultValue 0.1 */
  declare capsuleIndirectShadowMinVisibility: number
  /** The spheres and capsules, fitted to the object's bones, that cast its body shadows: none by
   *  default. The value read is frozen: write a whole list to change it. */
  declare shadowCapsules: readonly ShadowCapsuleBody[]
  /** The light groups the object is in (`{ channel0, channel1, channel2 }`, each true or false):
   *  a light lights its surfaces, and its shadow holds it, only where the object and the light share a
   *  channel (`SceneLight.lightGroups`). Channel 0 alone by default; no channel at all is legal
   *  and lights the object by no light. The value read is frozen: write a whole set to change it.
   *  @defaultValue {"channel0": true, "channel1": false, "channel2": false} */
  declare lightGroups: Readonly<LightGroups>
  /** Whether the object is hidden from the views that belong to its owner (a camera whose `owner` is
   *  this object or a node above it), still drawn for every other view; `false` by default.
   *  @defaultValue false */
  declare ownerNoSee: boolean
  /** Whether the object is drawn for the views that belong to its owner alone, hidden from every
   *  other view, those of cameras that name no owner included; `false` by default.
   *  @defaultValue false */
  declare onlyOwnerSee: boolean
  /** Whether the object is drawn into the marked depth of the view (`markedDepth`), whatever stands in front of it, for an outline or a
   *  post-process material to read; `false` by default. @defaultValue false */
  declare renderMarkedDepth: boolean
  /** The value, from 0 to 255, the object's pixels write into the custom stencil (the `markedDepth` mode that writes it, 3); 0 by default.
   *  @defaultValue 0 */
  declare markedDepthStencilValue: number
  /** How the object writes its stencil value: `'default'` writes the whole value, 255 or one bit (1, 2, 4, 8, 16, 32, 64, 128) the value under
   *  that mask, on the pixels where the object is in front among the objects that ask; the bits are not merged ignoring the depth;
   *  `'default'` by default. */
  declare markedDepthStencilWriteMask: MarkedDepthStencilWriteMask
  /** Whether the captures of the scene that lights it draw the object: the cube captures and
   *  the sky light's captured scene; `true` by default. `false` leaves it out of them, the views
   *  still drawing it. @defaultValue true */
  declare visibleInReflections: boolean
  /** Whether the rays traced through the scene's triangles meet the object (the mirror
   *  reflections' walk); `true` by default. `false` leaves it to the distance fields alone.
   *  @defaultValue true */
  declare visibleInRayTracing: boolean
  /** Whether the object gives the indirect light: its imprints in the surface atlas, through which it
   *  bounces light and shows in what the rays read of the scene; `true` by default. `false` gives
   *  it none: a ray that meets it there reads it dark. @defaultValue true */
  declare affectIndirectLighting: boolean
  /** Metres from the eye to the object's bounds past which it is not drawn, cast nor traced, scaled
   *  as a compiled object's draw distance (`cutViewDistanceScale`); `0`, the default, none. An
   *  instanced mesh's instances are each tested at their centre. @defaultValue 0 @unit metres */
  declare maxDrawDistance: number
  /** What the object does to a terrain's blades of grass under it: `auto` clears them where it is
   *  fixed — no `movable` mobility, no dynamic nor kinematic body on it or above it — and opaque —
   *  no see-through nor cut-out surface —, and the grass clears under objects
   *  (`clearUnderObjects`, on by default); `clear` always clears them, `keep` never does, the grass
   *  shown under it even in auto. A blade is cleared only where the object comes lower than its
   *  tip: a high table keeps the grass under it, a rock, a floor or a slab clears it. A compiled
   *  model clears by its collision surface (`model.surface()`). @defaultValue "auto" */
  declare grassUnder: GrassUnder
  /** Its load priority on the one scale (`LOAD_PRIORITY`), 0 (the highest) to 255 (the
   *  lowest); a word written — `critical` 0, `high` 64, `normal` 128, `low` 192, `deferred` 255 —
   *  is read as its mark. Read by what loads it and what lies under it — a mesh made by code, the
   *  meshes of an imported model — unless they hold one of their own: `critical` loads before
   *  every view band and holds the session's first image wherever it stands (the player, a
   *  vehicle, the world's interface); `deferred` loads after them all and holds nothing; any other
   *  ranks within its band (ahead, beside, behind, past the reach), the lower first. Written a
   *  word or a number (`LoadPriority`), read its number. With no value written — never written,
   *  or unset by `undefined` or `null` — the node follows its parent, read 128 at the root; a 128
   *  written holds as the node's own, whatever its parent's. @defaultValue 128 */
  get loadPriority(): number {
    return LOAD_PRIORITY_ACCESSOR.get.call(this) as number
  }
  set loadPriority(priority: LoadPriority | null | undefined) {
    LOAD_PRIORITY_ACCESSOR.set.call(this, priority)
  }
  override get parent(): Object3D | null {
    return super.parent as Object3D | null
  }
  override get children(): readonly Object3D[] {
    return super.children as readonly Object3D[]
  }
  /** A viewer looks down `-z`: cameras and lights say so. */
  protected get looksDownNegativeZ() {
    return false
  }
  /** Makes objects children of this node. The world hears every parent whose children changed —
   *  a moved object's former one too —, those an add made before a refusal included. */
  override add(...objects: Object3D[]) {
    const link = this._link
    try {
      for (const object of objects) {
        if (object === this) continue
        const former = object.parent,
          given = former && former !== this
        // Every refusal — a ring, a stale node, another root — comes before anything moves.
        super.add(object)
        if (given) {
          const left = former._link
          // The world it left hears it go; one in this same world hears its former parent changed,
          // and that it moved: it stands under another, its bodies with it.
          if (left !== link) object.traverse((node) => (node._link = null))
          else if (object !== attaching) link?.pose(object)
          left?.structure(former)
        }
        // A node entering the world is read whole again: what it gained while out of it included. One
        // given to another parent of the same world is placed again as it is.
        object.traverse((node) => {
          if (node._link !== link) node._link = link
          else if (!given) return
          link?.entered?.(node)
        })
      }
    } finally {
      link?.structure(this)
    }
    return this
  }
  /** Takes children off this node; its world hears it, a refusal on the way or not. */
  override remove(...objects: Object3D[]) {
    try {
      if (objects.length > 1) Object3D.leaveTogether(this, () => this.takeOff(objects))
      else this.takeOff(objects)
    } finally {
      this._link?.structure(this)
    }
    return this
  }
  private takeOff(objects: readonly Object3D[]) {
    for (const object of objects) {
      if (object.parent !== this) continue
      super.remove(object)
      object.traverse((node) => (node._link = null))
    }
  }
  /** Adds `child` where it stands (`SceneNode.attach`). */
  override attach(child: Object3D) {
    if (child === this) return this
    const outer = attaching
    attaching = child
    try {
      super.attach(child)
    } finally {
      attaching = outer
    }
    readPose(child, this.state.tree)
    return this
  }
  /** Frees it and all below it now, not when collected; off its world. Each node of it is told
   *  first (`_destroying`), while it still stands where it stood. A node already destroyed is
   *  refused by name (`STALE_SCENE_NODE`) before any is told: what a node let go is not let go
   *  twice. */ override destroy() {
    this.assertAlive()
    this.traverse((node) => node._destroying())
    this.removeFromParent()
    this.traverse((node) => {
      uncollectSlot(node)
      releasePose(node, this.state.tree)
    })
    super.destroy()
  }
  /** This node, or one above it, is being destroyed: what it holds across frames is let go here,
   *  its world still readable. Nothing by default. */
  protected _destroying() {}
  /** Takes the node off its parent. */ removeFromParent() {
    this.parent?.remove(this)
    return this
  }
  /** A node of this class with the same values, and copies of its children unless told not to. */
  override clone(recursive = true): this {
    return this.blank().copy(this, recursive)
  }
  /** An empty node of this class, what `clone` fills: a class whose constructor takes arguments
   *  says how to make one. */
  protected blank(): this {
    return new (this.constructor as new () => this)()
  }
  /** Takes `source`'s values, and copies of its children unless told not to. */
  override copy(source: Object3D, recursive = true) {
    return copyObject(this, source, recursive)
  }
  /** Takes every child off this node: one `remove` each, so a node of any number of children is
   *  cleared. */ override clear() {
    for (const child of this.children.slice()) this.remove(child)
    return this
  }
  /** Calls `fn` on this node and all below it, each list of children read by index: a walk run
   *  every frame makes no iterator. */
  traverse(fn: (node: Object3D) => void) {
    fn(this)
    const children = this.children
    for (let i = 0; i < children.length; i++) children[i].traverse(fn)
  }
  /** Calls `fn` on each visible node from here down, by index as `traverse`. */
  traverseVisible(fn: (node: Object3D) => void) {
    if (!this.visible) return
    fn(this)
    const children = this.children
    for (let i = 0; i < children.length; i++) children[i].traverseVisible(fn)
  }
  /** The first node below with this name. */ getObjectByName(name: string): Object3D | undefined {
    return findByName(this, name)
  }
  /** Composes the local matrix from the pose. */
  updateMatrix() {
    this.matrix.compose(this.position, this.quaternion, this.scale)
    this.matrixWorldNeedsUpdate = true
  }
  /** Applies `m` on top of the node's pose, then reads the pose back out of the product. */
  applyMatrix4(m: { elements: ArrayLike<number> }) {
    if (this.matrixAutoUpdate) this.updateMatrix()
    this.matrix.premultiply(applied.fromArray(m.elements))
    this.matrix.decompose(this.position, this.quaternion, this.scale)
  }
  /** Turns the node toward a world point (`lookAtNode`): `+z` at it, `-z` for a viewer. */
  lookAt(x: number | { x: number; y: number; z: number }, y = 0, z = 0) {
    if (typeof x === 'number') aim.set(x, y, z)
    else aim.copy(x)
    const tree = this.state.tree
    this.takeChainStorage()
    lookAtNode(tree, this.index, aim.x, aim.y, aim.z, this.up.elements, this.looksDownNegativeZ)
    readPose(this, tree)
  }
  /** Turns the node around `axis` by `angle` radians. */
  rotateOnAxis(axis: { x: number; y: number; z: number }, angle: number) {
    this.quaternion.multiply(turn.setFromAxisAngle(axis, angle))
    return this
  }
  /** Turns the node around its own x axis. */ rotateX(angle: number) {
    return this.rotateOnAxis({ x: 1, y: 0, z: 0 }, angle)
  }
  /** Turns the node around its own y axis. */ rotateY(angle: number) {
    return this.rotateOnAxis({ x: 0, y: 1, z: 0 }, angle)
  }
  /** Turns the node around its own z axis. */ rotateZ(angle: number) {
    return this.rotateOnAxis({ x: 0, y: 0, z: 1 }, angle)
  }
  /** Moves the node along its own `axis`. */
  translateOnAxis(axis: { x: number; y: number; z: number }, distance: number) {
    along.set(axis.x, axis.y, axis.z).applyQuaternion(this.quaternion)
    this.position.addScaledVector(along, distance)
    return this
  }
  /** The way the node faces in the world. */ getWorldDirection(out = new Vector3()) {
    this.takeChainStorage()
    const d = read.nodeWorldDirection(at, this.state.tree, this.index, this.looksDownNegativeZ)
    return out.set(d[0], d[1], d[2])
  }
  /** The box of this node's own content, local frame; a plain node holds none. */
  localBounds(): Box3 | null {
    return null
  }
  /**
   * Whether the node is an editor's helper — a lamp's or a camera's body, a marker the scene is
   * worked with, never its content —: written `true`, it and its subtree cast no shadow and give no
   * indirect light, and the captures of the scene that light it, the rays traced through it and the
   * distance fields leave them out (`castShadow`, `affectIndirectLighting`, `visibleInReflections`,
   * `visibleInRayTracing`, `affectDistanceFieldLighting`, each written `false`); written `false`,
   * each back to its default. A light among them keeps its own shadows: its `castShadow` is the
   * light's, never a body's. Read, whether the node holds them all so. The views still draw it, and
   * `world.raycast` meets it.
   * @defaultValue false
   */
  get editorHelper() {
    return (
      (nodeType(this) === 'Light' || !this.castShadow) &&
      !this.affectIndirectLighting &&
      !this.visibleInReflections &&
      !this.visibleInRayTracing &&
      !this.affectDistanceFieldLighting
    )
  }
  set editorHelper(written: boolean) {
    const on = checkEditorHelper(this, written) as boolean
    this.traverse((node) => {
      // A mesh casts by default, any other node only when asked (`castShadow`); a light's is its own.
      const type = nodeType(node)
      if (type !== 'Light') node.castShadow = !on && type === 'Mesh'
      node.affectIndirectLighting = !on
      node.visibleInReflections = !on
      node.visibleInRayTracing = !on
      node.affectDistanceFieldLighting = !on
    })
  }
  // Each checked field's unchecked store (`defineStore`): what a copy and a bound animation write;
  // the render order's is its plain field (`defineBacked`), which an animation writes straight.
  static {
    const proto = Object3D.prototype
    defineBacked(proto, 'renderOrder', '_renderOrder')
    defineStore(proto, 'visible', function (this: Object3D, value: boolean) {
      this.holdVisible(value)
    })
    defineStore(proto, 'castShadow', function (this: Object3D, value: boolean) {
      this.holdCastShadow(value)
    })
    defineStore(proto, 'castsShadowMaps', function (this: Object3D, value: boolean) {
      this.holdCastsShadowMaps(value)
    })
    defineStore(proto, 'farField', function (this: Object3D, value: boolean) {
      this.holdFarField(value)
    })
  }
}

/** The switch behind `Object3D.loadPriority`'s typed accessors (`loadPriorityAccessor`). */
const LOAD_PRIORITY_ACCESSOR = loadPriorityAccessor()
defineOffsetSwitches(Object3D.prototype)
// A node's field written under the name it had before it was renamed (`mesh.renderMarkedDepth`) is
// its field under the new one, said once.
defineRenamedFields(Object3D.prototype)

/** Whether `body` moves — any but a static one: dynamic, kinematic, or a soft body (a cloth, a rope,
 *  a volume) —: all a node's rows and its children's read of the body that carries them (no tyre
 *  mark, `PLACEMENT_NO_MARKS`). */
export const bodyMoves = (body: ObjectPhysics | null | undefined) =>
  !!body && body.type !== 'static'

let bodiesTurned = 0

/** How many times a node's body set turned whether a body that moves carries it and its children
 *  (`noteBodySet`): a reader that holds what carries a node under a count reads it again when the
 *  count moves — no other write moves it, where the count of switch edits moves at any. */
export const bodyTurns = () => bodiesTurned

/** `node`'s body set — a mesh's or a group's —, `before` the one it held. Set to the one it held,
 *  the body is made again of it as it stands (`PhysicsHost.rebuild`), never only its matter sent:
 *  what the page changed in place (its shape's arrays, `quad`, its materials) reaches the
 *  simulation. Its rows and its children's carry whether a body that moves carries them (no tyre
 *  mark), so where that turns (`bodyMoves`) their readers hear it as they hear a switch's write,
 *  and the count of turns moves (`bodyTurns`). */
export function noteBodySet(
  node: Object3D,
  before: ObjectPhysics | null | undefined,
  after: ObjectPhysics | null | undefined,
) {
  if (before && before === after) before._host?.rebuild(before)
  else before?._host?.left?.(before)
  if (bodyMoves(after) === bodyMoves(before)) return
  bodiesTurned++
  noteRowField(node)
}

/** A node that groups others: one body of the physics, its children moving with it, when its
 *  `physics` declares a shape. */
export class Group extends Object3D {
  /** Always `true`: tells a group apart. */ readonly isGroup = true as const
  /** The kind of node, `'Group'`. @defaultValue "Group" */ override type = 'Group'
  declare private _physics?: ObjectPhysics | null
  /**
   * The group as one body of the world's physics, `null` when it is none: its children move with
   * it, as a mesh's do, and its handlers hear its contacts. Set as a mesh's is, but with its shape
   * declared — a box, sphere, capsule or cylinder, `{ type: 'compound', parts }` or a height field
   * —: a group has no geometry to take one from. Set without one, with one read from vertices
   * (`'hull'`, `'triangles'`) or as a soft body, it is refused at the write, `PHYSICS_FAILED`
   * naming the group; a sphere, capsule or cylinder its scale stretches is refused, named, by the
   * frame that would make it. Set to the one it holds, made again of it as it stands, as a mesh's.
   * A clone holds none, as a mesh's.
   * @defaultValue null
   * @example pistol.physics = { type: 'dynamic', mass: 0.9, shape: { type: 'box', halfExtents: [0.02, 0.07, 0.1] } }
   */
  get physics(): ObjectPhysics | null {
    return this._physics ?? null
  }
  set physics(option: PhysicsOption | ObjectPhysics | null) {
    const before = this._physics
    this._physics = groupBodyOf(option, this)
    // Nothing drawn changes: the physics reads it again at its next frame — the same body set
    // again, made again —; its children's rows hear whether a body that moves carries them
    // (`noteBodySet`).
    this._link?.collision?.(this)
    noteBodySet(this, before, this._physics)
  }
}
