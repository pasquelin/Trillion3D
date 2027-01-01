import { Object3D } from './object3d.ts'
import type { ScenePlanarReflection } from '../../scene/planarReflection/contracts.ts'
import type { SceneCubeCapture } from '../../scene/cubeCapture/contracts.ts'
import type { SceneDensityVolume } from '../../scene/densityVolume/contracts.ts'
import type { SceneFogSphere } from '../../scene/fogSphere/contracts.ts'

/** A planar reflection's settings (`ScenePlanarReflection`) but its name and its place, which its node gives. */
export type PlanarReflectionSettings = Omit<ScenePlanarReflection, 'id' | 'matrix'>
/** A cube capture's settings (`SceneCubeCapture`) but its name and its place, which its node gives. */
export type CubeCaptureSettings = Omit<SceneCubeCapture, 'id' | 'matrix'>
/** A fog sphere's settings (`SceneFogSphere`) but its name and its place, which its node gives. */
export type FogSphereSettings = Omit<SceneFogSphere, 'id' | 'matrix'>
/** A density volume's settings (`SceneDensityVolume`) but its name and its place, which its node gives. */
export interface DensityVolumeSettings extends Omit<SceneDensityVolume, 'id' | 'matrix' | 'cache'> {
  /** The loaded model whose file's nodes `source` and the graph name, where several models of the
   *  scene bring volumes: the first of them that cites one at that node, by default. */
  model?: Object3D
}

/**
 * A NODE THE SESSION DRAWS AN OBJECT OF ITS OWN FOR: placed where the node stands — its world
 * matrix the object's place —, drawn while it and every node above it are visible, gone with it.
 * It moves, hangs under
 * another node and is copied (`clone`) as any node; its `settings` are read at each frame, a write applying from the next.
 */
export class PlacedObject<S extends object> extends Object3D {
  /** Its settings, each field left out at its default; read at each frame. */
  settings: S
  constructor(settings = {} as S) {
    super()
    this.settings = settings
  }
  /** Takes `source`'s node values and, from a placed object, a copy of its settings. */
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    if (source instanceof PlacedObject) this.settings = { ...source.settings }
    return this
  }
}

/** A mirror the scene is drawn in again: its plane the node's local XZ, facing its local +y, reaching
 *  20 metres times its scale along x and z (`ScenePlanarReflection`). */
export class PlanarReflection extends PlacedObject<PlanarReflectionSettings> {
  /** The kind of node, `'PlanarReflection'`. @defaultValue "PlanarReflection" */
  override type = 'PlanarReflection'
}

/** A place the scene is captured from into a cube the surfaces around read as their distant light:
 *  a sphere of `influenceRadius`, or a box of the node's scale as its half extents (`SceneCubeCapture`). */
export class CubeCapture extends PlacedObject<CubeCaptureSettings> {
  /** The kind of node, `'CubeCapture'`. @defaultValue "CubeCapture" */
  override type = 'CubeCapture'
}

/** A sphere of fog placed in the scene: five metres times the node's largest scale in radius, its
 *  height measured along the node's up (`SceneFogSphere`). */
export class FogSphere extends PlacedObject<FogSphereSettings> {
  /** The kind of node, `'FogSphere'`. @defaultValue "FogSphere" */
  override type = 'FogSphere'
}

/** A medium read from a volume file — smoke, fire, a cloud —, its voxels placed by the node's world
 *  matrix after the file's own (`SceneDensityVolume`). */
export class DensityVolume extends PlacedObject<DensityVolumeSettings> {
  /** The kind of node, `'DensityVolume'`. @defaultValue "DensityVolume" */
  override type = 'DensityVolume'
}
