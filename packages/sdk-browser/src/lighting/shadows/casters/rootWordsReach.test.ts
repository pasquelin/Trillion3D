// The reach of a placement's deformation is a section of the placements' buffer of its own
// (`rootWords.ts`, `ROOT_SECTION`), the part of the mark's reach the maps that do not allow its
// offsets keep (`pagedShadowBareReach`): written from the root, written again whenever it changes, and
// a placement the buffer does not hold has none to cap with.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { holdOffsetReach, holdReach } from '../../../geometry/dag/placement/rootReach.ts'
import {
  createDeformationFrame,
  deformationRuntime,
  unitRoot,
} from '../../../modules/deformation/kit.fixture.ts'
import type { PageRec } from '../../../geometry/selection/types.ts'
import { rootWordsTwin } from './rootWords.fixture.ts'
import { A, diffKernel } from './castDiffKernel.fixture.ts'
import { MOBILITY_DEFORMS, MOBILITY_SHADOWLESS } from '../mobilityBits.ts'
import { ROOT_WORDS_WGSL } from './rootWordsWgsl.ts'
import { ROOT_SECTION, rootWordsLength } from './rowBuffers.ts'

const ROOTS = 4

test('the reach of each root’s deformation is written in the buffer’s fourth section, and again when it changes', () => {
  const { rt, roots, upload, reach, writes } = rootWordsTwin(ROOTS)
  upload()
  assert.deepEqual(reach(), [0, 0, 0, 0], 'none: nothing reaches')
  roots[1]!.deformReach = 2.5
  roots[3]!.deformReach = 7
  rt.lights.mobility.touch(1)
  rt.lights.mobility.touch(3)
  upload()
  assert.deepEqual(reach(), [0, 2.5, 0, 7])
  // One root’s reach changes: its entry alone goes up, in each section a run writes.
  roots[1]!.deformReach = 4
  rt.lights.mobility.touch(1)
  upload()
  assert.equal(
    writes.length,
    Object.keys(ROOT_SECTION).length - 1,
    'one run: a write for each section the host writes (all but the GPU’s state)',
  )
  assert.deepEqual(reach(), [0, 4, 0, 7])
  // A still scene writes nothing, and a reach that is no single-precision number is not sent again.
  roots[1]!.deformReach = 0.1
  rt.lights.mobility.touch(1)
  upload()
  reach()
  rt.lights.mobility.touch(1)
  upload()
  assert.equal(writes.length, 0, 'a repeat is not pushed')
})

test('a placement whose pages all blend casts nothing into the maps: moving, it stales no page of them', () => {
  const { rt, roots, upload } = rootWordsTwin(ROOTS)
  const material = {}
  roots[1]!.pages = [{ material, transparent: true }] // a water
  roots[2]!.pages = [{ material, transparent: true, frosted: true }]
  roots[3]!.pages = [{ material, transparent: true }, { material }]
  upload()
  const { mobility } = rt.lights
  for (let rank = 0; rank < ROOTS; rank++) mobility.invalidate(rank)
  upload()
  assert.deepEqual(
    Array.from({ length: ROOTS }, (_, rank) => mobility.words[rank]! & MOBILITY_SHADOWLESS),
    [0, MOBILITY_SHADOWLESS, 0, 0],
  )
})

test('a deformation’s reach marks its placement to be written; the offsets’ and a repeat do not', () => {
  const world = new Matrix4()
  const rec = { min: [-1, -1, -1], max: [1, 1, 1] } as unknown as PageRec
  const root = unitRoot(world, rec)
  const { rt } = deformationRuntime(world, createDeformationFrame([]), [root])
  const { mobility } = rt.lights
  const settle = () => mobility.writeRoots(() => {}, { castFlags: () => 0 })
  settle()
  assert.equal(mobility.touched, 0)
  holdReach(rt, 0, 3)
  assert.equal(mobility.touched, 1, 'the deformation reached further')
  settle()
  holdReach(rt, 0, 3)
  assert.equal(mobility.touched, 0, 'the same reach')
  holdOffsetReach(rt, 0, 2)
  assert.equal(mobility.touched, 0, 'the offsets’ part is not in the buffer’s section')
  assert.equal(root.reach, 5, 'the mark’s reach is their sum')
  holdReach(rt, 0, 4)
  assert.equal(mobility.touched, 1)
  // A reach that is not a number bounds nothing: one value, held and sent once.
  settle()
  holdReach(rt, 0, NaN)
  assert.equal(root.deformReach, Infinity)
  assert.equal(mobility.touched, 1)
  settle()
  holdReach(rt, 0, NaN)
  assert.equal(mobility.touched, 0, 'not touched again each frame')
})

test('a placement the buffer holds is capped by its deformation’s reach, any other by none', () => {
  // Room for twice the placements it holds, their count after the sections.
  const room = 2 * ROOTS
  const rootWords = new Array<number>(rootWordsLength(room)).fill(0)
  rootWords[rootWords.length - 1] = ROOTS
  rootWords[ROOT_SECTION.reach * room + 1] = new Uint32Array(new Float32Array([0.25]).buffer)[0]!
  // A word left in the room past the count: no placement's.
  rootWords[ROOTS] = 1
  const C = wgslConstants(ROOT_WORDS_WGSL)
  const { pagedShadowRootWords, pagedShadowBareReach } = shaderRun<{
    pagedShadowRootWords(w: number): { deformReach: number; word: number; viewBits: number }
    pagedShadowBareReach(roots: object, whole: number): number
  }>(ROOT_WORDS_WGSL, ['pagedShadowRootWords', 'pagedShadowBareReach'], {
    ...C,
    rootWords,
    arrayLength: (pointer: { get: () => unknown[] }) => pointer.get().length,
  })
  const held = pagedShadowRootWords(1)
  assert.equal(held.deformReach, 0.25)
  assert.equal(pagedShadowBareReach(held, 0.75), 0.25, 'the whole reach held to the deformation’s')
  assert.equal(pagedShadowBareReach(held, 0.125), 0.125, 'never beyond the whole')
  // Past the count, in the room: no words, no view bits, no distance, and a reach that caps nothing.
  const absent = pagedShadowRootWords(ROOTS)
  assert.deepEqual([absent.word, absent.viewBits], [0, 0])
  assert.equal(pagedShadowBareReach(absent, 0.75), 0.75)
  // The unbounded extent as the shader holds it (an f32): the reach the cap leaves whole.
  assert.equal(pagedShadowBareReach(absent, 1e15), C.UNBOUNDED_EXTENT)
})

// A growth leaves room past the placements in each section: the state per view reads a placement's
// words and writes its state at the room's stride, never the count's.
test('the state per view reads and writes the buffer by the room its sections hold', () => {
  const kernel = diffKernel(2, 16, 4)
  kernel.place(1, A, 0, 9)
  kernel.step(true)
  kernel.state()
  // It begins to deform where it stands: the diff and its state turning to dynamic list its box, with
  // its distance.
  kernel.place(1, A, MOBILITY_DEFORMS, 9)
  kernel.step()
  assert.deepEqual(kernel.state(), [0, 1 | (1 << 16)])
  assert.deepEqual(kernel.listedFacts(), [
    { offset: 0, disableSq: 9 },
    { offset: 0, disableSq: 9 },
  ])
})

// Every growth of a world of thousands of placements walked the pages of each (#1606).
test('the displacement of a primitive’s pages is read once an upload, whatever its placements', () => {
  const { rt, roots, upload } = rootWordsTwin(ROOTS)
  let read = 0
  const pages = [
    {
      get material() {
        return (read++, {})
      },
    },
  ]
  for (const root of roots) root.pages = pages
  upload()
  assert.equal(read, 1, 'one read for four placements')
  for (const rank of [0, 1, 2, 3]) rt.lights.mobility.touch(rank)
  upload()
  assert.equal(read, 2, 'read again at the next upload')
})
