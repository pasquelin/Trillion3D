// A world holding a compiled model of three meshes in two material slots, placed twice, with the
// placed materials a world's contents make (`contents.ts`): the stand-in every dress test opens.
import '../../../wasm/sdkWasm.fixture.ts'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { preparedMaterials } from '../../../scene/host/prepared/materials.ts'
import { createPlacementRows } from '../../../placement/rows/rows.ts'
import { entry } from '../../../api/materialApi.fixture.ts'
import { createWorldMaterials } from '../materials/materials.ts'
import { LoadedModel, placeModel } from './loadedModel.ts'
import { joinWorld } from './modelJoin.fixture.ts'
import { createPlacedMaterials } from './placedMaterials.ts'
import type { ModelMeshSource } from './modelMeshSource.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'

/** A compiled model whose hull and door wear `paint` (slot 0) and whose rail wears `trim` (slot
 *  1); with `cells`, a lamp in `trim` that a partition's cells place. */
export async function paintedModel(cells = false) {
  const plain = { vertexColors: false, flatShading: false, twoSided: false }
  const surfaceOf = preparedMaterials(
    [entry({ name: 'paint', baseColor: [0.2, 0.3, 0.4] }), entry({ name: 'trim' })],
    async () => null,
  )
  const [paint, trim] = [await surfaceOf(0, plain), await surfaceOf(1, plain)]
  const source = new Group()
  const meshes = [paint, trim, paint].map((surface) => new Mesh(new Geometry(), surface as never))
  const links: { meshes: number; placements?: object }[] = meshes.map((_, i) => ({ meshes: i }))
  if (cells) {
    meshes.push(new Mesh(new Geometry(), trim as never))
    links.push({ meshes: 3, placements: createPlacementRows(1) })
  }
  for (const mesh of meshes) source.add(mesh)
  const primitives = links.map(({ meshes: mesh }) => ({ mesh, primitive: 0, pages: [] }))
  const model = new LoadedModel({
    base: 'file:///cache/',
    manifestUrl: 'file:///cache/manifest.json',
    metadataUrl: 'file:///cache/clusters.json',
    metadata: { primitives } as never,
    scene: {
      source,
      associations: new Map(meshes.map((mesh, i) => [mesh, links[i]])),
      partitions: [],
      textureCaches: [],
    } as never,
  })
  return { model, paint, trim }
}

/** The world (`joinWorld`), its model placed twice, a session that tells whether a row draws
 *  with every page resident (`resident`), and the placed materials over them, which say what
 *  they refuse and where a slot is not drawn. */
export async function dressedWorld({ cells = false } = {}) {
  const world = joinWorld()
  const { model: first, paint, trim } = await paintedModel(cells)
  const second = placeModel(first)
  const notDrawn: string[] = []
  const notices: string[] = []
  const materials = createWorldMaterials((parameter) => notDrawn.push(parameter))
  const resident = { now: true }
  /** The models no image drew, and whether each one's own join ended. */
  const unseen = new Set<LoadedModel>(),
    ended = { now: true }
  world.session.sourceResident = () => resident.now
  const written: LoadedModel[] = []
  const dressing = createPlacedMaterials({
    ...{ models: world.models, materials, record: world.joins.record },
    write: (model) => {
      written.push(model)
      world.scene.updateMatrixWorld(true)
      world.models.pose(model, true)
    },
    ...{ keeps: () => false, unseen, settled: () => ended.now },
    refused: (what, reason) => world.said.push([what, reason]),
    notDrawn: (what, reason) => notices.push(`${what}: ${reason}`),
  })
  // Each listed, read for its dress as the world reads a model it lists (`contents.ts`).
  for (const model of [first, second]) {
    world.add(model)
    dressing.restyle(model)
  }
  /** `model` wears `worn` in `slot`, its dress read again as a world's link tells it
   *  (`../link.ts`, `writtenContent`). */
  const wear = (model: LoadedModel, slot: number | string, worn: Material | null) => {
    model.setMaterial(slot, worn)
    dressing.restyle(model)
  }
  // Each holds its row of the record's sources, as the world places them before a session opens.
  world.models.place(first)
  world.models.place(second)
  /** Each source's rows, its file's first: whether each placement's row is shown. */
  const shown = () =>
    (world.models.drawsOf(first).rowed as ModelMeshSource[]).map(
      ({ base, rows }) => `${base ? 'variant' : 'file'} ${rows.live[0]}${rows.live[1]}`,
    )
  /** Both placements' rows written as a frame writes them. */
  const pose = () => {
    world.scene.updateMatrixWorld(true)
    for (const model of [first, second]) world.models.pose(model, true)
  }
  return {
    ...{ ...world, first, second, paint, trim, materials, dressing, resident, unseen, ended },
    ...{ notDrawn, notices, written, shown, pose, wear },
  }
}
