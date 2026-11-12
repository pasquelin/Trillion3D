// A session that draws no copy of a model's instances that fades culls by the draw distances with
// the texts and the layouts it ran before copies were culled at their whole copy's centre: the
// camera's cut (with and without the clip plane), the placement tree's leaves, the sun's casters'
// candidates and the scene trace's culling, their digests those of edb55abbc0; the copies' variants
// are other texts (`copyCull.test.ts`, `treeLeavesWgsl.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { dagSelectionShader } from './shader.ts'
import { dagBindEntries } from './bindings.ts'
import { vsmRenderCandidatesWgsl } from '../../../lighting/shadows/vsm/render/renderCandidatesWgsl.ts'
import { vsmCandidatesEntries } from '../../../lighting/shadows/vsm/render/renderParams.ts'
import { SCENE_CULL_WGSL } from '../../../lighting/rays/sceneTrace/sceneCullWgsl.ts'
import { TREE_LEAVES_WGSL, treeLeavesWgsl } from '../../../placement/tree/treeLeavesWgsl.ts'

/** One digest of `texts`, each closed by a zero. */
const digest = (texts: string[]) => {
  const hash = createHash('sha256')
  for (const text of texts) hash.update(text).update('\0')
  return hash.digest('hex')
}

test('the cut, the casters and the rays of a session that draws no copy run the texts of edb55abbc0', () => {
  assert.equal(
    digest([dagSelectionShader(false), dagSelectionShader(true)]),
    'ded26b0d0190cde5bc75346c67df8dcc1c10b88723fb343e8cee1440656e68b0',
    'the camera’s cut',
  )
  assert.equal(
    digest([vsmRenderCandidatesWgsl()]),
    '9f4f6f0e22b31b6f7d41275f174c63d9ac7e43720f06585432d807e630039aa9',
    'the casters’ candidates',
  )
  assert.equal(
    digest([SCENE_CULL_WGSL]),
    '5be13d7fec9e1d15474980dc605491aee023dda7756c20ddf80987e243bb871b',
    'the scene trace’s culling',
  )
  assert.equal(
    digest([TREE_LEAVES_WGSL]),
    '40ff6bdc881821ccd1850d1ae6183c5c10ee446590decd362bf051830699ecf5',
    'the placement tree’s leaves',
  )
})

test('their layouts are the ones of edb55abbc0: the cut’s fourteen bindings, the candidates’ eight', () => {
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
  // The groups' test by their farthest distance is the one of before copies in both: the leaves hold
  // the copies' cull points.
  const groupTest = (text: string) => /fn outsideGroupDrawDistance[\s\S]*?\n}/.exec(text)?.[0]
  const plain = groupTest(dagSelectionShader(false))
  assert.ok(plain, 'the groups’ test found')
  assert.equal(groupTest(dagSelectionShader(false, true)), plain)
})
