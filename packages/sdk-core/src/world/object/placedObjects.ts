import { Object3D } from './object3d.ts'
import type { ScenePlanarReflection } from '../../scene/planarReflection/contracts.ts'
import type { SceneReflectionCapture } from '../../scene/reflectionCapture/contracts.ts'
import type { SceneLocalFogVolume } from '../../scene/localFog/contracts.ts'

/** A planar reflection's settings (`ScenePlanarReflection`) but its name and its place, which its node gives. */
export type PlanarReflectionSettings = Omit<ScenePlanarReflection, 'id' | 'matrix'>
/** A reflection capture's settings (`SceneReflectionCapture`) but its name and its place, which its node gives. */
export type ReflectionCaptureSettings = Omit<SceneReflectionCapture, 'id' | 'matrix'>
/** A local fog volume's settings (`SceneLocalFogVolume`) but its name and its place, which its node gives. */
export type LocalFogVolumeSettings = Omit<SceneLocalFogVolume, 'id' | 'matrix'>

/**
 * A NODE THE SESSION DRAWS AN OBJECT OF ITS OWN FOR, as an Unreal level holds an actor of its kind: placed where the node stands —
 * its world matrix the object's place —, drawn while it and every node above it are visible, gone with it. It moves, hangs under
 * another node and is copied (`clone`) as any node; its `settings` are read at each frame, a write applying from the next.
 */
export class PlacedObject<S extends object> extends Object3D {
  /** Always `true`: tells a placed object apart. */
  readonly isPlacedObject = true as const
  /** Its settings, each field left out at its default; read at each frame. */
  settings: S
  constructor(settings: S) {
    super()
    this.settings = settings
  }
  protected override blank(): this {
    return new (this.constructor as new (settings: S) => this)(this.settings)
  }
  /** Takes `source`'s node values and, from a placed object, a copy of its settings. */
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    if (source instanceof PlacedObject) this.settings = { ...source.settings }
    return this
  }
}

/** A mirror the scene is drawn in again (Unreal's Planar Reflection): its plane the node's local XZ, facing its local +y, reaching
 *  20 metres times its scale along x and z (`ScenePlanarReflection`). */
export class PlanarReflection extends PlacedObject<PlanarReflectionSettings> {
  /** The kind of node, `'PlanarReflection'`. @defaultValue "PlanarReflection" */
  override type = 'PlanarReflection'
}

/** A place the scene is captured from into a cube the surfaces around read as their distant light (Unreal's Sphere or Box
 *  Reflection Capture): a sphere of `influenceRadius`, or a box of the node's scale as its half extents (`SceneReflectionCapture`). */
export class ReflectionCapture extends PlacedObject<ReflectionCaptureSettings> {
  /** The kind of node, `'ReflectionCapture'`. @defaultValue "ReflectionCapture" */
  override type = 'ReflectionCapture'
}

/** A sphere of fog placed in the scene (Unreal's Local Fog Volume): five metres times the node's largest scale in radius, its
 *  height measured along the node's up (`SceneLocalFogVolume`). */
export class LocalFogVolume extends PlacedObject<LocalFogVolumeSettings> {
  /** The kind of node, `'LocalFogVolume'`. @defaultValue "LocalFogVolume" */
  override type = 'LocalFogVolume'
}

/** Whether `node` is a placed object (`PlacedObject`). */
export const isPlacedObject = (node: unknown): node is PlacedObject<object> =>
  (node as PlacedObject<object> | null)?.isPlacedObject === true
