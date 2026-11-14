import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { newAssemblyState } from './assemblyState.ts'
import { QUIET_MS, quietNow } from '../quietWindow.ts'
import type { Group, Joined } from './cells.ts'
import { fakeBatch, fakeMesh } from './assemblies.fixture.ts'
import { WAIT_ALL_MS, byPlace, place } from './stepping.ts'
import { Waiting } from './waiting.ts'

/** A state of no parts, a mocked clock and mocked timers. */
function clocked(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(performance, 'now', () => 0)
  const state = newAssemblyState({} as Parameters<typeof newAssemblyState>[0])
  state.wake = () => {}
  return state
}

/** A group none of whose placements is placed, its placements standing at `xs`, joined at `ats`. */
function waitingGroup(state: ReturnType<typeof newAssemblyState>, xs: number[], ats: number[]) {
  const group: Group = {
    key: 'stone',
    side: 0,
    corner: [0, 0, 0],
    sizedFrom: 0,
    count: 0,
    cells: new Map(),
    unplaced: new Waiting(),
  }
  xs.forEach((x, k) => {
    const mesh = fakeMesh(x)
    const joined: Joined = {
      mesh,
      group,
      batch: fakeBatch(),
      at: ats[k],
      moved: false,
      changing: false,
      world: 0,
      cell: undefined,
      before: null,
      after: null,
    }
    state.joined.set(mesh, joined)
    group.unplaced.push(joined)
    group.count++
  })
  return group
}

test('a cell merges its placements by their worlds, whatever order they joined in', () => {
  const turned = (x: number, cos: number) => {
    const mesh = fakeMesh(x)
    mesh.matrixWorld.elements[0] = cos
    return mesh
  }
  // Two copies at one point, told apart by their turn, and two others.
  const members = [turned(3, 1), turned(1, 0.5), turned(1, -0.5), turned(-2, 1)]
  const order = (meshes: Mesh[]) => [...meshes].sort(byPlace).map((mesh) => members.indexOf(mesh))
  const expected = [3, 2, 1, 0]
  assert.deepEqual(order(members), expected)
  assert.deepEqual(order([...members].reverse()), expected)
  assert.deepEqual(order([members[1], members[3], members[0], members[2]]), expected)
})

test('a group with none placed waits for its last placements to be quiet, then measures from all', (t) => {
  const state = clocked(t)
  // Three joined at once, a fourth a little later: a rig that moved settles within one quiet time.
  const group = waitingGroup(state, [0, 1, 2, 3], [0, 0, 0, 400])
  assert.equal(place(state, group, QUIET_MS), false, 'one is not quiet yet: none is placed')
  assert.equal(group.cells.size, 0)
  assert.equal(place(state, group, 400 + QUIET_MS), true)
  assert.equal(group.sizedFrom, 4, 'the grid is measured from all four')
  assert.equal(group.unplaced.size, 0)
})

test('a placement that never settles holds a new group back no longer than WAIT_ALL_MS', (t) => {
  const state = clocked(t)
  const late = QUIET_MS + WAIT_ALL_MS
  // The fourth moved just before each step: it is never quiet.
  const group = waitingGroup(state, [0, 1, 2, 3], [0, 0, 0, late - 1])
  assert.equal(place(state, group, late - 1), false)
  assert.equal(
    place(state, group, late),
    false,
    'the three quiet ones are placed, the fourth waits',
  )
  assert.equal(group.sizedFrom, 3)
  assert.equal(group.unplaced.size, 1)
})

test("a world on a fixed time step reads the world's clock, not the wall clock", (t) => {
  t.mock.method(performance, 'now', () => 123_456)
  const clock = new Float64Array(1)
  const parts = { clock } as Parameters<typeof newAssemblyState>[0]
  const state = newAssemblyState(parts)
  assert.equal(quietNow(state), 0)
  clock[0] = 500
  assert.equal(quietNow(state), QUIET_MS, "the world's half second: a quiet time")
  const wall = newAssemblyState({} as Parameters<typeof newAssemblyState>[0])
  assert.equal(quietNow(wall), 123_456, 'with no world clock, the wall clock')
})
