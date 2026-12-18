// THE OCCLUSION ORACLE (#1618, I5): occlusion on stale data means seen. A box the pyramid of the
// image before never saw — a placement made since that image was drawn, a cell of the placement tree
// whose box was not fitted again to its members' worlds — is seen in both passes, with no pyramid
// read; so is every box of a view whose last pyramid was built by an image never submitted. Every
// other box keeps its verdicts: held by the image before's pyramid, gone under this one's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { DAG_OCCLUSION_WGSL } from '../shader/occlusionWgsl.ts'
import { viewWord } from '../viewLayout.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { drawnQuad } from '../../../frame/backend/drawnQuad.fixture.ts'
import { camera } from '../../../frame/backend/testScenes.fixture.ts'
import { notePyramidBuilt } from '../../../frame/render/cutPyramid.ts'
import { commitSubmitted } from '../../../gpu/core/frameRetire.ts'
import {
  previousPyramid,
  pyramidSources,
  standingSource,
} from '../../../frame/render/pyramidSources.ts'
import { renderWebgpuPages } from '../../../frame/render/render.ts'
import { flushWebgpuPages } from '../../../frame/render/flush.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'

const C = wgslConstants(DAG_OCCLUSION_WGSL)
const [CULLED, SEEN, OCCLUDED] = [0, 1, 2]
/** The placements made since the image before: from this rank on. */
const BORN_FIRST = 10

/** `boxSight` as the shipped text runs it, over a box that covers pixel centres (`covers`) and that
 *  every pyramid hides (`hidden`), in the cut pass `pass`, under the occlusion word `occlusion`; how
 *  many times a pyramid was read is counted. */
function sight(at: { w: number; pass: number; occlusion: number; covers?: boolean }) {
  const read = { pyramid: 0 }
  const run = shaderRun<{ boxSight(lo: number[], hi: number[], w: number): number }>(
    DAG_OCCLUSION_WGSL,
    ['boxSight'],
    {
      ...C,
      cutView: {
        ...{ viewSize: [64, 64], prevSize: [64, 64], viewProj: 0, prevViewProj: 0 },
        ...{ depthMap: [0, 0], prevDepthMap: [0, 0], occlusion: at.occlusion },
        bornFirst: BORN_FIRST,
      },
      deformReach: 0,
      poseNow: () => 0,
      poseBefore: () => 0,
      clipBox: () => ({ lo: [0, 0, 0], hi: [1, 1, 0.5], crossesNear: false, inside: true }),
      centreRect: () => [0, 0, 1, 1],
      coversCentre: () => at.covers ?? true,
      pyramidShows: () => (read.pyramid++, false),
      cutPass: () => at.pass,
    },
  )
  return { verdict: run.boxSight([0, 0, 0], [1, 1, 1], at.w), read }
}

const TWO = C.OCCLUSION_TWO_PASS

test('a placement made since the image before is seen in both passes, no pyramid read', () => {
  for (const pass of [C.CUT_MAIN, C.CUT_POST]) {
    const born = sight({ w: BORN_FIRST + 2, pass, occlusion: TWO })
    assert.equal(born.verdict, SEEN, `pass ${pass}: born, seen`)
    assert.equal(born.read.pyramid, 0, `pass ${pass}: no pyramid read`)
    // Its pose now is no stale datum: a box over no pixel centre is culled as ever.
    assert.equal(sight({ w: BORN_FIRST, pass, occlusion: TWO, covers: false }).verdict, CULLED)
  }
  // One the image before drew keeps its verdicts.
  assert.equal(sight({ w: BORN_FIRST - 1, pass: C.CUT_MAIN, occlusion: TWO }).verdict, OCCLUDED)
  assert.equal(sight({ w: BORN_FIRST - 1, pass: C.CUT_POST, occlusion: TWO }).verdict, CULLED)
})

test('a cell of the tree not fitted again to its members is seen in both passes, its box unread', () => {
  const NO_INDEX = 0xffffffff
  assert.ok(C.OCCLUSION_TREE_STALE, 'the occlusion word says a tree fitted late')
  const stale = TWO | C.OCCLUSION_TREE_STALE
  for (const pass of [C.CUT_MAIN, C.CUT_POST]) {
    for (const covers of [true, false]) {
      const cell = sight({ w: NO_INDEX, pass, occlusion: stale, covers })
      assert.equal(cell.verdict, SEEN, `pass ${pass}, covering ${covers}: seen`)
      assert.equal(cell.read.pyramid, 0)
    }
    // In one pass too: its stale box covers no centre, it is seen all the same.
    const one = sight({ w: NO_INDEX, pass, occlusion: C.OCCLUSION_TREE_STALE, covers: false })
    assert.equal(one.verdict, SEEN)
  }
  // A fitted tree's cell keeps its verdicts.
  assert.equal(sight({ w: NO_INDEX, pass: C.CUT_MAIN, occlusion: TWO }).verdict, OCCLUDED)
  assert.equal(sight({ w: NO_INDEX, pass: C.CUT_POST, occlusion: TWO }).verdict, CULLED)
})

test('the stale tests come before any pyramid in the shipped text: a few compares a box', () => {
  const text = wgslSource(DAG_OCCLUSION_WGSL)
  const body = text.slice(text.indexOf('fn boxSight('))
  const at = (part: string) => body.indexOf(part)
  assert.ok(at('OCCLUSION_TREE_STALE') >= 0 && at('OCCLUSION_TREE_STALE') < at('clipBox('))
  assert.ok(at('bornSince(') >= 0 && at('bornSince(') < at('cutPass()'))
})

test('a pyramid built by an image never submitted stands for no cut: one pass, every box seen', async () => {
  const { rt, gpu } = await drawnQuad()
  renderWebgpuPages(rt, camera())
  await flushWebgpuPages(rt)
  assert.ok(standingSource(rt), 'the last image drawn: its pyramid stands')
  // An image whose visibility passes built its pyramid, then encoded no submit.
  const built = gpu.device.createCommandEncoder()
  notePyramidBuilt(rt, built, rt.run.gate.cam, true)
  assert.equal(standingSource(rt), undefined, 'its matrix is not the one the pyramid holds')
  assert.equal(previousPyramid(rt), undefined)
  // Submitted, it stands.
  commitSubmitted(built)
  assert.ok(standingSource(rt))
})

test('a cut after a drawn frame is told none of its placements was made since: its occlusion stands', async () => {
  const { gpu } = await drawnQuad()
  const sent = gpu.writes.filter(({ buffer }) => buffer.label === 'Trillion3D DAG uniforms')
  const { data } = sent.at(-1)!
  const words = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  // The quad's one placement was drawn by the frame before: from rank 1 on, none.
  assert.ok(words[viewWord('bornFirst')] >= 1, `${words[viewWord('bornFirst')]}`)
})

// The view's pyramid is drawn at its own images (`BornMark`, `../bornMarks.ts`): a side view drawn
// between two main images — its image submitted, the poses kept for it — never tells the main view's
// cut that a placement made before it was seen by the main pyramid. One made between the main image
// and the side view's is still unseen by that pyramid: the next main cut sees it, no pyramid read.
test('a placement made before a side view’s image is never culled by the main view’s older pyramid', async () => {
  const { rt, gpu } = await drawnQuad()
  const poses = rt.run.gpuSelection!.poses as unknown as { born(first: number, n: number): void }
  // A placement made after the main image, then a side view's image drawn at the frame's poses.
  poses.born(0, 1)
  rt.run.gpuSelection!.posesDrawn()
  rt.run.gate.resourcesChanged(CAUSE.pageLanded)
  renderWebgpuPages(rt, camera())
  await flushWebgpuPages(rt)
  const sent = gpu.writes.filter(({ buffer }) => buffer.label === 'Trillion3D DAG uniforms')
  const { data } = sent.at(-1)!
  const words = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  assert.equal(words[viewWord('bornFirst')], 0, 'the placement the main pyramid never saw')
})

// The view's pyramid sees the placements made before its image was encoded: one made between that
// encode and the submit — a part held for its slot, the landed roots joined meanwhile — is one it
// never saw, and stays unseen once the image is submitted.
test('a placement made between the pyramid’s encode and its submit is one it never saw', async () => {
  const { rt, gpu } = await drawnQuad()
  const poses = rt.run.gpuSelection!.poses as unknown as { born(first: number, n: number): void }
  const built = gpu.device.createCommandEncoder()
  notePyramidBuilt(rt, built, rt.run.gate.cam, true)
  poses.born(0, 1)
  commitSubmitted(built)
  assert.equal(pyramidSources.get(rt.gpu)!.born.bornFirst, 0)
})
