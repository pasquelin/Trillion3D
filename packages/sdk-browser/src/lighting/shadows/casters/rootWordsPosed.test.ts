// The box a placement's skin lies in this frame and the last (`posedBoxOf`) is six sections of the
// placements' buffer (`rootWords.ts`, `ROOT_SECTION.posedLoX` on): written from the deformation,
// written again when a touched placement's box changes, never for a repeat, and zeros — a box that
// bounds nothing, the casters' own box then their bound alone — for a placement with none.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { rootWordsTwin } from './rootWords.fixture.ts'
import { ROOT_WORDS_WGSL } from './rootWordsWgsl.ts'
import { ROOT_SECTION, rootWordsLength } from './rowBuffers.ts'

const ROOTS = 4
const NONE = [0, 0, 0, 0, 0, 0]

test('a skin’s posed box is written in its six sections, again when it changes, zeros for none', () => {
  const { rt, upload, posed, writes } = rootWordsTwin(ROOTS)
  const boxes: (number[] | undefined)[] = [undefined, [-1, -2, -3, 1, 2, 3], undefined, undefined]
  // A session's deformation, as the words read it: its tracks (`rests`), no root playing one, and
  // the posed box of each root.
  const deformation = {
    tracks: { named: () => undefined },
    posedBoxOf(rank: number, out: Float32Array, o: number) {
      const box = boxes[rank]
      if (box) out.set(box, o)
      return !!box
    },
  }
  ;(rt.vis as unknown as { deformation: typeof deformation }).deformation = deformation
  upload()
  assert.deepEqual(posed(), [NONE, [-1, -2, -3, 1, 2, 3], NONE, NONE])
  // Its skin moves: the box changes, its placement alone goes up, in each section a run writes.
  boxes[1] = [-1.5, -2, -3, 1, 2.5, 3]
  rt.lights.mobility.touch(1)
  writes.length = 0
  upload()
  assert.equal(writes.length, Object.keys(ROOT_SECTION).length - 1, 'one run, the state left')
  assert.deepEqual(posed()[1], [-1.5, -2, -3, 1, 2.5, 3])
  // The same box, touched again: nothing is pushed.
  rt.lights.mobility.touch(1)
  upload()
  assert.equal(writes.length, 0, 'a repeat is not pushed')
  // Its record no longer bounds its skin (a morph, a bank's track): the sections go back to zeros.
  boxes[1] = undefined
  rt.lights.mobility.touch(1)
  upload()
  assert.deepEqual(posed()[1], NONE)
})

test('the GPU reads a placement’s posed box, an empty one past the count, and zeros bound nothing', () => {
  // Room for twice the placements it holds, their count after the sections.
  const room = 2 * ROOTS
  const rootWords = new Array<number>(rootWordsLength(room)).fill(0)
  rootWords[rootWords.length - 1] = ROOTS
  const bits = (value: number) => new Uint32Array(new Float32Array([value]).buffer)[0]!
  const box = [-1, -2, -3, 1, 2, 3]
  box.forEach((value, k) => {
    rootWords[(ROOT_SECTION.posedLoX + k) * room + 1] = bits(value)
    // A box left in the room past the count: no placement's.
    rootWords[(ROOT_SECTION.posedLoX + k) * room + ROOTS] = bits(value)
  })
  const C = wgslConstants(ROOT_WORDS_WGSL)
  const { pagedShadowRootPosedBox, pagedShadowPosedBounds } = shaderRun<{
    pagedShadowRootPosedBox(w: number): number[][]
    pagedShadowPosedBounds(box: number[][]): boolean
  }>(ROOT_WORDS_WGSL, ['pagedShadowRootPosedBox', 'pagedShadowPosedBounds'], {
    ...C,
    rootWords,
    arrayLength: (pointer: { get: () => unknown[] }) => pointer.get().length,
  })
  const held = pagedShadowRootPosedBox(1)
  assert.deepEqual(held, [box.slice(0, 3), box.slice(3)])
  assert.equal(pagedShadowPosedBounds(held), true)
  assert.deepEqual(
    pagedShadowRootPosedBox(ROOTS),
    [
      [0, 0, 0],
      [0, 0, 0],
    ],
    'past the count: none',
  )
  assert.equal(pagedShadowPosedBounds(pagedShadowRootPosedBox(0)), false, 'zeros, none written')
  assert.equal(
    pagedShadowPosedBounds([
      [0, 0, 0],
      [1, 0, 1],
    ]),
    true,
    'flat on an axis, still a box',
  )
  assert.equal(
    pagedShadowPosedBounds([
      [0, 2, 0],
      [1, 1, 1],
    ]),
    false,
    'turned inside out on an axis',
  )
})
