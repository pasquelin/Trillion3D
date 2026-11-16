// The cells of the translucent light volume the see-through surfaces will mark, as the
// renderer's light step prepares them (`frame/render/encodeLights.ts`, which calls them through
// `translucentLightVolumeMarks`): lent by the `translucentLightVolume` family's code as it loads
// (`./translucentLightVolumeCode.ts`), none before. Read side, always loaded: while the code is absent
// no view holds the volume, so the image marks none, as one whose setting turns the volume off.
import type { prepareTranslucentLightVolumeMarks } from './frame.ts'

type VolumeMarks = typeof prepareTranslucentLightVolumeMarks

/** What the code lent, none before it arrived. */
let lent: VolumeMarks | undefined

/** Lends the code's preparation of the marks (`prepareTranslucentLightVolumeMarks`): told once, by the
 *  code as its family loads it. */
export const lendVolumeMarks = (marks: VolumeMarks) => void (lent = marks)

/** The image's marks prepared by the volume's code (`prepareTranslucentLightVolumeMarks`): none while
 *  the code is absent. */
export const translucentLightVolumeMarks: VolumeMarks = (rt, device, steps, cam) =>
  lent?.(rt, device, steps, cam)
