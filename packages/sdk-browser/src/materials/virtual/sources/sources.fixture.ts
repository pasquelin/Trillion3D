// The tile sources of a fake device over an atlas of one host texture, as the sources' tests and a still classic sun's
// (`../../../lighting/shadows/classic/stillCascadesNotes.test.ts`) drive them.
import assert from 'node:assert/strict'
import { createTileSources } from './sources.ts'
import { createTileCounters } from '../counters.ts'
import { tileCatalogue } from '../catalogue.ts'
import { tailId, tileId } from '../ids.ts'
import type { WebgpuTileAtlas } from '../atlas/atlasTypes.ts'
import { poolEncoding } from '../../texture/blockFormats.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { TexturePreview } from '../../../../../sdk-core/src/texture/previewContracts.ts'
import { previewLevels } from '../../../../../../tests/fixtures/manifest/manifestBinaryLevels.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** A chain of 4 × 4 the sidecar holds whole. */
export const chain: TexturePreview = {
  ...{ texture: 0, image: 0, width: 4, height: 4, sourceKind: 0, sourceBufferView: -1 },
  ...{ sha256: 'c'.repeat(64), atlas: 0, firstLevel: 0, bakedLevels: 0 },
  ...previewLevels(4, 4, 7),
}

/** A picture of 4 × 4. */
export const picture = () => ({ data: new Uint8Array(64), width: 4, height: 4 })

/** The sources of a fake device over an atlas of `map`, laid out as its record asks now — its
 *  cache holding `held` for it, none when null —, whose pool holds the slot's tail and one
 *  tile; what they told of pictures no longer fitting, and of pictures moved. */
export function sourcesOver(map: Texture, held: TexturePreview | null = chain) {
  installGpuGlobals()
  const { device, textures } = fakeDevice(BACKEND)
  const encoding = poolEncoding(undefined)
  const counters = createTileCounters()
  const told: [Texture, string][] = [],
    moved: [Texture, string][] = []
  const ids = [tailId(1), tileId({ slot: 1, level: 0, tx: 0, ty: 0 })]
  const pool = {
    texture: device.createTexture({
      size: [256, 256],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    }),
    occupied: () => [0, 1],
    keyOf: (index: number) => ids[index],
    placeOf: () => ({ x: 0, y: 0, layer: 0 }),
  }
  const atlas = {
    kind: 'color',
    textures: tileCatalogue(
      [map],
      () => (held ? { preview: held, read: undefined } : undefined),
      encoding,
      'color',
    ),
    poolOf: () => pool,
  } as unknown as WebgpuTileAtlas
  const sources = createTileSources({
    device,
    encoding,
    counters,
    onPictureSize: (texture, kind) => void told.push([texture as Texture, kind]),
    onPictureMoved: (texture, kind) => void moved.push([texture as Texture, kind]),
    onFailure: (_, error) => assert.fail(error as Error),
  })
  return { atlas, sources, counters, told, moved, textures }
}
