// The fog's volume as the renderer's encode of the fog builds it inside its own work
// (`frame/render/encodeFogVolume.ts`): lent by the `fog` family's code as it loads (`./fogCode.ts`),
// none before. Read side, always loaded: while the code is absent no view holds the volume's GPU
// work (`FogVolumeState.gpu`, which only the code makes), so the image is the one drawn while the
// volume's passes compile — the analytic fog alone, the view block saying no volume is built.
import type { encodeFogVolumePass } from './volumePass.ts'

type FogVolumePass = typeof encodeFogVolumePass

/** What the code lent, none before it arrived. */
let lent: FogVolumePass | undefined

/** Lends the code's pass (`encodeFogVolumePass`): told once, by the code as its family loads it. */
export const lendFogVolume = (pass: FogVolumePass) => void (lent = pass)

/** The image's volume built by the fog's code (`encodeFogVolumePass`): none while the code is
 *  absent. */
export const fogVolumePass: FogVolumePass = (rt, device, steps, cam, direct, held, look) =>
  lent?.(rt, device, steps, cam, direct, held, look)
