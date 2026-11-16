import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import {
  lightFunctionIdOf,
  lightFunctionMaterialOf,
} from '../../../../sdk-core/src/world/material/lightFunctionMaterial.ts'

/** Point lamps along the axis at `xs`, each wearing its own light function material named `a`, `b`, … in order, named by its id
 *  (`lightFunctionIdOf`), in a store the planner reads (`planLightFunctions`): the entries it writes kept in `entries`, each written
 *  entry that moved bumping the epoch as the store's does. */
export function lampsAlong(xs: readonly number[]) {
  const names = xs.map((_, at) => String.fromCharCode(97 + at))
  const materials = new Map(
    names.map((name) => [name, { name, kind: 'lightFunction' } as unknown as Material]),
  )
  const lights = new Map(
    xs.map((x, at): [string, SceneLight] => [
      `lamp${at}`,
      {
        id: `lamp${at}`,
        kind: 'point',
        position: [x, 0, 0],
        color: [1, 1, 1],
        intensity: 1,
        lightFunction: lightFunctionIdOf(materials.get(names[at]!)!),
      } as SceneLight,
    ]),
  )
  const entries: number[] = xs.map(() => 0)
  const store = {
    count: xs.length,
    ids: [...lights.keys()],
    lightFunctionCount: xs.length,
    epoch: 1,
    light: (id: string) => lights.get(id),
    assignLightFunction(slot: number, entry: number) {
      if (entries[slot] === entry) return
      entries[slot] = entry
      store.epoch++
    },
  }
  return { store, materialOf: lightFunctionMaterialOf, materials, entries }
}
