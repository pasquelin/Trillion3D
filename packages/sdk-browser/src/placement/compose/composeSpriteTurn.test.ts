// A sprite a parent composes takes its turn at the world the parent's move composes for it
// (`followTurn` in `settleSlot`): a parent stretched to `scale(10, 10, 1)` sends its sprites' grown
// reach with their marks, as a sprite's own move does. On the generated session of two composed
// roots, worn as sprites that shrink with distance.
import test from 'node:test'
import assert from 'node:assert/strict'
import { composeWebgpuPlacements } from './gpuCompose.ts'
import { session, turn } from './composeSession.fixture.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { MARK_BITS } from '../../visibility/shader/castingMark.ts'

test("a parent's stretch sends its composed sprites' grown reach", () => {
  const { rt, rows, frame } = session()
  for (const root of rt.layout.selectionRoots)
    Object.assign(root, {
      mark: MARK_BITS.sprite,
      localBox: Float64Array.of(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5),
      pages: [],
    })
  const marked: number[] = []
  rt.run.gpuSelection = joined(rt.run.gpuSelection!, {
    markWorld: (rank: number) => void marked.push(rank),
  })
  const parent = {},
    links = [0, 1].map((index) => ({ rows, index, local: turn(0) }))
  composeWebgpuPlacements(rt, parent, turn(0), links, true)
  frame()
  marked.length = 0
  // The parent stretched across its own plane: its sprites' quads turn past their cubes.
  const stretched = turn(0).map((v, k) => (k < 3 || (k >= 4 && k < 7) ? v * 10 : v))
  composeWebgpuPlacements(rt, parent, stretched, links, true)
  assert.deepEqual(marked.sort(), [0, 1], 'each composed sprite sends its mark')
  for (const root of rt.layout.selectionRoots)
    assert.ok(Math.abs(root.reach! - 4.5) < 1e-6, `its reach at its composed world: ${root.reach}`)
})
