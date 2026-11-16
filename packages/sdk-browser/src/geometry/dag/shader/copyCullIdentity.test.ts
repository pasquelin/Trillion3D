// A session that draws no copy of a model's instances that fades culls by the draw distances with
// the texts and layouts these digests pin, each printed by a run of the same calls: the camera's
// cut (with and without the clip plane) and the sun's casters' candidates read a cluster's
// residency at its share's cluster record (`recordWgsl.ts`); the scene trace's culling and the
// placement tree's leaves are develop's texts. The copies' variants, which cull a copy at its whole
// copy's centre, are other texts (`copyCull.test.ts`, `treeLeavesWgsl.test.ts`). The cut's text is
// pinned without the bench's cut lines (`selectionCuts.test.ts`), comments the program does not read:
// the rest of it is develop's, byte for byte.
import test from 'node:test'
import assert from 'node:assert/strict'
import { textsDigest } from '../../../gpu/core/textsDigest.fixture.ts'
import { withoutCutLines } from '../../../lighting/shadows/vsm/render/cutLines.fixture.ts'
import { dagSelectionShader } from './shader.ts'
import { dagBindEntries } from './bindings.ts'
import { vsmRenderCandidatesWgsl } from '../../../lighting/shadows/vsm/render/renderCandidatesWgsl.ts'
import { vsmCandidatesEntries } from '../../../lighting/shadows/vsm/render/renderParams.ts'
import { SCENE_CULL_WGSL } from '../../../lighting/rays/sceneTrace/sceneCullWgsl.ts'
import { TREE_LEAVES_WGSL, treeLeavesWgsl } from '../../../placement/tree/treeLeavesWgsl.ts'

test('a session that draws no copy runs its cut’s and its casters’ texts, and develop’s for the rays and the leaves', () => {
  // The plain cut holds the asked rows' and the floor's code (`askingWgsl.ts`, `floorWgsl.ts`), its
  // counters from a base aligned for a binding's offset (`counterBase`), a level's thread reading
  // its held words once (`DAG_HELD_WORDS_WGSL`), four lanes an entry (`LEVEL_LANES`), and a level
  // reading its slot's start and count once before its guard (`levelStep`, e68226f6dd).
  assert.equal(
    textsDigest([dagSelectionShader(false), dagSelectionShader(true)].map(withoutCutLines)),
    'acb5ae1393ed37340721d81eea2fd9ae73436faba871d51a6a50b8bbf70d47c1',
    'the camera’s cut',
  )
  // The candidates draw a skin's cluster in a sun's map at the pages its posed box reaches, which it
  // weighs only while it deforms (`VSM_RENDER_CAND_TIGHT`, `VSM_RENDER_CAND_DEFORMING`), the box read
  // in the placements' words (`ROOT_SECTION.posedLoX`…); develop's side left this text as it was.
  assert.equal(
    textsDigest([vsmRenderCandidatesWgsl()]),
    '4090a0eb7fa9501d71c3bca10ba2fca63cbdda985fed8d579ee29871648e945a',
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
  assert.deepEqual(at(vsmCandidatesEntries()), [...Array(8).keys()])
})

test('the copies’ variants are other texts, which name the copies’ cull point', () => {
  for (const clip of [false, true]) {
    assert.notEqual(dagSelectionShader(clip, true), dagSelectionShader(clip))
    assert.match(dagSelectionShader(clip, true), /copyCullPoint\(w\)/)
    assert.doesNotMatch(dagSelectionShader(clip), /copyCullPoint|copyRecords/)
  }
  assert.match(vsmRenderCandidatesWgsl(true), /copyCullCentre\(w,pose,object\.xyz\)/)
  assert.doesNotMatch(vsmRenderCandidatesWgsl(), /copyCullPoint|copyRecords/)
  assert.match(treeLeavesWgsl(true), /leafWithCullPoint\(w,world,carriedBox\(world,lo,hi\)\)/)
  assert.doesNotMatch(TREE_LEAVES_WGSL, /copyCullPoint|copyRecords/)
  // The groups' test by their farthest distance is the same text in both: the leaves hold the
  // copies' cull points.
  const groupTest = (text: string) => /fn outsideGroupDrawDistance[\s\S]*?\n}/.exec(text)?.[0]
  const plain = groupTest(dagSelectionShader(false))
  assert.ok(plain, 'the groups’ test found')
  assert.equal(groupTest(dagSelectionShader(false, true)), plain)
})
