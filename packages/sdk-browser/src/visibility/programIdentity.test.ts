// The visibility's programs of a session that draws no copy of a model's instances pay nothing for
// them: the decode and its plan, the bins of one coplanar layer and of three, the rasters (plain,
// wide, with subgroups, masked by graphs, their exports) and the clusters' measure, the
// tessellation's stages, the resolve's shade and its bins, the visibility stage and the custom
// depth name no word of a copy. They declare the records with a copy's words left in their padding
// (`PAGE_INFO_STRUCT_WGSL`, `PLACEMENT_INFO_PLAIN`). The words are the copies' own, each proven
// named by a program of a session that draws copies (`copyShaders`), so the proof follows the
// feature and no edit of the rest of a program moves it.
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
import { PAGE_INFO } from './pageInfo.ts'
import { PLACEMENT_INFO } from '../geometry/dag/info/placementInfoLayout.ts'

/** What the copies' programs declare and read: the records with a copy's words named
 *  (`PAGE_INFO`, `PLACEMENT_INFO`), the copies' fade groups (`fades`, `decode/decodeWgsl.ts`), a
 *  mask that reads a copy and the copy's words it is set from (`maskReadsCopy`, `instanceMask`,
 *  `shader/pageWgsl.ts`). */
const COPY_WORDS: readonly (string | RegExp)[] = [
  PAGE_INFO.wgsl,
  PLACEMENT_INFO.wgsl,
  /var<storage,read> fades:/,
  /\bmaskReadsCopy\(/,
  /\binstanceMask\(/,
]

const names = (text: string, word: string | RegExp) =>
  typeof word === 'string' ? text.includes(word) : word.test(text)

test('the visibility’s programs of a session that draws no copy name no word of a copy', () => {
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
  const copies = Object.values(copyShaders())
  for (const word of COPY_WORDS) {
    const said = String(word).slice(0, 48)
    assert.ok(copies.some((text) => names(text, word)), `${said}, named by a copies’ program`)
    for (const [family, texts] of Object.entries(plain))
      for (const text of texts)
        assert.ok(!names(text, word), `${said} in the ${family} of a session that draws no copy`)
  }
})
