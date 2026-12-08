import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { tileLayout } from '../texture/tiles.ts'

/** A tail of no level and no block. */
const EMPTY_TAIL = { levels: [], blocks: { bc7: [], astc: [], etc2: [] } }

/** A texture of `layout` read from bytes, with no tail, in `lane` at `tap` taps a read: the lossless
 *  lane's one by default. */
export function bytesTexture<L extends string = 'lossless'>(
  layout: ReturnType<typeof tileLayout>,
  lane: L = 'lossless' as L,
  tap = 0,
) {
  return { layout, lane, tap, source: { kind: 'bytes' as const, tail: EMPTY_TAIL } }
}

/** A texture device that notes copies, by their origins, and destroyed textures. */
export function textureDevice() {
  const { device, textures, textureCopies, destroyed } = fakeDevice()
  return {
    gpu: device,
    copies: () =>
      textureCopies.map(({ from, to, size }) => ({
        from: from.origin as number[] | undefined,
        to: to.origin as number[] | undefined,
        size: size as number[],
      })),
    destroyed: () => destroyed.filter((resource) => textures.includes(resource as never)).length,
  }
}
