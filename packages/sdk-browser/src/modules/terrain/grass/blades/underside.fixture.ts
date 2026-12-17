// The objects' undersides on the tests' device (`tests/kit/fakeDevice`): boxes as shapes, and the
// map's texels as its writes left them (`undersideDevice`).
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../../../math/src/matrix/matrix4Inverse.ts'
import { bladeSpace, createBladeSpace } from './blade.ts'
import type { UndersideMap, UndersideTerrain } from './underside.ts'
import type { UndersideShape } from './undersideRaster.ts'
import {
  edgeOf,
  UNDERSIDE_BLOCK_SIDE,
  UNDERSIDE_LEVELS,
  UNDERSIDE_NONE,
  UNDERSIDE_SIDE,
  UNDERSIDE_TEXEL,
  type UndersideTexels,
} from './undersideWgsl.ts'

/** A box from `lo` to `hi` (metres, its own frame) as a shape of twelve triangles, standing at
 *  each of `at` (translations), or at the origin. */
export function boxShape(
  lo: readonly [number, number, number],
  hi: readonly [number, number, number],
  at: readonly (readonly [number, number, number])[] = [[0, 0, 0]],
): UndersideShape {
  const positions: number[] = []
  for (let k = 0; k < 8; k++)
    positions.push(k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2])
  // Two triangles a face: x−, x+, y−, y+, z−, z+.
  const faces = [
    [0, 2, 6, 4],
    [1, 5, 7, 3],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 1, 3, 2],
    [4, 6, 7, 5],
  ]
  const indices = faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d])
  const placements = new Float64Array(16 * at.length)
  at.forEach(([x, y, z], p) =>
    placements.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1], 16 * p),
  )
  return {
    positions: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
    box: Float64Array.from([...lo, ...hi]),
    placements,
    count: at.length,
  }
}

/** The world matrix of a terrain at the origin. */
export const IDENTITY = IDENTITY_MATRIX4

/** The frame of a terrain of world `world` (column-major) as the blades read it at an image
 *  (`bladesFrame.ts`): its inverse and its least scale. */
export function terrainOf(world: ArrayLike<number> = IDENTITY): UndersideTerrain {
  const space = createBladeSpace(),
    inverse = new Float64Array(16)
  bladeSpace(space, world)
  invertMatrix4(inverse, world)
  return { inverse, space }
}

/** The eye at local `(x, z)`, as the frame hands it. */
export const eyeAt = (x: number, z: number) => [x, 0, z]

/** A fake device, and the map's texels as its recorded writes left them (`texels`: as a new
 *  texture's at first — every edge 0, unknown —, the blocks of nothing). */
export function undersideDevice() {
  const fake = fakeDevice()
  const texels: UndersideTexels = {
    heights: new Float32Array(UNDERSIDE_LEVELS * UNDERSIDE_SIDE ** 2).fill(UNDERSIDE_NONE),
    edges: new Int8Array(UNDERSIDE_LEVELS * UNDERSIDE_SIDE ** 2),
    blocks: new Float32Array(UNDERSIDE_LEVELS * UNDERSIDE_BLOCK_SIDE ** 2).fill(UNDERSIDE_NONE),
  }
  let read = 0
  return {
    fake,
    device: fake.device as unknown as GPUDevice,
    texels,
    /** The writes recorded since the last call applied to `texels`: how many texels and blocks
     *  were written, twice counting twice. */
    take(map: UndersideMap) {
      const writes = fake.textureWrites.slice(read)
      read = fake.textureWrites.length
      let count = 0,
        blocks = 0
      for (const { destination, data, layout, size } of writes) {
        const { x, y, z } = destination.origin as { x: number; y: number; z: number }
        const { width, height } = size as { width: number; height: number }
        const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
        const kind =
          destination.texture === map.heights
            ? 'heights'
            : destination.texture === map.edges
              ? 'edges'
              : destination.texture === map.blocks
                ? 'blocks'
                : undefined
        if (!kind) continue
        const side = kind === 'blocks' ? UNDERSIDE_BLOCK_SIDE : UNDERSIDE_SIDE,
          size1 = kind === 'edges' ? 1 : 4
        const floats = size1 === 4 ? new Float32Array(bytes.buffer) : undefined,
          signed = new Int8Array(bytes.buffer)
        for (let r = 0; r < height; r++)
          for (let c = 0; c < width; c++) {
            const at = (z * side + y + r) * side + x + c,
              from = ((layout.offset ?? 0) + r * layout.bytesPerRow!) / size1 + c
            if (kind === 'edges') texels.edges[at] = signed[from]
            else texels[kind][at] = floats![from]
            if (kind === 'heights') count++
            if (kind === 'blocks') blocks++
          }
      }
      return { count, blocks }
    },
  }
}

/** What the shader reads of `map` through `undersideBindings(0, 0)`, its texels `texels`: its
 *  block, and its three textures by their names, loaded from the texels. */
export function undersideReads(map: UndersideMap, texels: UndersideTexels) {
  const origin = Array.from({ length: UNDERSIDE_LEVELS }, (_, l) => [
    map.origins[2 * l],
    map.origins[2 * l + 1],
    0,
    0,
  ])
  const R = UNDERSIDE_BLOCK_SIDE,
    SIDE = UNDERSIDE_SIDE
  const load = (texture: string, c: number[], layer: number) => {
    if (texture === 'blocks') return [texels.blocks[(layer * R + c[1]) * R + c[0]], 0, 0, 1]
    const at = (layer * SIDE + c[1]) * SIDE + c[0]
    return texture === 'heights'
      ? [texels.heights[at], 0, 0, 1]
      : [edgeOf(texels.edges[at]), 0, 0, 1]
  }
  return {
    undersideBlock: { origin, texel: [UNDERSIDE_TEXEL, 1, 0, 0] },
    undersideHeights: 'heights',
    undersideEdges: 'edges',
    undersideBlocks: 'blocks',
    textureLoad: load,
  }
}
