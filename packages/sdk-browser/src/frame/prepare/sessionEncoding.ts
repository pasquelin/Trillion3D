import {
  hdr32Of,
  hdrBlocksOf,
  channelPoolOf,
  poolEncoding,
} from '../../materials/texture/blockFormats.ts'
import type { TextureBlockFormat } from '../../../../sdk-core/src/texture/previewFormat.ts'

/**
 * The pools' encoding of a session sampling `block`, its cache's chains `previews` in hand, on a
 * device that filters 32-bit floats or not (`filterable`): the compiled chains alone decide it. Raw
 * texels of half floats or floats a page gave a colour map fill the half-float pool where it holds
 * texels, held there as half floats, as Unreal holds an HDR texture (`PF_FloatRGBA`); where the
 * compiled scene's chains hold it in BC6H blocks, one such map does not take every chain off its
 * blocks — eight times the bytes of the pool —: it is encoded into them on the GPU, as Unreal adapts a
 * texture into such a pool (`../../materials/virtual/scratchBlocks.ts`). The pool keeps 32 bits only
 * for the cooked chains that keep them (`hdr32Of`).
 */
export const sessionEncoding = (
  block: TextureBlockFormat | undefined,
  previews: Parameters<typeof hdr32Of>[0],
  filterable: boolean,
) =>
  poolEncoding(
    block,
    hdrBlocksOf(block, previews),
    channelPoolOf(block, previews, filterable),
    hdr32Of(previews, filterable),
  )
