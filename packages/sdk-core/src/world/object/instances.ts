import { InstancedMesh } from './instancedMesh.ts'
import type { Mesh } from './mesh.ts'
import type { Object3D } from './object3d.ts'
import { invalidInstances, type InstancePlacements } from './instancePlacements.ts'

/** What `object.instances` may be told. */
export interface InstancesOptions {
  /** How many copies it holds at most: a whole number, 0 or more. */
  capacity: number
}

/** A compiled model a world read (`scene.load`), as `object.instances` knows it. */
export type InstancedModel = Object3D & {
  /** Always `true` on a compiled model (see `isLoadedModel`). */
  readonly isLoadedModel: true
}

/** How a compiled model is drawn at many placements (`object.instances`): set by the browser's
 *  world, which reads every compiled model (`session/world/models/modelInstances.ts`). */
export const modelInstancing: {
  place?: (model: InstancedModel, capacity: number) => InstancedModel & InstancePlacements
} = {}

/** Whether `node` is a compiled model a world read (`scene.load`), rather than any other node: the
 *  one test of it, whatever shape of the model its caller reads (`T`). */
export const isLoadedModel = <T extends object = InstancedModel>(node: object): node is T =>
  (node as Partial<InstancedModel>).isLoadedModel === true

/**
 * `capacity` copies of `source` as one object: a mesh's shape and material (`InstancedMesh`), or a
 * compiled model's every mesh (`ModelInstances`). Either way one row per copy in the batch each
 * mesh is drawn from — never a node or a placement each —, its placements written as one run.
 */
export function instancesOf(source: Mesh, options: InstancesOptions): InstancedMesh
export function instancesOf<M extends InstancedModel>(
  source: M,
  options: InstancesOptions,
): M & InstancePlacements
export function instancesOf(source: Mesh | InstancedModel, { capacity }: InstancesOptions) {
  if (!isLoadedModel(source)) return new InstancedMesh(source.geometry, source.material, capacity)
  const place = modelInstancing.place
  if (!place)
    throw invalidInstances('A model', 'is drawn at many placements by the world that read it', {
      model: source.name,
    })
  return place(source, capacity)
}
