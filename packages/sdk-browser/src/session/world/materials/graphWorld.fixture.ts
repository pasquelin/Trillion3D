import '../../../materials/graph/compilerHeld.fixture.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import '../../../wasm/sdkWasm.fixture.ts'
import { contentsLinked } from '../contentsLinked.fixture.ts'

/** A surface whose base colour is its tint times the collection `wind`'s strength. */
export function windMaterial(wind: ReturnType<typeof material.parameterCollection>, red = 1) {
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [red, 1, 1, 1])
  g.output('baseColor', g.multiply(tint, g.collectionParameter(wind, 'strength')))
  return material.meshStandard({ graph: g })
}

/** A world whose meshes wear `worn`, resolved and seated, its link told; the frames it asks. */
export async function world(...worn: (Material | Material[])[]) {
  const scene = object.group()
  const { contents, asked, link } = contentsLinked(scene)
  const meshes = worn.map((m) => object.mesh(geometry.box(1, 1, 1), m))
  for (const mesh of meshes) scene.add(mesh)
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  contents.repainted()
  for (const mesh of meshes) mesh._link = link
  const entryOf = (at: number) => contents.seats.get(meshes[at])!.batch.entry
  return { contents, meshes, asked, entryOf }
}
