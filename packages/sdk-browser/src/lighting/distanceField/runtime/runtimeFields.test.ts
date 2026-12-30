import { nothing } from '../../../../../sdk-core/src/runtime/nothing.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { distanceFieldsSettled } from '../frame.ts'
import { createRuntimeFields } from './runtimeFields.ts'
import type { RuntimeFieldTasks } from './fieldLine.ts'
import { dropping, root, settle, tasksIn, treeOf } from './runtimeFields.fixture.ts'
import { createImagePace } from './voxelKernel.ts'

// A field built is told (`built`), the resources revision's move in a session (`frame.ts`): a held view is drawn again to place it
// (#1598). Mutant: `built()` left out of the build's end, red on the count.
test('a field is built once for a tree, a few turns after it is asked, and the version moves and its build is told when it is', async () => {
  let kernels = 0,
    built = 0
  const fields = createRuntimeFields(
    () => (kernels++, dropping),
    tasksIn(),
    assert.ifError,
    () => void built++,
  )
  const tree = treeOf(1)
  const placed = root(tree)
  assert.equal(fields.fieldOf(placed), undefined, 'none while it is built')
  assert.equal(fields.version, 0)
  assert.equal(built, 0)
  await settle()
  assert.equal(fields.version, 1)
  assert.equal(built, 1, 'told once built')
  const field = fields.fieldOf(placed)
  assert.ok(field && field.mesh < 0 && !field.hlodCell, 'a number below the compiled meshes’')
  assert.equal(fields.fieldOf(root(tree)), field, 'a second placement of the primitive shares it')
  await settle()
  assert.equal(fields.version, 1, 'built once')
  assert.equal(built, 1)
  assert.equal(kernels, 1)
})

// #1867: a deformed shape has no field — the field's traces meet it in the scene the rays are cast through, deformed exactly. Mutant:
// the guard left out, a field asked and built over its rest pose.
test('a tree that deforms gets no field and starts no build', async () => {
  const fields = createRuntimeFields(
    () => () => assert.fail('no kernel runs'),
    { plan: () => assert.fail('no field is planned'), finish: () => assert.fail('nor finished') },
    assert.ifError,
    () => assert.fail('nothing is built'),
  )
  const corners = new Uint32Array(12 * 3)
  const deformed = {
    ...treeOf(1),
    deformation: {
      influences: 0,
      targets: 1,
      verticesAt: 0,
      movesAt: 0,
      nodesAt: 0,
      sets: 1,
      nodeSets: new Uint32Array(0),
      words: corners,
      balls: new Float32Array(0),
    },
  }
  assert.equal(fields.fieldOf(root(deformed)), undefined)
  assert.equal(fields.awaits(root(deformed)), false, 'nor is one awaited')
  await settle()
  assert.equal(fields.version, 0)
  assert.equal(fields.building, false)
})

test('two trees get two fields with two numbers', async () => {
  const fields = createRuntimeFields(() => dropping, tasksIn(), assert.ifError, nothing)
  const [a, b] = [1, 2].map((size) => root(treeOf(size)))
  fields.fieldOf(a)
  fields.fieldOf(b)
  await settle()
  assert.notEqual(fields.fieldOf(a)!.mesh, fields.fieldOf(b)!.mesh)
})

test('a mesh with no tree gets none and starts no build', async () => {
  const fields = createRuntimeFields(
    () => () => assert.fail('no kernel runs'),
    tasksIn(),
    assert.ifError,
    () => assert.fail('nothing is built'),
  )
  assert.equal(fields.fieldOf(root()), undefined)
  await settle()
  assert.equal(fields.version, 0)
})

test('a build that fails is said once and not tried again', async () => {
  const said: unknown[] = []
  const refusing: VoxelKernel = () => Promise.reject(new Error('device lost'))
  const fields = createRuntimeFields(
    () => refusing,
    tasksIn(),
    (error: unknown) => said.push(error),
    () => said.push('built'),
  )
  const placed = root(treeOf(1))
  fields.fieldOf(placed)
  await settle()
  fields.fieldOf(placed)
  await settle()
  assert.equal(said.length, 1)
  assert.match(String(said[0]), /device lost/)
  assert.equal(fields.fieldOf(placed), undefined)
})

test('disposed, the fields queued are not built', async () => {
  let built = 0
  const counting: VoxelKernel = async (job, land) => {
    built++
    return dropping(job, land)
  }
  const fields = createRuntimeFields(() => counting, tasksIn(), assert.ifError, nothing)
  const [a, b] = [1, 2].map((size) => root(treeOf(size)))
  fields.fieldOf(a)
  fields.fieldOf(b)
  fields.dispose()
  await settle()
  assert.equal(built, 0)
})

// A barrier's wait (`distanceFieldsSettled`, the flush's): the step a build takes lands before it ends, so a world flushed after each
// image builds its fields in the same images whatever its workers took (#1598). Mutant: `distanceFieldsSettled` answering `undefined`
// whatever is queued, red: the barrier ends with the plan in flight.
test('a barrier waits for the step a build takes — its plan, its chunk, its assembly —, never for an image', async () => {
  const pace = createImagePace(() => 0)
  const tasks = tasksIn()
  let plan!: () => void
  const late: RuntimeFieldTasks = {
    ...tasks,
    plan: (positions, doubleSided) =>
      new Promise((done) => {
        plan = () => done(tasks.plan(positions, doubleSided))
      }),
  }
  const paced: VoxelKernel = async (job, land) => {
    await pace.turn()
    return dropping(job, land)
  }
  const runtime = createRuntimeFields(() => paced, late, assert.ifError, nothing)
  const rt = { runtimeFields: { fields: runtime, pace } } as unknown as WebgpuPagesRuntime
  assert.equal(distanceFieldsSettled(rt), undefined, 'none queued, none waited for')
  runtime.fieldOf(root(treeOf(1)))
  const seen: string[] = []
  void distanceFieldsSettled(rt)!.then(() => seen.push('planned'))
  await settle()
  assert.deepEqual([...seen], [], 'its plan in flight')
  plan()
  await settle()
  assert.deepEqual(seen, ['planned'], 'planned, it waits for an image')
  void distanceFieldsSettled(rt)!.then(() => seen.push('waiting'))
  await settle()
  assert.deepEqual(seen, ['planned', 'waiting'], 'at once while it waits')
  pace.submitted()
  await distanceFieldsSettled(rt)
  assert.equal(runtime.version, 1, 'its chunk and its assembly landed')
  assert.equal(runtime.building, false)
  assert.equal(distanceFieldsSettled(rt), undefined)
})

// The device measures one build at a time and the workers' halves run beside it: where each build waited for the one ahead to end, every
// build's two trips to the workers stood one after the other, the device idle through them (#1598). Mutants, each red: the plan of the
// build behind not asked as the one ahead measures (`if (line[0]) void planOf(fields, line[0])` removed); every build behind planned at
// once (`for (const behind of line) void planOf(fields, behind)`); the device waiting for an assembly (`void landed(` as
// `await landed(`); the barrier ending at its first round (`if (!fields.working.size) return` as `return`).
test('the build behind plans while the one ahead measures, one plan ahead, and a build is assembled while the one behind measures', async () => {
  const pace = createImagePace(() => 0)
  const tasks = tasksIn()
  const seen: string[] = []
  // A build is told by its tetrahedron's size, its largest coordinate.
  const size = (positions: Float32Array) => maxOf(positions)
  let assembled!: () => void
  const told: RuntimeFieldTasks = {
    plan: (positions, doubleSided) => {
      seen.push(`plan ${size(positions)}`)
      return tasks.plan(positions, doubleSided)
    },
    finish: (mesh, positions, doubleSided, measured) => {
      seen.push(`assemble ${size(positions)}`)
      const field = tasks.finish(mesh, positions, doubleSided, measured)
      // The first assembly lands when the test lets it.
      if (size(positions) !== 0.5) return field
      return new Promise((done) => (assembled = () => done(field)))
    },
  }
  const paced: VoxelKernel = async (job, land) => {
    seen.push('measure')
    await pace.turn()
    return dropping(job, land)
  }
  const runtime = createRuntimeFields(() => paced, told, assert.ifError, nothing)
  const rt = { runtimeFields: { fields: runtime, pace } } as unknown as WebgpuPagesRuntime
  const placed = [0.5, 1, 2].map((edge) => root(treeOf(edge)))
  placed.forEach((one) => runtime.fieldOf(one))
  await settle()
  assert.deepEqual(
    [...seen],
    ['plan 0.5', 'plan 1', 'measure'],
    'the second plans as the first measures; the third waits',
  )
  const barrier: string[] = []
  pace.submitted()
  void distanceFieldsSettled(rt)!.then(() => barrier.push('settled'))
  await settle()
  assert.deepEqual(
    seen.slice(3),
    ['assemble 0.5', 'plan 2', 'measure'],
    'the second measures while the first is assembled, and the third plans',
  )
  assert.deepEqual([...barrier], [], 'the barrier waits for the assembly in flight')
  assembled()
  await settle()
  assert.deepEqual(barrier, ['settled'], 'and ends once it landed, the second waiting')
  assert.equal(runtime.version, 1)
  pace.submitted()
  await distanceFieldsSettled(rt)
  pace.submitted()
  await distanceFieldsSettled(rt)
  assert.equal(runtime.building, false)
  assert.equal(runtime.version, 3)
  assert.ok(
    placed.every((one) => runtime.fieldOf(one)),
    'every field built',
  )
  assert.equal(new Set(placed.map((one) => runtime.fieldOf(one)!.mesh)).size, 3, 'three numbers')
})

// A kernel that says when every voxel asked is sent (`KernelLine`) takes the next build then, while the last one's chunks land (#1599).
// Mutant, red: `return fields.kernel.sent?.() ?? measured.then(ENDED, ENDED)` as `return measured.then(ENDED, ENDED)` (the second
// build asked once the first landed).
test('the device takes the next build once the kernel says every voxel of the last one is sent, and each lands as its own', async () => {
  const asked: number[] = []
  const lands: (() => void)[] = []
  const measure: VoxelKernel = (job, land) => {
    asked.push(job.count)
    return new Promise((done) => lands.push(() => done(dropping(job, land))))
  }
  const kernel = Object.assign(measure, { sent: () => Promise.resolve() })
  const fields = createRuntimeFields(() => kernel, tasksIn(), assert.ifError, nothing)
  const placed = [1, 2].map((edge) => root(treeOf(edge)))
  placed.forEach((one) => fields.fieldOf(one))
  await settle()
  assert.equal(asked.length, 2, 'the second asked before the first landed')
  assert.equal(fields.version, 0)
  lands.forEach((land) => land())
  await settle()
  assert.ok(placed.every((one) => fields.fieldOf(one)))
  assert.equal(new Set(placed.map((one) => fields.fieldOf(one)!.mesh)).size, 2, 'two numbers')
  assert.equal(fields.building, false)
})

test("the material's two-sidedness reaches both CPU halves of the build", async () => {
  const sides: boolean[] = []
  const fields = createRuntimeFields(() => dropping, tasksIn(sides), assert.ifError, nothing)
  const tree = treeOf(1)
  fields.fieldOf({ ...root(tree), doubleSided: true })
  await settle()
  assert.deepEqual(sides, [true, true])
  assert.equal(fields.version, 1)
})
