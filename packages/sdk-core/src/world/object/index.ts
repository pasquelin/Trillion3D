import { Group, type Object3D } from './object3d.ts'
import { Mesh, type Primitive } from './mesh.ts'
import { InstancedMesh } from './instancedMesh.ts'
import { Geometry } from '../geometry/geometry.ts'
import { Material } from '../material/material.ts'
import { Sprite } from './sprite.ts'
import { WaterExclusionVolume } from './waterExclusionVolume.ts'
import { cloneObject } from './clone.ts'
import { instancesOf } from './instances.ts'
import {
  AudioVolume,
  Sound,
  type SoundAmbientZone,
  type SoundBuffer,
  type SoundOptions,
  type SoundReverb,
} from '../../modules/audio/engine.ts'
import {
  DensityVolume,
  FogSphere,
  PlanarReflection,
  CubeCapture,
  type DensityVolumeSettings,
  type FogSphereSettings,
  type PlanarReflectionSettings,
  type CubeCaptureSettings,
} from './placedObjects.ts'

/** A mesh reading its geometry as `primitive`, in the material kind a page gets by default. */
const reading =
  (primitive: Primitive, kind: string) =>
  (geometry: Geometry, material: Material = new Material(kind)) =>
    new Mesh(geometry, material, primitive)

/** The `object` family: shape and matter placed in the scene, and the node that groups them. */
export const object = {
  /**
   * Puts a shape and a material together into something the scene can draw.
   * @param geometry - The shape.
   * @param material - The matter, or one per geometry group.
   */
  mesh: (geometry: Geometry, material?: Material | Material[]) =>
    new Mesh(geometry, material ?? new Material('meshBasic')),
  /**
   * One shape and material drawn at many placements as one object, a forest or a field of rocks:
   * each placement a matrix in the mesh's own frame, culled and its detail chosen on its own;
   * one shadow and visibility for all. Its placements start at the mesh's own pose (identity) and
   * all `capacity` are drawn until `count` says fewer.
   * @param geometry - The shape every placement wears.
   * @param material - The matter, or one per geometry group.
   * @param capacity - How many placements it holds at most.
   * @example const trees = object.instanced(trunk, bark, 10_000); trees.setMatrices(placed); trees.count = placed.length / 16;
   */
  instanced: (geometry: Geometry, material: Material | Material[] | undefined, capacity: number) =>
    new InstancedMesh(geometry, material ?? new Material('meshBasic'), capacity),
  /**
   * Up to `capacity` copies of one source as one object, a field of grass or a forest of compiled
   * trees: a mesh's shape and material (`object.instanced`'s mesh), or every mesh of a compiled
   * model (`scene.load`) — its pages, images and buffers its placements' —, each copy a matrix in
   * the object's own frame, culled, drawn within its `maxDrawDistance` and its detail chosen on
   * its own; one `visible`, `castShadow` and material for all. Each mesh of the source draws one
   * row per copy in one batch: nothing per copy but its row, never a node or a placement. Cost:
   * nothing on the CPU in a frame where no copy is written; `setMatrices` of `k` copies writes and
   * sends their `k` rows of each mesh before the next frame, never the others'.
   * @param source - The mesh, or the compiled model, every copy draws.
   * @param options - `capacity`: how many copies it holds at most.
   * @example const ferns = object.instances(fern, { capacity: 5e4 }); ferns.setMatrices(placed);
   */
  instances: instancesOf,
  /** An empty node that holds other objects, so they move together. */
  group: () => new Group(),
  /**
   * A copy of an object and of everything under it, sharing nothing with it: its shape,
   * materials, lights and fields are copied. A loaded model is not copied: `null` for it, and it
   * is left out of a copied group.
   * @param source - The object to copy.
   */
  clone: cloneObject,
  /**
   * Draws each vertex of a geometry as a dot.
   * @param geometry - The vertices to draw as dots.
   * @param material - How the dots look.
   */
  points: reading('points', 'points'),
  /**
   * Draws a line through the vertices, one after the other.
   * @param geometry - The vertices to join.
   * @param material - How the line looks.
   */
  line: reading('lineStrip', 'line'),
  /**
   * Draws a separate line for each pair of vertices.
   * @param geometry - The vertices to join two by two.
   * @param material - How the lines look.
   */
  lineSegments: reading('lineSegments', 'line'),
  /**
   * Draws a line through the vertices and back to the first.
   * @param geometry - The vertices to join in a loop.
   * @param material - How the line looks.
   */
  lineLoop: reading('lineLoop', 'line'),
  /**
   * A flat picture that always faces the camera, whichever way the camera looks: a unit square,
   * sized by the sprite's scale and turned in the image by its material's `rotation`.
   * @param material - What the square shows: a `material.sprite`; any other kind throws.
   * @example const marker = object.sprite(material.sprite({ map })); marker.scale.set(2, 2, 1);
   */
  sprite: (material?: Material) => new Sprite(material),
  /**
   * A box inside which the camera is out of the water bodies it excludes: a unit cube centred on the node, stretched by its scale
   * and turned with it. By default it excludes every water body it overlaps; `mode` and `bodies` pick which.
   * @param mode - `'allExceptListed'` (default): every body but the listed ones; `'onlyListed'`: the listed ones alone.
   * @param bodies - The meshes carrying the water bodies `mode` names.
   * @example const hold = object.waterExclusion(); hold.scale.set(4, 3, 8); hold.position.set(0, 9, 0); scene.add(hold);
   */
  waterExclusion: (
    mode: 'allExceptListed' | 'onlyListed' = 'allExceptListed',
    bodies: Object3D[] = [],
  ) => {
    const volume = new WaterExclusionVolume()
    volume.mode = mode
    volume.bodies = bodies.slice()
    return volume
  },
  /**
   * A sound placed on the node it is added under, heard by the world's listener from where it
   * stands (`Sound`): it starts as soon as it is in a world's scene, unless `autoplay` is false.
   * @param buffer - The samples it plays (`loader.sound`).
   * @param options - Its fields: `loop`, `volume`, `pitch`, `attenuation` (`null`: heard in the
   *  middle of the head wherever it stands), `autoplay`… each left out keeps its default.
   * @example const bell = object.sound(await loader.sound('bell.ogg'), { loop: true }); tower.add(bell);
   */
  sound: (buffer: SoundBuffer, options?: SoundOptions) => new Sound(buffer, options),
  /**
   * A room of sound (`AudioVolume`): a unit cube centred on the node, stretched by its scale, whose
   * reverb the listener inside hears and whose walls muffle what crosses them.
   * @param reverb - Its reverb (`SoundReverb`), `null` for none; every default when left out.
   * @param zone - What its walls do to the sounds crossing them (`SoundAmbientZone`).
   * @example const hall = object.audioVolume({ decayTime: 3 }); hall.scale.set(20, 8, 30); world.scene.add(hall);
   */
  audioVolume: (reverb: SoundReverb | null = {}, zone: SoundAmbientZone = {}) => {
    const volume = new AudioVolume()
    volume.reverb = reverb
    volume.zone = zone
    return volume
  },
  /**
   * A mirror the scene is drawn in again: the surfaces near its plane — the node's
   * local XZ, facing its local +y, 20 metres times its scale along x and z — read it as their reflection, sharp.
   * @param settings - Its settings (`PlanarReflectionSettings`): `hidden`, `screenPercentage`… each left out at its default.
   * @example const mirror = object.planarReflection({ hidden: [lake] }); mirror.position.y = 1; world.scene.add(mirror);
   */
  planarReflection: (settings: PlanarReflectionSettings = {}) => new PlanarReflection(settings),
  /**
   * A place the scene is captured from into a cube, which the
   * surfaces around it read as their distant light: a sphere of `influenceRadius`, or a box of the node's scale as half extents.
   * @param settings - Its settings (`CubeCaptureSettings`): `shape`, `influenceRadius`… each left out at its default.
   * @example const hall = object.cubeCapture({ shape: 'box' }); hall.scale.set(10, 4, 20); world.scene.add(hall);
   */
  cubeCapture: (settings: CubeCaptureSettings = {}) => new CubeCapture(settings),
  /**
   * A sphere of fog placed in the scene: five metres times the node's largest scale
   * in radius, densest at its centre and thinning with its height along the node's up.
   * @param settings - Its settings (`FogSphereSettings`): `radialDensity`, `heightDensity`… each left out at its default.
   * @example const mist = object.fogSphere({ albedo: [0.8, 0.9, 1] }); mist.scale.setScalar(4); world.scene.add(mist);
   */
  fogSphere: (settings: FogSphereSettings = {}) => new FogSphere(settings),
  /**
   * Smoke, fire or a cloud read from a `.vdb` file the compiler baked: drawn where the node stands,
   * as its `graph` says; removed from the scene, it gives back its memory. Without a `graph` it draws nothing.
   * @param settings - `source`, the index of the file's node that cites the volume, and `graph`, a
   *  graph of the volume domain (`material.graph('volume')`), then what has a default (`DensityVolumeSettings`).
   * @example const smoke = object.densityVolume({ source: 1, graph }); smoke.position.y = 2; world.scene.add(smoke);
   */
  densityVolume: (settings: DensityVolumeSettings) => new DensityVolume(settings),
}
