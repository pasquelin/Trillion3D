import { PHYSICS_STEP } from '../options.ts'
import type { PhysicsBodyOptions, PhysicsOption } from '../options.ts'
import { softSettings } from './softSettings.ts'
import { decayRate } from '../../../../math/src/scalar/reals.ts'

/** A soft body: a cloth (its triangles, open), a rope (its vertices, each joined to the next), or
 *  a volume (its closed triangles, held up by the gas inside). */
export type SoftBodyType = 'cloth' | 'rope' | 'volume'

/** What `obj.physics` accepts for a soft body: its vertices are simulated one by one. Its matter
 *  and pull as a rigid body's; no angular damping, shape, sensor, CCD nor debris. */
export interface SoftBodyCommon extends Pick<
  PhysicsBodyOptions,
  'friction' | 'restitution' | 'gravityScale'
> {
  /** The share of its vertices' speed lost per second, `dv/dt = −c·v`, 0 and up. Left out,
   *  `SOFT_DAMPING`: a hundredth of it each step of 60 Hz, 0.603. */
  damping?: { linear?: number }
  /** Indices of the geometry's vertices held where they are: a flag's pole, a rope's hook.
   *  @defaultValue [] */
  pins?: readonly number[]
  /** Kilograms, spread over the vertices by the area (a rope: the length) each one holds; left
   *  out, `SOFT_AREAL_DENSITY` per m² (a rope: `SOFT_LINEAR_DENSITY` per m). */
  mass?: number
  /** How much an edge gives when pulled, m/N (the inverse of its stiffness): 0 never stretches.
   *  @defaultValue 0 */
  stretch?: number
  /** How much it gives when folded, rad/(N·m) (a rope: m/N); `Infinity` folds freely. A cloth's
   *  or a volume's fold is never stiffer than the solver resolves in a substep — the compliance of
   *  the four vertices it moves, `h²·Σ wᵢ|∇Cᵢ|²`: 7 to 80 for cotton in 6 cm squares —; stiffer,
   *  it is held at that, which would otherwise add energy (a stiff flag with little air flapping
   *  for ever). Left out, `Infinity`. */
  bend?: number
}
/** A volume's options: a closed mesh held up by the gas inside. */
export interface SoftVolumeOptions extends SoftBodyCommon {
  /** A volume. */ type: 'volume'
  /** The gas's pressure above the air's at rest, Pa; squeezed, it rises as the volume falls
   *  (Boyle's law). The triangles must face out. Left out, the pressure that rests the volume's
   *  weight on `SOFT_FOOTPRINT` of its mean cross-section, or the most its skin holds at the
   *  world's fixed step if less. Refused past the most its skin holds within a tenth of its rest
   *  volume at that step; a fixed step written live since holds it at most there. */
  pressure?: number
}
/** A soft body's options: a cloth, a rope, or a volume with the pressure of its gas. */
export type SoftBodyOptions = (SoftBodyCommon & { type: 'cloth' | 'rope' }) | SoftVolumeOptions

/** A medium woven cotton, kg/m²: textile weights run 0.15 to 0.25. A cloth falls the same at any
 *  mass; it weighs against its pins and what it meets. A volume's skin is taken as such a cloth. */
export const SOFT_AREAL_DENSITY = 0.2
/** A 10 mm polyamide rope, kg/m: makers' tables give 0.06 to 0.07. */
export const SOFT_LINEAR_DENSITY = 0.065
/**
 * Declared: the share of its mean cross-section — a quarter of its area, for any convex shape
 * (Cauchy) — a volume at rest on the ground sags onto, its gas pressing its weight there. Its
 * default pressure is then `4·m·g / (share·area)`: 31 Pa for a skin of `SOFT_AREAL_DENSITY`. Half
 * the share, twice the pressure. It never passes the most its skin holds within a tenth of its rest volume.
 */
export const SOFT_FOOTPRINT = 0.25

/** Declared: the share of its speed a soft body that declares no damping loses each step of
 *  `PHYSICS_STEP` (a frame of 60 Hz). */
const SOFT_STEP_LOSS = 0.01
/**
 * The damping of a soft body that declares none, per second (`dv/dt = −c·v`): the rate that takes
 * `SOFT_STEP_LOSS` of its speed each step of 60 Hz, `−ln(0.99)·60`, 0.603, whatever its type, mass
 * or size. The physics module damps each of its five substeps by `1 − c·h`: 0.99 a step to within 2e-5, and the
 * same share a second at any step. Its swing settles within seconds; it falls at most at `g / c`,
 * 16.3 m/s.
 */
export const SOFT_DAMPING = decayRate(1 - SOFT_STEP_LOSS, PHYSICS_STEP)

/** Declared: a volume keeps within a tenth of its rest volume, or its pressure is refused. */
export const SOFT_MAX_SWELL = 0.1
/** The physics module's substeps of a soft body per step: `SoftBodyCreationSettings::mNumIterations`, its default. */
export const SOFT_SUBSTEPS = 5

/** A soft body's options once read: every default filled. */
export interface SoftSettings {
  /** What it is. */ type: SoftBodyType
  /** The geometry's vertices held in place. */ pins: readonly number[]
  /** Kilograms, `undefined` for the default density's. */ mass: number | undefined
  /** m/N. */ stretch: number
  /** rad/(N·m), a rope's m/N. */ bend: number
  /** Pa; `undefined` for a volume's default (`SOFT_FOOTPRINT`). */
  pressure: number | undefined
}

const SOFT_TYPES: readonly string[] = ['cloth', 'rope', 'volume']
/** Whether `type` names a soft body. */
export const isSoftType = (type: unknown): type is SoftBodyType =>
  SOFT_TYPES.includes(type as string)

/** Whether a soft body of `type` is drawn on both faces, whatever side its material declares: a
 *  cloth is an open sheet, and either face turns to the camera as it folds and falls. A volume is
 *  closed, its inside never seen; a rope draws no face of its own. */
export const drawnTwoSided = (type: SoftBodyType | null | undefined) => type === 'cloth'

/** The soft body `option` asks for, read; `null` when it asks for a rigid one. */
export const softOf = (option: PhysicsOption) =>
  typeof option === 'object' && isSoftType(option.type)
    ? softSettings(option as SoftBodyOptions)
    : null
