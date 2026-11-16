/**
 * WHETHER THE SKY IS SHOWN, the one probe every reader of the sky's parts consults (`skyShown`): the
 * view's clouds, the backdrop, the clouds' shadow maps, the sky light's read and the sky light the
 * lit image, the bounce (its colour and its wait for a cube), the distance fields, the fog, the path
 * tracer and the reflection captures hold. A sky turned on after the session's first image — its
 * module started, its code arrived late, a word given where none was — is shown whole or not at
 * all: its sources are set and its capture (reading the light and the shade a shown sky's reads)
 * and programs warm, the image that of a world whose sky is off, until the sky's code lands it
 * (`landSky`, at the entry of the frame after the image that found every part ready) — the capture
 * holding a whole cube, the view's cloud programs, the shadow maps' run, the backdrop's program and
 * the air's variants each landed —, then every part of it in one image. Read side: none of the
 * sky's code.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { firstImageShown } from '../../lighting/deferred/compileLedger.ts'

/** The sessions whose sky the code landed: given a word before their first image, which the
 *  preparation's end waits for, or ready since. None after the word is taken away or the module
 *  stops (`unlandSky`). */
const landed = new WeakSet<object>()

/** The sky of the session `rt` is shown from now on: every part of it together. */
export const landSky = (rt: object) => void landed.add(rt)

/** The sky of the session `rt` is shown no more: its word taken away, its module stopped. */
export const unlandSky = (rt: object) => void landed.delete(rt)

/** Whether the session `rt` showed its first image: before it, the preparation and the first image
 *  wait for the sky's code and programs as for any part they draw. */
const imageShown = ({ gpu }: Pick<WebgpuPagesRuntime, 'gpu'>) =>
  !!gpu.device && firstImageShown(gpu.device)

/** Whether the sky's parts of the session `rt` are shown this image: before its first image, as the
 *  preparation waits for them; after it, once the sky's code landed them (`landSky`). Not shown, its
 *  readers show nothing of the sky — no cloud, no backdrop, no cloud shadow, the sky light's
 *  stand-in and no held sky light —, its sources set all the same. Allocation-free. */
export const skyShown = (rt: Pick<WebgpuPagesRuntime, 'gpu'>) =>
  landed.has(rt) || !imageShown(rt)
