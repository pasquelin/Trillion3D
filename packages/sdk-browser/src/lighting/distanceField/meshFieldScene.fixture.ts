import type { MeshFieldScene } from './meshFieldScene.ts'

/** A mesh scene at `generation` of one field, its fields' entries its own buffers: what the groups over
 *  a scene bind. */
export const sceneStandIn = (generation = 1) => {
  const fields = [{}, {}, {}]
  return {
    generation,
    count: 1,
    ordered: false,
    bindEntries: (first: number) =>
      fields.map((buffer, k) => ({ binding: first + k, resource: { buffer } })),
  } as unknown as MeshFieldScene
}
