// The visibility's programs of a session that draws no copy of a model's instances pay nothing for
// them: the decode and its plan, the bins of one coplanar layer and of three, the rasters (plain,
// wide, with subgroups, masked by graphs, their exports) and the clusters' measure, the
// tessellation's stages, the resolve's shade and its bins, the visibility stage and the custom
// depth read no copy. They declare the records exactly as their plain structs, a copy's words left
// in their padding (`PAGE_INFO_STRUCT_WGSL`, `PLACEMENT_INFO_PLAIN`). What reads a copy is derived
// (`copyWords.fixture.ts`): the records' copy fields, the fade groups the copies' decode layout
// alone binds, every function that reads them — each proven read by a program of a session that
// draws copies (`copyShaders`) —, so the proof follows the feature and no edit of the rest of a
// program moves it. The decode binds what its copies' twin binds but the fade groups.
import test from 'node:test'
import assert from 'node:assert/strict'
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
import { copyShaders } from '../gpu/core/engineShaders.copies.fixture.ts'
import {
  assertCopyBindings,
  assertNoCopyWords,
  copyLayoutBindings,
  fieldNames,
  varsAt,
} from '../gpu/core/copyWords.fixture.ts'
import { PAGE_COPY_FIELDS, PAGE_INFO, PAGE_INFO_PLAIN } from './pageInfo.ts'
import {
  PLACEMENT_COPY_FIELDS,
  PLACEMENT_INFO,
  PLACEMENT_INFO_PLAIN,
} from '../geometry/dag/info/placementInfoLayout.ts'
import { decodeLayoutEntries } from './decode/decode.ts'

/** The records a copy's words are named in, each as a plain program and a copies' one declare it,
 *  and the copy's fields, from the table that declares them. */
const RECORDS = [
  { plain: PAGE_INFO_PLAIN.wgsl, copies: PAGE_INFO.wgsl, fields: fieldNames(PAGE_COPY_FIELDS) },
  {
    plain: PLACEMENT_INFO_PLAIN.wgsl,
    copies: PLACEMENT_INFO.wgsl,
    fields: fieldNames(PLACEMENT_COPY_FIELDS),
  },
]

test('the visibility’s programs of a session that draws no copy read no copy', () => {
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
  const plain = {
    decode: [decodeSource(), decodePlanSource()],
    bins: [binsSource(1), binsSource(3)],
    raster,
    tessellation,
    shade,
    customDepth: Object.values(CUSTOM_DEPTH_SHADERS),
  }
  const doors = varsAt([decodeSource(true)], 0, copyLayoutBindings(decodeLayoutEntries))
  assertNoCopyWords(plain, Object.values(copyShaders()), { records: RECORDS, doors })
})

test('the decode binds what its copies’ twin binds but the copies’ fade groups', () => {
  const own = copyLayoutBindings(decodeLayoutEntries)
  assert.equal(own.length, 1, 'the fade groups alone')
  assertCopyBindings(
    [[decodeSource(), decodeSource(true)]],
    own.map((binding) => `0:${binding}`),
  )
})
