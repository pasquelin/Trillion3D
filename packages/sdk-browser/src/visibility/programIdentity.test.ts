// The visibility's programs of a session that draws no copy of a model's instances are develop's
// texts, byte for byte: the decode and its plan, the bins of one coplanar layer and of three, the
// rasters (plain, wide, with subgroups, masked by graphs, their exports) and the clusters' measure,
// the tessellation's stages, the resolve's shade and its bins, the visibility stage and the custom
// depth. A program that reads no word of a copy declares the records with those words left in their
// padding (`PAGE_INFO_STRUCT_WGSL`, `PLACEMENT_INFO_PLAIN`). Each digest is develop's, printed there
// by a one-off run of the same calls; a deliberate change of one of these texts takes a new digest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { textsDigest } from '../gpu/core/textsDigest.fixture.ts'
import { decodePlanSource, decodeSource } from './decode/decodeWgsl.ts'
import { binsSource } from './bins/binsWgsl.ts'
import { measureSource } from '../geometry/dag/info/measureWgsl.ts'
import { rasterSource } from './raster/shader.ts'
import { depthExportShader, exportSource } from './raster/exportWgsl.ts'
import { diceSource } from '../modules/displacement/diceWgsl.ts'
import { planSource } from '../modules/displacement/planWgsl.ts'
import { seedSource } from '../modules/displacement/seedWgsl.ts'
import { splitSource } from '../modules/displacement/splitWgsl.ts'
import { SHADE_BINS_SHADER, SHADE_BINS_SUBGROUP_SHADERS } from './shader/shadeBinKernelsWgsl.ts'
import { SHADE_SHADER } from './shader/shadeWgsl.ts'
import { VIS_SHADER } from './shader/visShader.fixture.ts'
import { maskGraphSets } from '../gpu/core/engineShaders.mask.fixture.ts'
import { CUSTOM_DEPTH_SHADERS } from '../gpu/core/engineShaders.customDepth.fixture.ts'

/** Develop's digests of the same texts, printed there. Decode, raster and shade pinned again 14/11 for
 *  the coplanar layers of placed objects (f5a0fae2b7, fb9c3da4ca, b8701ccde4): the decode lifts a
 *  cluster's depth bias by its placement's layer (`placementLayer`), the pixel's triangle reads a
 *  card's rank in the low bits of that bias (`cardRowRank`) — no word of a copy. */
const DEVELOP = {
  decode: '42f89e7b64410535fd3c44d908d69548562a27fb1216e6b8a5b6fefefde0411c',
  bins: '2d6dde383c1fd6a11d2d4cc629ce1b4b339b43bf8384383913b63b927f17d1a7',
  raster: '1f22bfd735d630055b3dd2748ae5aaacbed1e8fad1c901fbae9f0d8b1c4e6da3',
  tessellation: '47ea6554942dfb94f9aa870ea0bef18607f5a83ac2842b191f5998d088397f1b',
  shade: 'a984f505d54f906cb3ee21b71a3853902ae652e70262a21d29bf224bef7b4cc9',
  customDepth: 'bf5292ea9eb52eba3558ecb1bdadb2f4a1947b051f8ddd0aed32d8ccf08a5d3c',
}

test('the visibility’s programs of a session that draws no copy are develop’s texts', () => {
  const masks = maskGraphSets()
  const raster = [
    rasterSource(),
    rasterSource(undefined, undefined, true),
    rasterSource(undefined, undefined, false, true),
    rasterSource(masks.camera),
    rasterSource(masks.camera, undefined, true),
    exportSource(false),
    exportSource(true),
    depthExportShader(true),
    depthExportShader(false),
    measureSource(),
  ]
  const tessellation = [
    seedSource(),
    planSource(),
    splitSource(),
    splitSource(true),
    diceSource(),
    diceSource(undefined, undefined, true),
    diceSource(masks.dice),
  ]
  const shade = [
    SHADE_SHADER,
    VIS_SHADER,
    SHADE_BINS_SHADER,
    SHADE_BINS_SUBGROUP_SHADERS[64],
    SHADE_BINS_SUBGROUP_SHADERS[32],
  ]
  assert.deepEqual(
    {
      decode: textsDigest([decodeSource(), decodePlanSource()]),
      bins: textsDigest([binsSource(1), binsSource(3)]),
      raster: textsDigest(raster),
      tessellation: textsDigest(tessellation),
      shade: textsDigest(shade),
      customDepth: textsDigest(Object.values(CUSTOM_DEPTH_SHADERS)),
    },
    DEVELOP,
  )
})
