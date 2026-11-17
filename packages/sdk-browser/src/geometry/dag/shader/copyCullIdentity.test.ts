// A session that draws no copy of a model's instances that fades pays nothing for them: the
// programs that cull by the draw distances — the camera's cut (with and without the clip plane),
// the sun's casters' candidates, the scene trace's culling and the placement tree's leaves — read
// no copy, and bind what their copies' twins bind but the copies' records. What reads a copy is
// derived (`copyWords.fixture.ts`): the variables the copies' layouts alone bind and the address of
// a copy's words in the scene trace's table (`stCopyAt`), and every function that reads them, so
// the proof follows the feature and no edit of the rest of a program moves it. The copies'
// variants, which cull a copy at its whole copy's centre, are other texts (`copyCull.test.ts`,
// `treeLeavesWgsl.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { dagSelectionShader } from './shader.ts'
import { DAG_COPIES_BINDING, dagBindEntries } from './bindings.ts'
import {
  PAGED_SHADOW_RENDER_COPIES_BINDING,
  pagedShadowCandidatesEntries,
  pagedShadowRenderCandidatesWgsl,
} from '../../../modules/shadows/kit.fixture.ts'
import { SCENE_CULL_WGSL, sceneCullWgsl } from '../../../lighting/rays/sceneTrace/sceneCullWgsl.ts'
import { SCENE_COPY_AT_WGSL } from '../../../lighting/rays/sceneTrace/sceneCopyWgsl.ts'
import {
  TREE_LEAVES_RECORDS_BINDING,
  TREE_LEAVES_WGSL,
  treeLeavesWgsl,
} from '../../../placement/tree/treeLeavesWgsl.ts'
import {
  assertCopyBindings,
  assertNoCopyWords,
  copyLayoutBindings,
  varsAt,
} from '../../../gpu/core/copyWords.fixture.ts'

/** A program of a session that draws no copy, beside its copies' twin. */
type Twins = readonly (readonly [string, string])[]

/** Each culling program of a session that draws no copy, beside its copies' twin. */
const pairs = (): Record<'cut' | 'candidates' | 'sceneCull' | 'leaves', Twins> => ({
  cut: [false, true].map(
    (clip) => [dagSelectionShader(clip), dagSelectionShader(clip, true)] as const,
  ),
  candidates: [[pagedShadowRenderCandidatesWgsl(), pagedShadowRenderCandidatesWgsl(true)]],
  sceneCull: [[SCENE_CULL_WGSL, sceneCullWgsl(true)]],
  leaves: [[TREE_LEAVES_WGSL, treeLeavesWgsl(true)]],
})
const copiesOf = (twins: Twins) => twins.map(([, copies]) => copies)

test('a session that draws no copy runs programs that read no copy', () => {
  const { cut, candidates, sceneCull, leaves } = pairs()
  const doors = [
    ...varsAt(copiesOf(cut), 0, copyLayoutBindings(dagBindEntries)),
    ...varsAt(copiesOf(candidates), 0, copyLayoutBindings(pagedShadowCandidatesEntries)),
    ...varsAt(copiesOf(leaves), 0, [TREE_LEAVES_RECORDS_BINDING]),
    SCENE_COPY_AT_WGSL.name,
  ]
  const twins = { cut, candidates, sceneCull, leaves }
  const plain = Object.fromEntries(
    Object.entries(twins).map(([family, of]) => [family, of.map(([text]) => text)]),
  )
  assertNoCopyWords(plain, Object.values(twins).flatMap(copiesOf), { doors })
})

test('their layouts and programs bind what the copies’ twins bind but the copies’ records', () => {
  const dag = copyLayoutBindings(dagBindEntries),
    pagedShadow = copyLayoutBindings(pagedShadowCandidatesEntries)
  assert.deepEqual([dag, pagedShadow], [[DAG_COPIES_BINDING], [PAGED_SHADOW_RENDER_COPIES_BINDING]])
  const { cut, candidates, sceneCull, leaves } = pairs()
  const own = (bindings: number[]) => bindings.map((binding) => `0:${binding}`)
  assertCopyBindings(cut, own(dag))
  assertCopyBindings(candidates, own(pagedShadow))
  assertCopyBindings(leaves, own([TREE_LEAVES_RECORDS_BINDING]))
  assertCopyBindings(sceneCull)
})

// The plain layouts are develop's, which the browser keys its compiled pipelines by: the cut's
// fourteen bindings and the candidates' eight, from zero, none skipped.
test('the plain layouts are develop’s: the cut’s fourteen bindings, the candidates’ eight', () => {
  const at = (entries: GPUBindGroupLayoutEntry[]) => entries.map(({ binding }) => binding)
  assert.deepEqual(at(dagBindEntries()), [...Array(14).keys()])
  assert.deepEqual(at(pagedShadowCandidatesEntries()), [...Array(8).keys()])
})

test('the copies’ variants are other texts, which name the copies’ cull point', () => {
  for (const clip of [false, true]) {
    assert.notEqual(dagSelectionShader(clip, true), dagSelectionShader(clip))
    assert.match(dagSelectionShader(clip, true), /copyCullPoint\(w\)/)
  }
  assert.match(pagedShadowRenderCandidatesWgsl(true), /copyCullCentre\(w,pose,object\.xyz\)/)
  assert.match(treeLeavesWgsl(true), /leafWithCullPoint\(w,world,carriedBox\(world,lo,hi\)\)/)
  // The groups' test by their farthest distance is the same text in both: the leaves hold the
  // copies' cull points.
  const groupTest = (text: string) => /fn outsideGroupDrawDistance[\s\S]*?\n}/.exec(text)?.[0]
  const plain = groupTest(dagSelectionShader(false))
  assert.ok(plain, 'the groups’ test found')
  assert.equal(groupTest(dagSelectionShader(false, true)), plain)
})
