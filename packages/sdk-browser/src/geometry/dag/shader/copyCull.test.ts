// A copy of a model's instances is culled as a whole, at its whole copy's centre — the point its fade
// is measured to —, by the camera's cut, the sun's casters and the scene trace's culling alike, in a
// session that draws copies: a tree whose trunk and crown are two meshes loses both at once, never
// before its fade took it whole, as the reference culls an instance at its bounds' centre
// (`FInstanceCullingContext`). Any other placement of such a session is culled where it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { DRAW_DISTANCE_MARK } from '../frameTable.ts'
import { TREE_SPAN } from '../placement/placementTree.ts'
import { SCENE_CULL_UNDRAWN } from '../../../lighting/rays/sceneTrace/sceneTraceWgsl.ts'
import { dagBindEntries, DAG_COPIES_BINDING } from './bindings.ts'
import { dagSelectionShader } from './shader.ts'
import { drawKernel, placement } from './drawDistance.fixture.ts'
import { vsmCandidatesEntries } from '../../../lighting/shadows/vsm/render/renderParams.ts'
import { VSM_RENDER_COPIES_BINDING } from '../../../lighting/shadows/vsm/render/renderCandidatesWgsl.ts'
import {
  carried,
  castersOut,
  copyDistance,
  cutOut,
  fadedOut,
  fadeOf,
  INSTANCE,
  posesAt,
  recordsOf,
  sceneOut,
  TREE,
  type CullView,
} from './copyCull.fixture.ts'

/** The eye's distances from the tree's axis: every quarter metre up to 150, and every centimetre
 *  within a metre of `end` — where the crown's box, the copy's centre and the trunk's box leave it
 *  in turn. */
const aheadOf = (end: number) => [
  ...Array.from({ length: 601 }, (_, k) => k / 4),
  ...Array.from({ length: 201 }, (_, k) => end - 1 + k / 100),
]

for (const scale of [1, 2]) {
  test(`a tree of two meshes faded from 40 to 60 at a view scale of ${scale}: its trunk and its crown culled together, by the cut, the casters and the rays, once faded whole`, () => {
    const { group, word } = fadeOf(40, 60, scale)
    assert.ok(group > 0 && word !== 0, 'a fade group')
    const view: CullView = { poses: posesAt(0), records: recordsOf(group), far: 60, scale }
    const cut = cutOut(true, view),
      casters = castersOut(view),
      rays = sceneOut(word, view)
    const seen = { drawn: 0, culled: 0 }
    for (const ahead of aheadOf(60 * scale)) {
      view.poses = posesAt(ahead)
      const out = cut.out(0)
      const at = `the eye ${ahead} m from the tree`
      assert.equal(
        out,
        copyDistance(ahead) > 60 * scale,
        `${at}: culled past its end, at its centre`,
      )
      assert.equal(cut.out(1), out, `${at}: the crown as the trunk`)
      assert.deepEqual([casters(0), casters(1)], [out, out], `${at}: cast as drawn`)
      const left = out ? SCENE_CULL_UNDRAWN : 0
      assert.deepEqual([rays(0), rays(1)], [left, left], `${at}: met by the rays as drawn`)
      // Its fade, measured to the same centre, has taken it whole wherever it is culled (to the half
      // float of its group's word).
      const centre = carried(view.poses[0], TREE[0].centre)
      assert.deepEqual(carried(view.poses[1], TREE[1].centre), centre, 'one centre for both')
      if (out) assert.ok(fadedOut(word, centre) > 0.999, `${at}: faded whole before culled`)
      seen[out ? 'culled' : 'drawn']++
    }
    assert.ok(seen.drawn > 100 && seen.culled > 100, 'both sides of the end walked')
  })
}

test('the cut of a session that draws no copy splits the tree at its end: each mesh at its own box, the case the copies’ variant is for', () => {
  const { group } = fadeOf(40, 60, 1)
  const view: CullView = { poses: posesAt(0), records: recordsOf(group), far: 60, scale: 1 }
  const cut = cutOut(false, view)
  const split = aheadOf(60).filter((ahead) => {
    view.poses = posesAt(ahead)
    return cut.out(0) !== cut.out(1)
  })
  assert.ok(split.length > 10, 'the trunk and the crown part over some distances')
})

test('a placement of no copy in a session that draws copies is culled where it was: its box’s centre, its sphere for an object of its own', () => {
  const next = lcgRandom(1286)
  for (let k = 0; k < 200; k++) {
    const { m, low, high } = placement(next)
    const node = { minimum: low, maximum: high }
    const far = 1 + next() * 400
    const plain = drawKernel(m)
    plain.placement(0, far)
    const copies = cutOut(true, { poses: [m], records: recordsOf(0), far, scale: 1 })
    for (const mark of [INSTANCE, DRAW_DISTANCE_MARK])
      assert.equal(
        copies.kernel.outsideDrawDistance(0, mark, node),
        plain.outsideDrawDistance(3, mark, node),
        `placement ${k}`,
      )
  }
})

test('a copy whose record names no fade group is culled at its own box; one past the records likewise', () => {
  const poses = posesAt(59.99)
  const plain = cutOut(false, { poses, records: [], far: 60, scale: 1 })
  const own = [plain.out(0), plain.out(1)]
  assert.notEqual(own[0], own[1], 'its meshes part there')
  for (const records of [recordsOf(0), []]) {
    const view: CullView = { poses, records, far: 60, scale: 1 }
    const cut = cutOut(true, view),
      casters = castersOut(view)
    assert.deepEqual([cut.out(0), cut.out(1)], own, `${records.length} records: the cut`)
    assert.deepEqual([casters(0), casters(1)], own, `${records.length} records: the casters`)
  }
  const rays = sceneOut(0, { poses, records: [], far: 60, scale: 1 })
  assert.deepEqual(
    [rays(0) !== 0, rays(1) !== 0],
    own,
    'the rays likewise, a fade word of 0 naming none',
  )
})

test('a group of the placement tree past its farthest distance is culled in a session that draws copies that fade as before copies: the placements a cut tests are develop’s', () => {
  // 100 000 grass instances drawn within 50 m, laid 2 km ahead in groups of the tree, in a session
  // that draws one tree copy that fades: its leaves hold the copies' cull points
  // (`treeLeavesWgsl.ts`), so the groups' test is the one of before copies.
  const view: CullView = { poses: [], records: [], far: 50, scale: 1 }
  const plain = cutOut(false, view).kernel,
    copies = cutOut(true, view).kernel
  const low = [-1, -1, -1000],
    high = [1, 1, -998]
  assert.equal(plain.outsideGroupDrawDistance(5, low, high), true, 'before copies: far, culled')
  assert.equal(copies.outsideGroupDrawDistance(5, low, high), true, 'with copies: culled too')
  assert.equal(copies.outsideGroupDrawDistance(5, [-1, -1, -50], [1, 1, -48]), false, 'near')
  const instances = 100_000,
    groups = Math.ceil(instances / TREE_SPAN)
  const tested = (kernel: typeof plain) => {
    let count = 0
    for (let g = 0; g < groups; g++) {
      const z = (-2000 * g) / groups
      if (!kernel.outsideGroupDrawDistance(5, [-1, -1, z - 1], [1, 1, z + 1]))
        count += Math.min(TREE_SPAN, instances - g * TREE_SPAN)
    }
    return count
  }
  const kept = tested(plain)
  assert.equal(tested(copies), kept, 'the placements tested: develop’s')
  assert.ok(kept < instances / 20, `${kept} of ${instances} tested past the groups`)
})

test('the copies’ variants bind the placements’ records past every binding, and theirs alone', () => {
  const at = (entries: GPUBindGroupLayoutEntry[]) => entries.map(({ binding }) => binding)
  assert.ok(!at(dagBindEntries()).includes(DAG_COPIES_BINDING))
  assert.deepEqual(at(dagBindEntries(true)), [...at(dagBindEntries()), DAG_COPIES_BINDING])
  assert.ok(maxOf(at(dagBindEntries())) < DAG_COPIES_BINDING)
  // The cut's module holds the arming kernel's variables too (`armWgsl.ts`): none shares a binding.
  for (const clip of [false, true]) {
    const bindings = Array.from(
      dagSelectionShader(clip, true).matchAll(/@group\(0\)\s*@binding\((\d+)\)/g),
      ([, binding]) => binding,
    )
    assert.equal(new Set(bindings).size, bindings.length, `bindings ${bindings}`)
  }
  assert.ok(!at(vsmCandidatesEntries()).includes(VSM_RENDER_COPIES_BINDING))
  assert.deepEqual(at(vsmCandidatesEntries(true)), [
    ...at(vsmCandidatesEntries()),
    VSM_RENDER_COPIES_BINDING,
  ])
})
