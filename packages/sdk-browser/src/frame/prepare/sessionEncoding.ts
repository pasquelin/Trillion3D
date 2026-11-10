import {
  hdr32Of,
  hdrBlocksOf,
  channelPoolOf,
  poolEncoding,
} from '../../materials/texture/blockFormats.ts'
import { holdsFloats } from '../../materials/texture/rawTexels.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { TextureBlockFormat } from '../../../../sdk-core/src/texture/previewFormat.ts'

/**
 * The pools' encoding of a session sampling `block`, its cache's chains `previews` and its colour
 * maps `maps` in hand, on a device that filters 32-bit floats or not (`filterable`). Raw texels of
 * half floats or floats a page gave a colour map fill the half-float pool as texels, never as BC6H
 * blocks; floats are held there as half floats, as Unreal holds an HDR texture (`PF_FloatRGBA`),
 * the pool keeping 32 bits only for the cooked chains that keep them (`hdr32Of`).
 */
export function sessionEncoding(
  block: TextureBlockFormat | undefined,
  previews: Parameters<typeof hdr32Of>[0],
  maps: readonly Texture[],
  filterable: boolean,
) {
  return poolEncoding(
    block,
    !maps.some(holdsFloats) && hdrBlocksOf(block, previews),
    channelPoolOf(block, previews, filterable),
    hdr32Of(previews, filterable),
  )
}
