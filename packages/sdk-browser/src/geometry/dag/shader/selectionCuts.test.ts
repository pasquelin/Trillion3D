// The camera cut's cut points, which the bench's dissection stops a kernel of "DAG selection" at
// (`node bench/dawn/run.ts <page> --dissect "DAG selection"`): one at the head of each kernel's own
// work, past what keeps the chain whole — a level's slot reset and its next start, a guard —, in every
// text the engine makes of the cut, in the module's order, each variant one a device takes as far as
// its names go (`cutLines.fixture.ts`). The kernels' helpers whose caller goes on after them — the
// candidate's, the held cluster's, a node's tests — hold none. The other descents built from the same
// fragments (the shadows', the imprints') carry none: their texts are as they were.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutsOf } from '../../../../../../bench/dawn/passes/shaderCuts.ts'
import {
  assertCutsHold,
  cutFault,
  withoutCutLines,
} from '../../../lighting/shadows/pagedShadow/render/cutLines.fixture.ts'
import { PAGED_SHADOW_DESCENT_SHAPE } from '../../../modules/shadows/kit.fixture.ts'
import { IMPRINT_DESCENT_SHAPE } from '../../../lighting/surfaceAtlas/capture/imprintDescentWgsl.ts'
import { CAMERA_DESCENT } from './descentShape.ts'
import { dagLevelWgsl } from './levelWgsl.ts'
import { dagPostPassWgsl } from './postPassWgsl.ts'
import { dagSelectionShader } from './shader.ts'

/** In the module's text: the drawn list's copy (`dagDrawn`), the candidates' walk (`dagWanted`), a
 *  level's entries (`levelStep`, every level of both passes) before their words are read, then once
 *  read, an accepted node's children (`openNode`, the last call of its branch) before they are
 *  tested, the post pass's held entries (`dagPostNodes`) and its held clusters (`dagPostClusters`). */
const SELECTION_CUTS = ['drawn', 'wanted', 'levels', 'entry', 'open', 'post-nodes', 'post-clusters']

const PROGRAMS = [false, true].flatMap((clipPlane) =>
  [false, true].map((copies) => ({
    code: dagSelectionShader(clipPlane, copies),
    where: `clip plane ${clipPlane}, copies ${copies}`,
  })),
)

test('every text of the camera cut carries its cuts in the module’s order, each variant building', () => {
  for (const { code, where } of PROGRAMS) {
    assertCutsHold(code, SELECTION_CUTS, where)
    // Without them, nothing of the text is a cut's: the lines alone were added.
    assert.equal(cutsOf(withoutCutLines(code)).length, 0, where)
    assert.equal(
      code.split('\n').length - withoutCutLines(code).split('\n').length,
      SELECTION_CUTS.length,
    )
  }
})

test('the shadows’ and the imprints’ descents, built from the same fragments, carry no cut', () => {
  for (const shape of [PAGED_SHADOW_DESCENT_SHAPE, IMPRINT_DESCENT_SHAPE, { ...CAMERA_DESCENT }]) {
    assert.doesNotMatch(dagLevelWgsl(shape).text, /@cut/)
    assert.doesNotMatch(dagPostPassWgsl(shape).text, /@cut/)
  }
  assert.match(dagLevelWgsl(CAMERA_DESCENT).text, /\/\/ @cut levels\n/)
})

test('a cut in a helper whose caller goes on — the candidate’s, before the tally — is refused', () => {
  const [{ code }] = PROGRAMS
  const planted = code.replace(
    ' let cluster=clusterAt(r);\n',
    ' let cluster=clusterAt(r);\n // @cut inside\n',
  )
  assert.notEqual(planted, code, 'the candidate’s helper is in the text')
  const inside = cutsOf(planted).find((c) => c.name === 'inside')!
  assert.match(cutFault(planted, inside), /in wantedStep, whose caller goes on after the call/)
})

test('a call that closes only `if` and `else` blocks ends its caller; one a loop goes on after does not', () => {
  const [{ code }] = PROGRAMS
  // `openNode`, the else branch of the level's last statement: its cut holds (the first test).
  // `postItem`, the last statement of the held entry's loop, which takes the next item after it.
  const seen = ' if(boxSight(node.minimum,node.maximum,w)==BOX_SEEN){acceptNode(0u,'
  const planted = code.replace(seen, ` // @cut looped\n${seen}`)
  const looped = cutsOf(planted).find((c) => c.name === 'looped')
  assert.ok(looped, 'the planted line is in the text')
  assert.match(cutFault(planted, looped), /whose caller goes on after the call/)
})
