import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { newAssemblyState, type Parts } from './assemblyState.ts'
import { QUIET_MS, quietNow } from '../quietWindow.ts'
import type { Cell, Group, Joined } from './cells.ts'
import { fakeBatch, fakeMesh } from './assemblies.fixture.ts'
import { WAIT_ALL_MS, byPlace, mergeReady, place, setView, stepCell } from './stepping.ts'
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

test('a still view tests no quiet cell it does not reach again, and finds those it moves or turns to', () => {
  // At the origin, looking down -z: cells of two placements every 100 m behind it from 150 m on,
  // each out of view and past the view's reach of 100 m.
  const camera = new Camera('perspective')
  camera.lookAt(0, 0, -1)
  const state = newAssemblyState({ camera: () => camera } as Parts)
  const cells: Cell[] = Array.from({ length: 8 }, (_, k) => {
    const at = (x: number) => {
      const mesh = fakeMesh(x)
      mesh.matrixWorld.elements[14] = 150 + 100 * k
      return mesh
    }
    return { key: `${k}`, members: new Set([at(0), at(1)]), changed: -QUIET_MS, version: 1 }
  })
  cells.forEach((cell) => state.pending.add(cell))
  const view = state.view!
  let tests = 0
  state.view = { ...view, reaches: (cell) => (tests++, view.reaches(cell)) }
  // Every page worker busy: a cell found ready stays among those waiting on a step.
  state.building = Infinity
  // A world's step (`assemblies.ts`, `stepAll`) once its placements are placed.
  const step = () => {
    setView(state)
    for (const cell of state.pending) stepCell(state, cell, () => false, 0, 16)
    mergeReady(state)
  }
  step()
  assert.deepEqual(
    [tests, state.pending.size, state.far.size],
    [8, 0, 8],
    'each tested once, set aside',
  )
  for (let k = 0; k < 10; k++) step()
  assert.equal(tests, 8, 'a still view tests none again')
  // A metre nearer, under a sixteenth of the reach: none while it moves, all once it rests there.
  camera.position.z = 1
  step()
  assert.equal(tests, 8, 'a move under the step tests none')
  step()
  assert.equal(tests, 16, 'come to rest elsewhere, each tested once more')
  for (let k = 0; k < 10; k++) step()
  assert.equal(tests, 16, 'and none again while it rests')
  // Moved to 300 m: the cells at 150 and 250 m now in view, the one at 350 m within its reach.
  camera.position.z = 300
  step()
  const found = (cell: Cell) => state.pending.has(cell) && !state.far.has(cell)
  assert.deepEqual(cells.map(found), [true, true, true, false, false, false, false, false])
  // Turned to the others: in view, and the one at 150 m, now behind it and past its reach, set
  // aside again.
  camera.lookAt(0, 0, 2000)
  step()
  assert.deepEqual(cells.map(found), [false, true, true, true, true, true, true, true])
  assert.deepEqual([...state.far], [cells[0]])
})

// A cell set aside at a pose the others set aside were not tested at — the view passing there for a
// step, under a sixteenth of its reach from them — is tested again once the view rests, though it
// rests where they were tested, a saved view gone back to: the cell within its reach there is found.
// Mutant: no note of a cell set aside elsewhere, the cell never tested again, red.
test('a cell set aside where the view passed is tested again where it rests, back where the others were', () => {
  // At the origin, looking down -z.
  const camera = new Camera('perspective')
  camera.lookAt(0, 0, -1)
  const state = newAssemblyState({ camera: () => camera } as Parts)
  const cellAt = (key: string, z: number): Cell => {
    const at = (x: number) => {
      const mesh = fakeMesh(x)
      mesh.matrixWorld.elements[14] = z
      return mesh
    }
    return { key, members: new Set([at(0), at(1)]), changed: -QUIET_MS, version: 1 }
  }
  // Every page worker busy: a cell found ready stays among those waiting on a step.
  state.building = Infinity
  const step = () => {
    setView(state)
    for (const cell of state.pending) stepCell(state, cell, () => false, 0, 16)
    mergeReady(state)
  }
  // 150 m behind, past the view's reach of 100 m: set aside where the view stands.
  const far = cellAt('far', 150)
  state.pending.add(far)
  step()
  assert.deepEqual([...state.far], [far])
  // 5 m ahead for one step, under a sixteenth of the reach: a cell changed 97.5 m behind the
  // origin, 102.5 m from the view, set aside there.
  camera.position.z = -5
  const near = cellAt('near', 97.5)
  state.pending.add(near)
  step()
  assert.deepEqual([...state.far], [far, near], 'set aside where the view passed')
  // Back at the origin, then resting there: the cell within its reach found.
  camera.position.z = 0
  step()
  step()
  assert.ok(state.pending.has(near) && !state.far.has(near), 'found where the view rests')
  assert.deepEqual([...state.far], [far], 'the other still aside')
})
