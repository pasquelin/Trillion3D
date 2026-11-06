// The stand-ins the batch tests seat meshes with: a resource cut under `key`, one material entry,
// and a wear that builds no surface.
import type { Cut } from './cuts.ts'
import type { MaterialEntry } from './materials/materials.ts'

export const cutOf = (key: string) =>
  ({ key, drawn: {}, runtime: { primitive: { key } } }) as unknown as Cut
export const entry = { id: 0, key: 'm', material: {} } as unknown as MaterialEntry
export const wear = () => ({}) as never
