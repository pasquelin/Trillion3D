import { firstMaterial } from '../contracts/material.ts'
import type { Material } from '../world/material/material.ts'
import { presetMatterOf, type PhysicsMatter } from './options.ts'

/** What a matter is read from: a material, or the matter a compiled model's source declares. */
type MatterSource = Pick<
  Material,
  'physics' | 'density' | 'friction' | 'restitution' | 'rubber' | 'print'
>

/**
 * The matter of a body wearing `material` (the first, for a mesh with several): its preset
 * (`presetMatterOf`), then its own `density`, `friction`, `restitution`, `rubber` and `print` over
 * it.
 */
export function physicsMatterOf(material: MatterSource | MatterSource[]): PhysicsMatter {
  const m = firstMaterial(material)
  const preset = presetMatterOf(m)
  return {
    density: m?.density ?? preset.density,
    friction: m?.friction ?? preset.friction,
    restitution: m?.restitution ?? preset.restitution,
    rubber: m?.rubber ?? preset.rubber,
    print: m?.print ?? preset.print,
  }
}
