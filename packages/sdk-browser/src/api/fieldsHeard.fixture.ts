import { material } from '../../../sdk-core/src/world/material/index.ts'
import type { Material } from '../../../sdk-core/src/world/material/material.ts'

/** A material of `kind` and the writes its wearers hear. */
export function heard(make: () => Material = material.meshStandard) {
  const made = make()
  const told = { writes: 0 }
  made._listeners.subscribe(() => void told.writes++)
  return { made, told }
}
