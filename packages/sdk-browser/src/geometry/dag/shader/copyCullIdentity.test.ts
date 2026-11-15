// A session that draws no copy of a model's instances that fades pays nothing for them: the
// programs that cull by the draw distances — the camera's cut (with and without the clip plane),
// the sun's casters' candidates, the scene trace's culling and the placement tree's leaves — name
// no word of a copy, and their layouts bind no copies' records. The words are the copies' own,
// each proven named by a copies' variant, so the proof follows the feature and no edit of the rest
// of a program moves it. The copies' variants, which cull a copy at its whole copy's centre, are
// other texts (`copyCull.test.ts`, `treeLeavesWgsl.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { dagSelectionShader } from './shader.ts'
import { DAG_COPIES_BINDING, dagBindEntries } from './bindings.ts'
import {
  VSM_RENDER_COPIES_BINDING,
  vsmRenderCandidatesWgsl,
} from '../../../lighting/shadows/vsm/render/renderCandidatesWgsl.ts'
import { vsmCandidatesEntries } from '../../../lighting/shadows/vsm/render/renderParams.ts'
import { SCENE_CULL_WGSL, sceneCullWgsl } from '../../../lighting/rays/sceneTrace/sceneCullWgsl.ts'
import { TREE_LEAVES_WGSL, treeLeavesWgsl } from '../../../placement/tree/treeLeavesWgsl.ts'

/** What the copies' variants declare and call: the placements' records and a copy's cull point
 *  (`copyCullWgsl.ts`), the leaves' box grown to it (`treeLeavesWgsl.ts`), the scene trace's copy
 *  words (`sceneCullWgsl.ts`, `sceneCopyWgsl.ts`). */
const COPY_WORDS = [
  'copyRecords',
  'copyCullPoint',
  'copyCullCentre',
  'leafWithCullPoint',
  'stCopyCullDistance',
  'stCopyAt',
]

const names = (text: string, word: string) => new RegExp(`\\b${word}\\b`).test(text)

test('a session that draws no copy runs programs that name no word of a copy', () => {
  const plain = {
    cut: dagSelectionShader(false),
    clippedCut: dagSelectionShader(true),
    candidates: vsmRenderCandidatesWgsl(),
    sceneCull: SCENE_CULL_WGSL,
    leaves: TREE_LEAVES_WGSL,
  }
  const copies = [
    dagSelectionShader(false, true),
    dagSelectionShader(true, true),
    vsmRenderCandidatesWgsl(true),
    sceneCullWgsl(true),
    treeLeavesWgsl(true),
  ]
  for (const word of COPY_WORDS) {
    assert.ok(copies.some((text) => names(text, word)), `${word}, named by a copies’ variant`)
    for (const [program, text] of Object.entries(plain))
      assert.ok(!names(text, word), `${word} in the ${program} of a session that draws no copy`)
  }
})

test('their layouts bind what the copies’ variants bind but the copies’ records', () => {
  const at = (entries: GPUBindGroupLayoutEntry[]) => entries.map(({ binding }) => binding)
  const layouts = [
    [dagBindEntries, DAG_COPIES_BINDING],
    [vsmCandidatesEntries, VSM_RENDER_COPIES_BINDING],
  ] as const
  for (const [entries, records] of layouts) {
    assert.ok(!at(entries()).includes(records), `binding ${records}, the copies’ records`)
    assert.deepEqual(at(entries(true)), [...at(entries()), records])
  }
})

test('the copies’ variants are other texts, which name the copies’ cull point', () => {
  for (const clip of [false, true]) {
    assert.notEqual(dagSelectionShader(clip, true), dagSelectionShader(clip))
    assert.match(dagSelectionShader(clip, true), /copyCullPoint\(w\)/)
  }
  assert.match(vsmRenderCandidatesWgsl(true), /copyCullCentre\(w,pose,object\.xyz\)/)
  assert.match(treeLeavesWgsl(true), /leafWithCullPoint\(w,world,carriedBox\(world,lo,hi\)\)/)
  // The groups' test by their farthest distance is the same text in both: the leaves hold the
  // copies' cull points.
  const groupTest = (text: string) => /fn outsideGroupDrawDistance[\s\S]*?\n}/.exec(text)?.[0]
  const plain = groupTest(dagSelectionShader(false))
  assert.ok(plain, 'the groups’ test found')
  assert.equal(groupTest(dagSelectionShader(false, true)), plain)
})
