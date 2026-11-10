// The scene the material API tests open: five table materials worn by six surfaces, and one
// engine that lists its refreshes and the alpha change each one carried.
import type {
  TableMaterial,
  TableTextureSlot,
} from '../../../sdk-core/src/scene/core/tableSurfaces.ts'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Texture } from '../../../sdk-core/src/world/texture/texture.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { preparedMaterials } from '../scene/host/prepared/materials.ts'
import type { Engine } from '../session/engine/types.ts'
import type { AlphaChange } from '../placement/engineSceneUpdates.ts'
import { createExplorerMaterialApi } from './materialApi.ts'
import { webgpuMaterialClassRefusal } from '../frame/io/refreshMaterials.ts'
import type { PageRec } from '../geometry/selection/types.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { drawSourceOf, graphDraws } from '../geometry/selection/drawSource.ts'

const slot = (texture: number): TableTextureSlot => ({
  texture,
  texCoord: 0,
  slotTexCoord: 0,
  transform: null,
})

export const entry = (overrides: Partial<TableMaterial>): TableMaterial => ({
  name: 'surface',
  derivativeTangents: false,
  kind: 'standard',
  alphaMode: 'OPAQUE',
  opacity: 1,
  extensions: {},
  lit: true,
  doubleSided: false,
  backSide: false,
  hasIor: false,
  metalness: 0,
  roughness: 1,
  alphaTest: 0.5,
  normalScale: 1,
  normalScaleY: 1,
  aoIntensity: 1,
  transmission: 0,
  ior: 1.5,
  thickness: 0,
  attenuationDistance: 0,
  baseColor: [1, 1, 1],
  emissive: [0, 0, 0],
  attenuationColor: [1, 1, 1],
  map: null,
  metalnessMap: null,
  roughnessMap: null,
  normalMap: null,
  aoMap: null,
  emissiveMap: null,
  ...overrides,
})

/** Rank 0 opaque with its own map, worn in two geometry variants; rank 1 masked; ranks 2 and 3
 *  share one map; rank 4 blended; rank 5 worn by no source the session opened with: `bark`, the
 *  source of a model joining it later. */
export async function scene(
  materialClassRefusal: typeof webgpuMaterialClassRefusal = webgpuMaterialClassRefusal,
) {
  const textures = [new Texture(), new Texture()]
  const materialOf = preparedMaterials(
    [
      entry({ name: 'floor', map: slot(0), baseColor: [0.5, 0.5, 0.5] }),
      entry({ name: 'leaves', alphaMode: 'MASK' }),
      entry({ name: 'left', map: slot(1) }),
      entry({ name: 'right', map: slot(1) }),
      entry({ name: 'glass', alphaMode: 'BLEND', opacity: 0.25 }),
      entry({ name: 'bark', roughness: 0.75 }),
    ],
    async (from) => textures[from.texture],
  )
  const plain = { vertexColors: false, flatShading: false, twoSided: false }
  const source = new Group()
  const floor = [await materialOf(0, plain), await materialOf(0, { ...plain, vertexColors: true })]
  // Each mesh draws manifest primitive `i/0`: the drawable a created material is assigned to.
  const associations = new Map<Object3D, { meshes: number }>()
  for (const surface of [
    ...floor,
    ...(await Promise.all([1, 2, 3, 4].map((r) => materialOf(r, plain)))),
  ]) {
    const mesh = G.mesh(undefined, surface)
    source.add(mesh)
    associations.set(mesh, { meshes: associations.size })
  }
  // One entry per refresh: the alpha change it carried, `undefined` for values alone.
  const refreshes: (AlphaChange | undefined)[] = []
  // One page record per mesh, as the open collects them: the glass one drawn blended.
  const draws = graphDraws(source, associations)
  const pages = draws.map((drawSource, at) => ({
    drawSource,
    transparent: at === 5,
  })) as unknown as PageRec[]
  const backend = {
    id: 'webgpu-page-raster',
    signal: new AbortController().signal,
    materialClassRefusal: (alpha: AlphaChange) => materialClassRefusal(alpha, pages),
    refreshMaterials: (_: boolean, alpha?: AlphaChange) => void refreshes.push(alpha),
    wearSurface: () => {},
  } as unknown as Engine
  const api = createExplorerMaterialApi({
    check: () => {},
    draws,
    engine: backend,
  })
  const barkSurface = await materialOf(5, plain)
  const bark = drawSourceOf(G.mesh(undefined, barkSurface), { meshes: 9 })
  return { api, associations, draws, floor, textures, refreshes, source, bark, barkSurface }
}

export const refusal = (code: string) => (error: unknown) =>
  (error as { code?: string }).code === code
