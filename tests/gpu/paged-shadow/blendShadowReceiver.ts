// What the blended receiver's proof reads of the receiver each projection makes where the undenoised masks part (#1679,
// `blendShadowPage.ts`): the fields of `PagedShadowSurfaceInfo` as `pagedShadowSurfaceOf` sets them (`projectionPixelWgsl.ts`), from
// the flags word the pass binds — the opaque surfaces' words, the front layer's flags — and, for the opaque receiver, its lobes' coat
// factor (`packedCoat`). The front layer's are set by `PAGED_SHADOW_FRONT_LAYER`: thin by its thin mark, nothing else of its model.
import {
  AS_IS_FLAG,
  SURFACE_MODEL_MASK,
} from '../../../packages/sdk-browser/src/materials/surface/surfaceModelWord.ts'
import { PHYSICAL_SURFACE_FLAG } from '../../../packages/sdk-browser/src/materials/surface/physicalLobes.ts'
import {
  PIXEL_MODEL,
  PIXEL_MODEL_MASK,
  PIXEL_MODEL_SHIFT,
} from '../../../packages/sdk-browser/src/materials/surface/pixelModel.ts'
import { SUBSURFACE_FLAG } from '../../../packages/sdk-browser/src/materials/surface/subsurface.ts'
import { FIRST_PERSON_SURFACE_FLAG } from '../../../packages/sdk-browser/src/materials/surface/surfaceModel.ts'
import { FRONT_THIN_FLAG } from '../../../packages/sdk-browser/src/lighting/reflections/frontLayer.ts'

/** A texel's four words, read at a pixel (`followNormals().words`). */
type Texels = { width: number; height: number; at: (x: number, y: number) => number[] }

/** The coat factor of a lobes texel (`packedCoat(w).x`: the high half of its third word, unorm), none outside the target (a 1 × 1
 *  stand-in where no surface carries a lobe: a load outside it reads zero). */
function coatAt(lobes: Texels, x: number, y: number) {
  return x < lobes.width && y < lobes.height ? (lobes.at(x, y)[2] >>> 16) / 65535 : 0
}

/** The receiver's fields at pixel `[x, y]`: `flags` the word the pass binds there, `lobes` the opaque surfaces' (none for the front
 *  layer). A thin transmission's opacity lies in a colour layer this proof does not read: such a receiver throws. */
export function receiverAt(flagsTexels: Texels, lobes: Texels | undefined, [x, y]: number[]) {
  const flags = flagsTexels.at(x, y)[0]
  const model = flags & SURFACE_MODEL_MASK
  const pixelModel = (flags >>> PIXEL_MODEL_SHIFT) & PIXEL_MODEL_MASK
  const valid = !(model <= 1 || model === AS_IS_FLAG)
  if (!lobes)
    return {
      ...{ flags: `0x${flags.toString(16)}`, model, pixelModel, valid },
      ...{ subsurface: (flags & FRONT_THIN_FLAG) !== 0, coated: false, coat: 0, hair: false },
      ...{ toon: false, firstPerson: false, opacity: -1 },
    }
  if (flags & SUBSURFACE_FLAG)
    throw new Error(
      `blendShadowReceiver: [${x}, ${y}] transmits its shadow; its opacity is not read`,
    )
  const coat = coatAt(lobes, x, y)
  const toon = pixelModel === PIXEL_MODEL.toon
  return {
    ...{ flags: `0x${flags.toString(16)}`, model, pixelModel, valid },
    subsurface: (Object.values(PIXEL_MODEL) as number[]).includes(pixelModel),
    ...{ coated: (flags & PHYSICAL_SURFACE_FLAG) !== 0 && coat > 0, coat },
    ...{ hair: pixelModel === PIXEL_MODEL.hair, toon },
    ...{ firstPerson: (flags & FIRST_PERSON_SURFACE_FLAG) !== 0, opacity: toon ? 0 : -1 },
  }
}
