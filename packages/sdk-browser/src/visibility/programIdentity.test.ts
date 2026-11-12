// The visibility's programs of a session that draws no copy of a model's instances are develop's
// texts, byte for byte: the decode and its plan, the bins of one coplanar layer and of three, the
// rasters (plain, wide, with subgroups, masked by graphs, their exports) and the clusters' measure,
// the tessellation's stages, the resolve's shade and its bins, the visibility stage and the custom
// depth. A program that reads no word of a copy declares the records with those words left in their
// padding (`PAGE_INFO_STRUCT_WGSL`, `PLACEMENT_INFO_PLAIN`). Each digest is develop's, printed there
// by a one-off run of the same calls; a deliberate change of one of these texts takes a new digest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { decodePlanSource, decodeSource } from './decode/decodeWgsl.ts'
import { binsSource } from './bins/binsWgsl.ts'
import { measureSource } from '../geometry/dag/info/measureWgsl.ts'
import { rasterSource } from './raster/shader.ts'
import { depthExportShader, exportSource } from './raster/exportWgsl.ts'
import { diceSource } from './tessellation/diceWgsl.ts'
import { planSource } from './tessellation/planWgsl.ts'
import { seedSource } from './tessellation/seedWgsl.ts'
import { splitSource } from './tessellation/splitWgsl.ts'
import { SHADE_BINS_SHADER, SHADE_BINS_SUBGROUP_SHADERS } from './shader/shadeBinKernelsWgsl.ts'
import { SHADE_SHADER } from './shader/shadeWgsl.ts'
import { VIS_SHADER } from './shader/visShader.fixture.ts'
import { maskGraphSets } from '../gpu/core/engineShaders.mask.fixture.ts'
import { CUSTOM_DEPTH_SHADERS } from '../gpu/core/engineShaders.customDepth.fixture.ts'

/** One digest of `texts`, each closed by a zero. */
const digest = (texts: string[]) => {
  const hash = createHash('sha256')
  for (const text of texts) hash.update(text).update('\0')
  return hash.digest('hex')
}

/** Develop's digests of the same texts, printed there. */
const DEVELOP = {
  decode: '982f9df1a013d0f2268ee7a16501cfac2b8aed5ed8a8c67c2589440050cf5b24',
  bins: '2d6dde383c1fd6a11d2d4cc629ce1b4b339b43bf8384383913b63b927f17d1a7',
  raster: 'aa6ca3b7bb9320926877b920b8ba6f4a7afa4bb34747f019461a6d1a087aaf87',
  tessellation: '47ea6554942dfb94f9aa870ea0bef18607f5a83ac2842b191f5998d088397f1b',
  shade: 'b60ffe26d59067ec2ef35f704aeb133bcebfa5bb73261db3f91775f0527dfcec',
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
      decode: digest([decodeSource(), decodePlanSource()]),
      bins: digest([binsSource(1), binsSource(3)]),
      raster: digest(raster),
      tessellation: digest(tessellation),
      shade: digest(shade),
      customDepth: digest(Object.values(CUSTOM_DEPTH_SHADERS)),
    },
    DEVELOP,
  )
})
