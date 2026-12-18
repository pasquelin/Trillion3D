import '../../../wasm/sdkWasm.fixture.ts'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { createPlacementRows, PlacementRows } from '../../../placement/rows/rows.ts'
import { LoadedModel, placeModel } from './loadedModel.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'

/** The models of a world that loaded none: posing a model there writes nothing. */
export const noModels = () => createWorldModels(createWorldRanks())

/** Where row `row` of `rows` stands on x and y, and whether it is drawn. */
export const rowAt = (rows: PlacementRows, row: number) => [
  rows.matrices[16 * row + 12],
  rows.matrices[16 * row + 13],
  rows.live[row],
]

/** The links of `count` meshes, ranked in order. */
export const meshLinks = (count: number) => Array.from({ length: count }, (_, i) => ({ meshes: i }))

/** A model whose graph holds a mesh for each of `links` — its association —, the one shape of a
 *  loaded one a world reads: its manifest's primitives and `texturePreviews`, its graph, its
 *  `partitions` and its `textureCaches` (none by default: it draws no texture), nothing of its
 *  pages. */
export function loadedModel(
  links: readonly { meshes: number; placements?: ReturnType<typeof createPlacementRows> }[],
  {
    partitions = [],
    textureCaches = [],
    texturePreviews,
  }: { partitions?: object[]; textureCaches?: object[]; texturePreviews?: object[] } = {},
) {
  const source = new Group(),
    drawn = links.map(() => new Mesh(new Geometry(), new Material('meshStandard')))
  for (const mesh of drawn) source.add(mesh)
  const associations = new Map(drawn.map((mesh, i) => [mesh, links[i]]))
  const primitives = links.map((link) => ({ mesh: link.meshes, primitive: 0, pages: [] }))
  const loaded = new LoadedModel({
    base: 'file:///cache/',
    manifestUrl: 'file:///cache/manifest.json',
    metadataUrl: 'file:///cache/clusters.json',
    metadata: { primitives, texturePreviews } as never,
    scene: { source, associations, partitions, textureCaches } as never,
  })
  return { loaded, drawn, source }
}

/** A model of one mesh placed twice, the second placement `other`: the graph's mesh named `mesh`,
 *  and its node. */
export function twoPlacements() {
  const models = createWorldModels(createWorldRanks()),
    { loaded, drawn } = loadedModel([{ meshes: 0 }])
  const other = placeModel(loaded)
  const draws = models.drawsOf(loaded)
  models.place(other)
  drawn[0].name = 'mesh'
  const node = loaded.getObjectByName('mesh')!
  return { models, loaded, drawn, other, draws, node }
}
