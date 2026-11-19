import { firstMaterial } from '../contracts/material.ts'
import type { Material } from '../world/material/material.ts'
import { DEFAULT_MATTER, PHYSICS_MATERIALS, type PhysicsMatter } from './options.ts'

/** What a matter is read from: a material, or the matter a compiled model's source declares. */
type MatterSource = Pick<
  Material,
  'physics' | 'density' | 'friction' | 'restitution' | 'rubber' | 'print'
>

/** The matter of `m`'s preset, the default's where it names none. */
const presetOf = (m: MatterSource | undefined): PhysicsMatter =>
  (m?.physics && PHYSICS_MATERIALS[m.physics]) || DEFAULT_MATTER

/**
 * The matter of a body wearing `material` (the first, for a mesh with several): its preset, then
 * its own `density`, `friction`, `restitution`, `rubber` and `print` over it.
 */
export function physicsMatterOf(material: MatterSource | MatterSource[]): PhysicsMatter {
  const m = firstMaterial(material)
  const preset = presetOf(m)
  return {
    density: m?.density ?? preset.density,
    friction: m?.friction ?? preset.friction,
    restitution: m?.restitution ?? preset.restitution,
    rubber: m?.rubber ?? preset.rubber,
    print: m?.print ?? preset.print,
  }
}

/** The share `share` of what a tyre leaves on a body wearing `material` (`physicsMatterOf`'s), the
 *  default matter's for none: read as the material holds it now, allocating nothing — what the
 *  tyre marks read each step. */
export function matterShareOf(
  material: MatterSource | MatterSource[] | null | undefined,
  share: 'rubber' | 'print',
): number {
  const m = material ? firstMaterial(material) : undefined
  return m?.[share] ?? presetOf(m)[share]
}
