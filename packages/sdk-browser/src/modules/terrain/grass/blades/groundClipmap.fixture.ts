// A ground clipmap on the tests' device (`tests/kit/fakeDevice`): a terrain of hills, painted and
// holed, and the clipmap's texels as its writes left them (`clipmapDevice`).
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeTextureWrite } from '../../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { terrainGrid } from '../../grid.ts'
import { terrainSamples } from '../../samples.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE,
  GROUND_RANGE_SIDE,
  type GroundTexels,
} from './groundClipmapWgsl.ts'
import type { GroundClipmap } from './groundClipmap.ts'

/** A terrain of `components` × `components` components of 16 quads, `quad` metres apart, two
 *  layers — the grass the second —, its heights hills, the grass's weight a byte varying over every
 *  sample, a few holes. */
export function hillsTerrain(quad = 1.5, components = 2) {
  const grid = terrainGrid([components, components], 16, quad),
    { samplesX, samplesZ } = grid
  const heights = Float32Array.from({ length: samplesX * samplesZ }, (_, s) => {
    const i = s % samplesX,
      j = Math.floor(s / samplesX)
    return 3 * Math.sin(i * 0.37) + 2 * Math.cos(j * 0.23 + i * 0.11) + 0.05 * i * j
  })
  const data = terrainSamples(grid, heights, [{ name: 'rock' }, { name: 'grass' }])
  for (let s = 0; s < samplesX * samplesZ; s++) {
    data.weights[2 * s] = (s * 13) & 255
    data.weights[2 * s + 1] = (s * 97 + ((s * s) >> 3)) & 255
  }
  // A hole at quad (5, 7), and every quad of the 4 × 4 block from (16, 16).
  const hole = (i: number, j: number) => {
    data.holes[j * (samplesX - 1) + i] = 1
    data.holeCount++
  }
  hole(5, 7)
  for (let j = 16; j < 20; j++) for (let i = 16; i < 20; i++) hole(i, j)
  return data
}

/** A fake device, and the clipmap's texels as the writes it recorded left them in `texels` (all
 *  zero at first). */
export function clipmapDevice() {
  const fake = fakeDevice()
  const texels: GroundTexels = {
    heights: new Float32Array(GROUND_CLIPMAP_LEVELS * GROUND_CLIPMAP_SIDE ** 2),
    words: new Uint8Array(4 * GROUND_CLIPMAP_LEVELS * GROUND_CLIPMAP_SIDE ** 2),
    ranges: new Float32Array(2 * GROUND_CLIPMAP_LEVELS * GROUND_RANGE_SIDE ** 2),
  }
  let read = 0
  return {
    fake,
    device: fake.device as unknown as GPUDevice,
    texels,
    /** The writes recorded since the last call, applied to `texels`; each written texel once in
     *  `written`, as `level,x,y`, how many texels were written in all, twice counting twice, and
     *  how many blocks' ranges. */
    take(clip: GroundClipmap) {
      const writes = fake.textureWrites.slice(read)
      read = fake.textureWrites.length
      return applyWrites(clip, writes, texels)
    },
  }
}

/** `writes` applied to `texels`, as `clipmapDevice().take` says: those to `clip`'s textures alone. */
function applyWrites(clip: GroundClipmap, writes: FakeTextureWrite[], texels: GroundTexels) {
  const written = new Set<string>()
  let count = 0,
    ranges = 0
  for (const { destination, data, layout, size } of writes) {
    const { x, y, z } = destination.origin as { x: number; y: number; z: number }
    const { width, height } = size as { width: number; height: number }
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    if (destination.texture === clip.ranges) {
      const floats = new Float32Array(bytes.slice().buffer)
      for (let r = 0; r < height; r++)
        for (let c = 0; c < width; c++) {
          const at = (z * GROUND_RANGE_SIDE + y + r) * GROUND_RANGE_SIDE + x + c,
            from = ((layout.offset ?? 0) + r * layout.bytesPerRow!) / 4 + 2 * c
          texels.ranges.set(floats.subarray(from, from + 2), 2 * at)
          ranges++
        }
      continue
    }
    const heights = destination.texture === clip.heights
    // Another clipmap's writes are not this one's.
    if (!heights && destination.texture !== clip.words) continue
    const floats = new DataView(data.buffer, data.byteOffset, data.byteLength)
    for (let r = 0; r < height; r++)
      for (let c = 0; c < width; c++) {
        const at = (z * GROUND_CLIPMAP_SIDE + y + r) * GROUND_CLIPMAP_SIDE + x + c,
          from = (layout.offset ?? 0) + r * layout.bytesPerRow! + 4 * c
        if (heights) {
          texels.heights[at] = floats.getFloat32(from, true)
          written.add(`${z},${x + c},${y + r}`)
          count++
        } else texels.words.set(bytes.subarray(from, from + 4), 4 * at)
      }
  }
  return { written, count, ranges }
}
