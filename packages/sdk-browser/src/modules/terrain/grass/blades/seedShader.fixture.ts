// What the seeding's shader tests share (`seedShader.test.ts` and its siblings): the shader's
// functions run on the processor.
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  GROUND_CLIPMAP_SIDE as SIDE,
  groundBlockRange,
  groundClipmapBindings,
  groundRangesBinding,
} from './groundClipmapWgsl.ts'
import {
  bladeLeafWgsl,
  bladeTileOpenWgsl,
  bladeRangeWgsl,
  bladeLevelSeedWgsl,
  bladeTileShownWgsl,
  bladeTileCullWgsl,
  bladeTintWgsl,
} from './seedWgsl.ts'
import { UNDERSIDE_TEXEL } from './undersideWgsl.ts'
import { type BladeSeed, type BladeSeedValues, type GroundRead } from './seed.ts'

/** The shader's functions run on `uni` and `ground`'s texels, the pyramid answering by `hides`,
 *  the drawn surfaces by `depth` and `albedo`. */
export function runner(
  uni: BladeSeedValues,
  ground: GroundRead,
  hides: (rect: number[], nearest: number) => boolean = () => false,
  depth = (_x: number, _y: number) => 0,
  albedo = (_x: number, _y: number) => [0, 0, 0],
) {
  const load = (texture: string, c: number[], layer: number) => {
    if (texture === 'albedo') return [...albedo(c[0]!, c[1]!), 1]
    if (texture === 'ranges') return [...groundBlockRange(ground.texels, c[0]!, c[1]!, layer), 0, 1]
    const at = (layer * SIDE + c[1]!) * SIDE + c[0]!
    return texture === 'heights'
      ? [ground.texels.heights[at], 0, 0, 1]
      : [...ground.texels.words.subarray(4 * at, 4 * at + 4)].map((b) => b / 255)
  }
  const origin = Array.from({ length: 5 }, (_, l) => [
    ground.origins[2 * l],
    ground.origins[2 * l + 1],
    0,
    0,
  ])
  const { quad, samplesX, samplesZ } = ground.grid
  return shaderRun<{
    bladeLeaf(c: number[], k: number): boolean
    bladeTileOpen(k: number, first: number[]): boolean
    bladeLevelSeed(c: number[], k: number): BladeSeed
    bladeTileShown(k: number, first: number[]): boolean
    bladeRange(s: BladeSeed, inside: boolean): number
    bladeTileCull(k: number, first: number[]): number
    bladeTint(s: BladeSeed): number
  }>(
    wgslModule(
      groundClipmapBindings(0, 1),
      groundRangesBinding(0, 4),
      bladeLeafWgsl,
      bladeTileOpenWgsl,
      bladeLevelSeedWgsl,
      bladeTileShownWgsl,
      bladeTileCullWgsl,
      bladeRangeWgsl,
      bladeTintWgsl,
    ),
    [
      'bladeLeaf',
      'bladeTileOpen',
      'bladeLevelSeed',
      'bladeTileShown',
      'bladeTileCull',
      'bladeRange',
      'bladeTint',
    ],
    {
      uni: { ...uni, localToClip: new Mat(uni.localToClip) },
      groundBlock: { origin, quad: [quad, (samplesX - 1) * quad, (samplesZ - 1) * quad, 0] },
      groundHeights: 'heights',
      groundWords: 'words',
      groundRanges: 'ranges',
      groundAlbedo: 'albedo',
      // The map of nothing's block: its rise 1, read by the first pass's boxes.
      undersideBlock: { origin: [], texel: [UNDERSIDE_TEXEL, 1, 0, 0] },
      textureLoad: load,
      hiddenByPyramid: hides,
      hizOpaqueDepth: (p: number[]) => depth(p[0]!, p[1]!),
    },
  )
}
