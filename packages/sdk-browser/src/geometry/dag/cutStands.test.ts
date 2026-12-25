// Whether the main view's last cut stands for the next image (`cutStands.ts`), with no GPU: only a cut made in one pass under the same
// uniforms — planes and render matrix included —, the same residency and poses, read back, the last the shared tables ran, on the list
// the image draws and with no row waiting on its hand-over; then the image draws the lists it left, and nothing is encoded again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutStands, type StandingCut } from './cutStands.ts'
import { createCutOwner, MAIN_VIEW, noteCut } from './owner/cutOwner.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { copySelectionUniforms } from '../../gpu/core/selectionCopy.ts'
import { OCCLUSION_TWO_PASS, OCCLUSION_UNASKED } from './shader/occlusionWgsl.ts'

/** A main cut that stood: made and read back under `uniforms`, the last the tables ran, on `visible`. */
function standing() {
  const uniforms = createSelectionUniforms()
  const owner = createCutOwner()
  const state = {
    residencyRevision: 3,
    worldRevision: 5,
    readback: undefined as unknown,
  }
  const stamp = { uniforms: copySelectionUniforms(uniforms), residency: 3, world: 5 }
  noteCut(owner, MAIN_VIEW, stamp)
  state.readback = stamp
  const visible = {} as GPUBuffer
  const cut = {
    resources: { owner, visible, asking: { count: 0 }, repeat: undefined },
    state,
    visible,
  } as unknown as StandingCut
  return { cut, next: copySelectionUniforms(uniforms), owner, state, base: stamp.uniforms }
}

// Mutants: the raster's judgement not compared (`sameRaster` answering true), red on `software raster`, `raster edge` and `depth
// buckets`; the serial not compared (a view aside cut since), red on `aside`; the planes not compared (a jittered image), red on `jitter`;
// a cut in two passes kept, red on `two passes`.
test('the last cut stands only where cutting again would make the same lists, and the image draws them', () => {
  assert.equal(cutStands(standing().cut, standing().next), true, 'the same inputs')
  const changed: [string, (s: ReturnType<typeof standing>) => void][] = [
    ['two passes', (s) => (s.next.occlusion = OCCLUSION_TWO_PASS)],
    ['occlusion asked since', (s) => (s.next.occlusion = OCCLUSION_UNASKED)],
    ['jitter', (s) => (s.next.planes[3] += 1e-3)],
    ['render matrix', (s) => (s.next.viewProj[8] += 1e-3)],
    ['residency', (s) => s.state.residencyRevision++],
    ['poses', (s) => s.state.worldRevision++],
    ['aside', (s) => noteCut(s.owner, MAIN_VIEW + 1, { ...s.owner.cuts[0]! })],
    ['no readback', (s) => (s.state.readback = undefined)],
    ['asking', (s) => ((s.cut.resources.asking as { count: number }).count = 1)],
    [
      'visible grown',
      (s) => ((s.cut.resources as { visible: GPUBuffer }).visible = {} as GPUBuffer),
    ],
    ['repeat', (s) => ((s.cut.resources as { repeat?: string }).repeat = 'head')],
    [
      'software raster',
      (s) => (s.next.raster = { software: true, hardwareEdge: 1, tessellation: false }),
    ],
    [
      'raster edge',
      (s) => {
        s.base.raster = { software: true, hardwareEdge: 1, tessellation: false }
        s.next.raster = { software: true, hardwareEdge: 2, tessellation: false }
      },
    ],
    [
      'depth buckets',
      (s) => {
        s.base.raster = {
          software: true,
          hardwareEdge: 1,
          tessellation: false,
          buckets: { minZ: 1, maxZ: 9 },
        }
        s.next.raster = {
          software: true,
          hardwareEdge: 1,
          tessellation: false,
          buckets: { minZ: 1, maxZ: 8 },
        }
      },
    ],
  ]
  for (const [name, change] of changed) {
    const s = standing()
    change(s)
    assert.equal(cutStands(s.cut, s.next), false, name)
  }
})
