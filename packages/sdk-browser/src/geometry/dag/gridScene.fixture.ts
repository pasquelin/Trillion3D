import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { packDagSelection } from './pack/pack.ts'
import { scenePages, sceneRoots } from './cut/cutFrontierScene.fixture.ts'
import type { DagRoot } from './types.ts'

/** `count` places in rows of `columns`, `spacing` apart along x and row after row back along -z,
 *  the first of each row at x = -`from`. */
export const gridPlaces = (count: number, columns: number, spacing: number, from: number) =>
  Array.from({ length: count }, (_, w) =>
    new Matrix4().setPosition(
      (w % columns) * spacing - from,
      0,
      -Math.floor(w / columns) * spacing,
    ),
  )

/** `roots`, each handed a copy of its nodes: a share of its own. */
export const ownNodes = (roots: DagRoot[]) =>
  roots.map((root) => ({
    ...root,
    culling: { ...root.culling!, nodes: root.culling!.nodes.slice() },
  }))

/** Nine placements of a four-level primitive on a grid, packed: the scene the cut's share tests
 *  make the cut of. */
export function gridScene() {
  const roots = sceneRoots(scenePages(256, 4), gridPlaces(9, 3, 6, 6))
  return { dag: packDagSelection(roots) }
}
