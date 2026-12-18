// Which of the visible law's objects lie in a merged cell (#1618, `judge.ts`, THE RULE): grouped as
// the run-time assemblies group them — one group a material, every object of the scene one geometry
// layout, casting, switches and side alike within a material (`stage.ts`) —, each group's grid laid
// over the places of the objects standing from the start, and placed in its cells, by the engine's
// own functions (`cellGrid`, `cellOf`, `../../../../packages/sdk-browser/src/session/world/assemblies/cells.ts`).
// A cell holding two objects or more is merged once quiet; an object alone in its cell never is.
// Objects added last take the grid their group laid. Pure.
import {
  cellGrid,
  cellOf,
} from '../../../../packages/sdk-browser/src/session/world/assemblies/cells.ts'
import { centreOf, type SceneBox } from './scene.ts'

/** The identifiers of `boxes` and `late` that share a cell with another object of their group. */
export function mergedIds(boxes: readonly SceneBox[], late: readonly SceneBox[]) {
  const merged = new Set<number>()
  for (const material of new Set(boxes.map((box) => box.material))) {
    const standing = boxes.filter((box) => box.material === material)
    const { side, corner } = cellGrid(standing.map(centreOf))
    const cells = new Map<string, number[]>()
    for (const box of [...standing, ...late.filter((one) => one.material === material)]) {
      const key = cellOf(centreOf(box), side, corner)
      cells.set(key, [...(cells.get(key) ?? []), box.id])
    }
    for (const ids of cells.values()) if (ids.length > 1) for (const id of ids) merged.add(id)
  }
  return merged
}
