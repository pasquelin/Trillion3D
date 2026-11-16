// The cells of the translucency lighting volume the see-through surfaces will mark, as the
// renderer's light step prepares them (`frame/render/encodeLights.ts`, which calls them through
// `translucencyVolumeMarks`): lent by the `translucencyVolume` family's code as it loads
// (`./translucencyVolumeCode.ts`), none before. Read side, always loaded: while the code is absent
// no view holds the volume, so the image marks none, as one whose setting turns the volume off.
import type { prepareTranslucencyVolumeMarks } from './frame.ts'

type VolumeMarks = typeof prepareTranslucencyVolumeMarks

/** What the code lent, none before it arrived. */
let lent: VolumeMarks | undefined

/** Lends the code's preparation of the marks (`prepareTranslucencyVolumeMarks`): told once, by the
 *  code as its family loads it. */
export const lendVolumeMarks = (marks: VolumeMarks) => void (lent = marks)

/** The image's marks prepared by the volume's code (`prepareTranslucencyVolumeMarks`): none while
 *  the code is absent. */
export const translucencyVolumeMarks: VolumeMarks = (rt, device, steps, cam) =>
  lent?.(rt, device, steps, cam)
