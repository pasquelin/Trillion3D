// The WGSL run of the cut rule's tests is the kernel's own text: `dagWanted`'s call site on the
// cluster's two comparisons, the residency reads it makes on the bit sets the host uploads, and
// the rule. An edit to any of them that breaks the rule fails here, in the unit gate, without a
// GPU.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ruleDag } from './cutRule.fixture.ts'
import { wgslBackend } from './cutRuleBackends.fixture.ts'
import { ruleChecks } from './cutRuleChecks.fixture.ts'
import { CUT_RULE_WGSL } from './rule.ts'
import { DAG_SELECTION_SHADER } from '../dag/shader/selectionShader.fixture.ts'

const THRESHOLD = 0.1
const dag = ruleDag(256)
const { randomFrames } = ruleChecks(dag)
const FAULT = /not covered exactly once|drawn by/

/** The kernel with every `from` edited to `to`: the edit must land. */
function edited(from: string, to: string) {
  const source = DAG_SELECTION_SHADER.replaceAll(from, to)
  assert.notEqual(source, DAG_SELECTION_SHADER, `${from} is not in the kernel`)
  return source
}

test('the kernel as written passes', () => {
  randomFrames(wgslBackend(dag, THRESHOLD))
})

test('the kernel carries the rule', () => {
  assert.ok(DAG_SELECTION_SHADER.includes(CUT_RULE_WGSL.text))
})

/** Each edit that breaks the rule, by what it breaks: the kernel's `from` written `to`. */
const BREAKS: [string, string, string][] = [
  [
    'a rule that forgets the missing finer group opens holes',
    '(ownWithin||!childResident)',
    'ownWithin',
  ],
  [
    'a call site reading its own group for the finer one is caught',
    ',childResident(n))',
    ',isResident(n))',
  ],
  [
    'a residency read one word off the uploaded bits is caught',
    'coldAt(bitWord(n))',
    'coldAt(bitWord(n)+1u)',
  ],
  [
    'a call site reading the wrong comparison of the cluster is caught',
    'rule.x,rule.y,',
    'rule.y,rule.x,',
  ],
]
for (const [name, from, to] of BREAKS)
  test(name, () => {
    const broken = edited(from, to)
    assert.throws(() => randomFrames(wgslBackend(dag, THRESHOLD, broken)), FAULT)
  })
