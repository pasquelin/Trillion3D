// A session that draws no copy of a model's instances that fades culls by the draw distances with
// the texts and layouts these digests pin, each printed by a run of the same calls: the camera's
// cut (with and without the clip plane) and the sun's casters' candidates read a cluster's
// residency at its share's cluster record (`recordWgsl.ts`); the scene trace's culling and the
// placement tree's leaves are develop's texts. The copies' variants, which cull a copy at its whole
// copy's centre, are other texts (`copyCull.test.ts`, `treeLeavesWgsl.test.ts`). The cut's text is
// pinned without the bench's cut lines (`selectionCuts.test.ts`), comments the program does not read.
// The cut's and the candidates' digests are retaken here and develop still pins their earlier ones;
// the culling's and the leaves' are develop's, byte for byte.
import test from 'node:test'
import assert from 'node:assert/strict'
import { textsDigest } from '../../../gpu/core/textsDigest.fixture.ts'
import { withoutCutLines } from '../../../lighting/shadows/pagedShadow/render/cutLines.fixture.ts'
import { dagSelectionShader } from './shader.ts'
import { dagBindEntries } from './bindings.ts'
import {
  pagedShadowCandidatesEntries,
  pagedShadowRenderCandidatesWgsl,
} from '../../../modules/shadows/kit.fixture.ts'
import { SCENE_CULL_WGSL } from '../../../lighting/rays/sceneTrace/sceneCullWgsl.ts'
import { TREE_LEAVES_WGSL, treeLeavesWgsl } from '../../../placement/tree/treeLeavesWgsl.ts'

test('a session that draws no copy runs its cut’s and its casters’ texts, and develop’s for the rays and the leaves', () => {
  // The plain cut holds the asked rows' and the floor's code (`askingWgsl.ts`, `floorWgsl.ts`), its
  // counters from a base aligned for a binding's offset (`counterBase`), a level's thread reading
  // its held words once (`DAG_HELD_WORDS_WGSL`), four lanes an entry (`LEVEL_LANES`), and a level
  // reading its slot's start and count once before its guard (`levelStep`, e68226f6dd). Retaken
  // (#1527) when the engine came to speak its own names (e088fd8213): the text built before the
  // rename and renamed by its map is the text the tree builds now (c8361be5ac).
  assert.equal(
    textsDigest([dagSelectionShader(false), dagSelectionShader(true)].map(withoutCutLines)),
    '1b1febc999befb6b3cbfc80d803793c039e2cce50332fa575ca687e2ecd5783f',
    'the camera’s cut',
  )
  // The candidates draw a skin's cluster in a sun's map at the pages its posed box reaches, which it
  // weighs only while it deforms (`PAGED_SHADOW_RENDER_CAND_TIGHT`, `PAGED_SHADOW_RENDER_CAND_DEFORMING`), the box read
  // in the placements' words (`ROOT_SECTION.posedLoX`…); develop's side left this text as it was.
  // Retaken (#1527) when the engine came to speak its own names (e088fd8213): the text built before
  // the rename and renamed by its map is the text the tree builds now (c8361be5ac).
  assert.equal(
    textsDigest([pagedShadowRenderCandidatesWgsl()]),
    '3278d55ead95cd9a2409b29a10d1bb197b50d5f859fbc4630c48f2371888be4e',
    'the casters’ candidates',
  )
  assert.equal(
    textsDigest([SCENE_CULL_WGSL]),
    '5be13d7fec9e1d15474980dc605491aee023dda7756c20ddf80987e243bb871b',
    'the scene trace’s culling',
  )
  assert.equal(
    textsDigest([TREE_LEAVES_WGSL]),
    '40ff6bdc881821ccd1850d1ae6183c5c10ee446590decd362bf051830699ecf5',
    'the placement tree’s leaves',
  )
})

test('their layouts are develop’s: the cut’s fourteen bindings, the candidates’ eight', () => {
  const at = (entries: GPUBindGroupLayoutEntry[]) => entries.map(({ binding }) => binding)
  assert.deepEqual(at(dagBindEntries()), [...Array(14).keys()])
  assert.deepEqual(at(pagedShadowCandidatesEntries()), [...Array(8).keys()])
})

test('the copies’ variants are other texts, which name the copies’ cull point', () => {
  for (const clip of [false, true]) {
    assert.notEqual(dagSelectionShader(clip, true), dagSelectionShader(clip))
    assert.match(dagSelectionShader(clip, true), /copyCullPoint\(w\)/)
    assert.doesNotMatch(dagSelectionShader(clip), /copyCullPoint|copyRecords/)
  }
  assert.match(pagedShadowRenderCandidatesWgsl(true), /copyCullCentre\(w,pose,object\.xyz\)/)
  assert.doesNotMatch(pagedShadowRenderCandidatesWgsl(), /copyCullPoint|copyRecords/)
  assert.match(treeLeavesWgsl(true), /leafWithCullPoint\(w,world,carriedBox\(world,lo,hi\)\)/)
  assert.doesNotMatch(TREE_LEAVES_WGSL, /copyCullPoint|copyRecords/)
  // The groups' test by their farthest distance is the same text in both: the leaves hold the
  // copies' cull points.
  const groupTest = (text: string) => /fn outsideGroupDrawDistance[\s\S]*?\n}/.exec(text)?.[0]
  const plain = groupTest(dagSelectionShader(false))
  assert.ok(plain, 'the groups’ test found')
  assert.equal(groupTest(dagSelectionShader(false, true)), plain)
})
