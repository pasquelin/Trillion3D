// The front stages draw on the items' group (`radianceMarkBlendLayout`, `frontStage.ts`), which holds
// of the blend group what a stage that lights nothing reads: every group-0 variable a front stage's
// text declares — at every output, cutting the water's surface or not, with graphs, cut at a view's
// plane — is one that group holds; none of the lights', shadows' or fog's, nor any of the blend
// group's four storage textures, beside which the lit front layer's tile mask was a fifth.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendFrontShader, blendFrontSplitShader } from './frontStageWgsl.ts'
import { readByRadianceMark } from './radianceMarkStage.ts'
import { BLEND_SHADERS } from '../gpu/core/engineShaders.blend.fixture.ts'

/** Each front stage's text by a name: every output, plain and cutting the water's surface, the lit
 *  layer drawn in two passes, and the shipped ones with graphs and the view's plane (`BLEND_SHADERS`). */
const TEXTS: [string, string][] = [
  ...([0, 1, 2, 3] as const).flatMap((outputs): [string, string][] => [
    [`front ${outputs}`, blendFrontShader(outputs)],
    [`front ${outputs} cut`, blendFrontShader(outputs, undefined, [], undefined, true)],
  ]),
  ['front 3 split', blendFrontSplitShader()],
  ['front 3 split cut', blendFrontSplitShader(undefined, [], undefined, true)],
  ...Object.entries(BLEND_SHADERS).filter(([name]) => name.startsWith('FRONT_STAGE')),
]

test("every group-0 variable a front stage declares is one the items' group holds", () => {
  for (const [name, text] of TEXTS) {
    const declared = Array.from(text.matchAll(/@group\(0\) @binding\((\d+)\)/g), (m) =>
      Number(m[1]),
    )
    assert.ok(declared.length > 0, `${name}: the items' bindings declared`)
    for (const binding of declared)
      assert.ok(readByRadianceMark({ binding }), `${name}: binding ${binding} is not in the group`)
  }
})
