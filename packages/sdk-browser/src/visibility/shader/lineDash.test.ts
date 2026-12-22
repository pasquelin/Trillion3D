// #359: a dashed line draws `dashSize`, then leaves `gapSize` empty, along the line. The real
// shader text and its CPU twin decide it, and every path that draws a line reads that one formula.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LINE_DASH_WGSL } from './lineWgsl.ts'
import { lineDash } from '../../../../../bench/oracles/browser/cpu-image/line.ts'
import { runShaderText } from './shaderText.fixture.ts'
import { PAGE_INFO_STRUCT_WGSL, maskKeepWgsl } from './pageWgsl.ts'
import { maskAlphaWgsl } from '../../materials/virtual/wgsl.ts'
import { PAGE_GEOMETRY_WGSL } from './pageGeometryWgsl.ts'
import { VIS_SHADER } from './visShader.fixture.ts'
import { rasterSource } from '../raster/shader.ts'
import { BLEND_ITEM_WGSL } from '../../blend/items.ts'
import { BLEND_SHADER } from '../../gpu/core/shaderTexts.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { floorMod } from '../../../../math/src/wgsl/reals.ts'
import { PAGE_INFO } from '../pageInfo.ts'
import { ARRIVAL_MARK, ARRIVAL_OPAQUE } from '../arrival.ts'

type Dash = (at: number, dash: number[]) => boolean
const DASHES: Record<string, Dash> = {
  wgsl: runShaderText<boolean>(LINE_DASH_WGSL.text, {
    floorMod: runShaderText<number>(floorMod.text),
  }),
  cpu: (at, [dashSize, gapSize]) => lineDash(at, dashSize, gapSize),
}

/** The dashes drawn over `[0, length)`, read every millimetre: `[start, end]` of each. */
function dashes(run: Dash, length: number, dash: number[]) {
  const runs: number[][] = []
  for (let mm = 0; mm < length * 1000; mm++) {
    const at = mm / 1000
    if (!run(at, dash)) continue
    const last = runs.at(-1)
    if (last && Math.abs(last[1] - (at - 0.001)) < 1e-9) last[1] = at
    else runs.push([at, at])
  }
  return runs
}

// The issue's fixture: a 4 m line, dash 0.3, gap 0.2, draws eight dashes, each 0.3 long, one
// every 0.5 from the first vertex.
for (const [language, run] of Object.entries(DASHES))
  test(`${language}: a 4 m line of dash 0.3 and gap 0.2 draws eight dashes at their distances`, () => {
    const runs = dashes(run, 4, [0.3, 0.2])
    assert.equal(runs.length, 8)
    runs.forEach(([start, end], k) => {
      assert.ok(Math.abs(start - k * 0.5) < 1.5e-3, `dash ${k} starts at ${start}`)
      assert.ok(Math.abs(end - (k * 0.5 + 0.3)) < 1.5e-3, `dash ${k} ends at ${end}`)
    })
    for (const at of [0.1, 0.29, 3.6]) assert.equal(run(at, [0.3, 0.2]), true, `on dash ${at}`)
    for (const at of [0.35, 0.45, 3.85]) assert.equal(run(at, [0.3, 0.2]), false, `gap ${at}`)
  })

for (const [language, run] of Object.entries(DASHES))
  test(`${language}: a dash of zero keeps every pixel, a gap of zero draws the line whole`, () => {
    for (const at of [0, 0.35, 2.7, 1000.4]) {
      assert.equal(run(at, [0, 0]), true)
      assert.equal(run(at, [0.3, 0]), true)
    }
  })

// Every path cuts its gaps with that text, at the distance the first coordinate carries.
test('every path that draws a line reads the dash, and a solid surface keeps every pixel', () => {
  // Both WebGPU rasters and the shadow cut through `maskKeep`, which a dashed row enters.
  assert.ok(wgslModule(PAGE_GEOMETRY_WGSL).includes(LINE_DASH_WGSL.text))
  // The dash is the surface's record's (`materialAt`), never a row word.
  assert.doesNotMatch(wgslSource(PAGE_INFO_STRUCT_WGSL), /dash/)
  assert.ok(!('dash' in PAGE_INFO.at))
  const keep = maskKeepWgsl(maskAlphaWgsl(false)).text.replace(/\s+\/\/[^\n]*/g, '')
  assert.ok(
    keep.includes(
      ` if((page.flags&128u)==0u){return true;}\n if(page.marks>=${ARRIVAL_MARK}u){if((page.marks&${ARRIVAL_OPAQUE}u)!=0u){return true;}}\n let m=materialAt(page.material);\n if(!lineDash(uv.x,m.dash)){return false;}\n if(m.cut<=0.0){return true;}`,
    ),
  )
  // The camera's one cutting fragment stage, and the software raster's cut.
  assert.equal(VIS_SHADER.split('maskKeep(page,in.tc.xy,').length, 2)
  assert.ok(rasterSource().includes('maskKeep(page,tc.xy,tc.z,ddx,ddy)'))
  // The transparent pass.
  assert.ok(BLEND_SHADER.includes(LINE_DASH_WGSL.text))
  // Its dash is its surface's record's too, read by its vertex stage.
  assert.doesNotMatch(wgslSource(BLEND_ITEM_WGSL), /dash/)
  assert.ok(BLEND_SHADER.includes('out.alphaAo=vec4f(m.alphaTest,m.aoIntensity,m.dash);'))
  // The layer's prologue rejects the gap (`blendLayer`), which its stage discards first.
  assert.ok(
    BLEND_SHADER.includes('||!lineDash(in.uv.x,in.alphaAo.zw)||blendClear(in,base)){return l;}'),
  )
  assert.ok(BLEND_SHADER.includes('if(!layer.kept){discard;return '))
})
