/**
 * WHAT THE WORLD ASKS OF THE BLEND PROGRAMS, as one value: the water's cut for a world that holds an exclusion volume (the programs hold the volumes' lane and
 * table), the project switch `translucentObjectShadows` (the programs read their object's shadow, their group-0 layouts holding the read's bindings), and the
 * project switch `sortedTranslucentPixels` on a device that grants its buffer (`oit`: the programs hold the stage that collects the layers a pixel sorts; with the object
 * shadow read, the read takes the form that leaves the collect group its storage). Programs are made for one variant and built again when the world asks another
 * (`followBlendWorld`, `followFeedback`): "the programs follow it", "a build was refused for it" and "the feedback set aside was asked for it" are each
 * `sameVariant`, the one definition of two variants being the same.
 */
export type BlendVariant = {
  readonly exclusion: boolean
  readonly objectShadow: boolean
  /** Absent: off, the programs as they were made before the switch. */
  readonly oit?: boolean
  /** The water's fine ripples (`thinWaterRipples`): the water's shading and the front stage read them, in a group of their own. Absent: off. */
  readonly ripples?: boolean
}

/** The variant of a world without an exclusion volume and with the object shadow switch off: the programs as they were made before either. */
export const PLAIN_VARIANT: BlendVariant = { exclusion: false, objectShadow: false }

/** Every field of `BlendVariant`, which `sameVariant` compares: a field added to the type and not listed here fails the type check. */
const VARIANT_FIELDS = Object.keys({
  exclusion: 0,
  objectShadow: 0,
  oit: 0,
  ripples: 0,
} satisfies Record<keyof BlendVariant, 0>) as readonly (keyof BlendVariant)[]

/** Whether `a` and `b` are the same variant: every field the same, an absent one off, nothing made. `water` false leaves the water's cut and its ripples out,
 *  for programs that hold no water program, which have neither to follow. */
export function sameVariant(a: BlendVariant, b: BlendVariant, water = true) {
  for (const field of VARIANT_FIELDS)
    if ((water || (field !== 'exclusion' && field !== 'ripples')) && !!a[field] !== !!b[field])
      return false
  return true
}
