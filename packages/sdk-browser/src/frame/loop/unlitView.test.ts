// A view that draws no light (`drawsNoLight`: a face of the sky meshes' capture, the marked depth's) neither waits for
// what lights the scene nor is drawn again for it. A face that did was handed in again and again, whose owing broke
// the main view, whose histories began again: a dome and a real-time sky light never held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unsettledMask, unsettledReasons } from './unsettled.ts'
import { drawsEveryImage, everyImageTerms } from './everyImage.ts'
import { settledRt } from './hold.fixture.ts'
import { EVERY_IMAGE_TERMS } from '../../diagnostic/why/names.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'

const FACE = { skyMeshCapture: { depthBuffer: true, empty() {} } },
  MARKED_DEPTH = { markedDepthCapture: {} }

/** The settled view of `settledRt`, its overrides `own` over the neutral ones. */
function view(own: object) {
  const rt = settledRt()
  rt.views.active = { ...rt.views.active, overrides: { ...rt.views.active.overrides, ...own } }
  return rt
}

for (const [name, own] of [
  ['a face of the capture', FACE],
  ['the marked depth', MARKED_DEPTH],
] as const)
  test(`${name} waits for no light of the scene, and for what it loads`, () => {
    const works = (rt: ReturnType<typeof view>) => {
      Object.assign(rt.gpu, { fogVolume: { gpu: { settling: true } } })
      Object.assign(rt.bounce, { wanted: true, probes: { workingFor: () => true } })
      return unsettledReasons(unsettledMask(rt))
    }
    assert.deepEqual(works(view({})).toSorted(), ['bounceProbes', 'fogVolume'])
    const rt = view(own)
    assert.deepEqual(works(rt), [])
    rt.run.deferredDrops.add(1 as never)
    assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['deferredDrops'], 'its own state')
  })

test('a view that draws no light is drawn again by what it draws moving, never by the light’s work', () => {
  const lit = view({}),
    face = view(FACE),
    depth = view(MARKED_DEPTH)
  for (const rt of [lit, face, depth]) Object.assign(rt, { surfaceAtlas: { busy: true } })
  assert.equal(EVERY_IMAGE_TERMS[drawsEveryImage(lit)], 'surfaceAtlas')
  assert.deepEqual(everyImageTerms(lit), ['surfaceAtlas'])
  assert.equal(drawsEveryImage(face), -1)
  assert.deepEqual(everyImageTerms(face), [])
  assert.equal(drawsEveryImage(depth), -1)
  assert.deepEqual(everyImageTerms(depth), [])
  // An opaque graph that reads the time moves the marked depth, not the sky.
  for (const rt of [face, depth]) Object.assign(rt.vis, { graphsAnimated: WORLD_TIME })
  assert.equal(drawsEveryImage(face), -1)
  assert.equal(EVERY_IMAGE_TERMS[drawsEveryImage(depth)], 'graphsAnimated')
  assert.deepEqual(everyImageTerms(depth), ['graphsAnimated'])
})
