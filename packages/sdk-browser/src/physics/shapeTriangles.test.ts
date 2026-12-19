// The triangles of a restored shape, read out of the module for the GPU debris: copied and its buffer
// given back, none from a module built without the read, and told once the shape's restore has run.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../../../sdk-core/src/physics/options.ts'
import { startJolt } from './joltModule.ts'
import { body } from './records.fixture.ts'
import { startedWorker } from './worker.fixture.ts'

/** A fake module of one triangle under the handle 7, with the reads `more`. */
function module(more: object) {
  const memory = new WebAssembly.Memory({ initial: 1 })
  new Float32Array(memory.buffer, 1024, 9).set([1, 2, 3, 4, 5, 6, 7, 8, 9])
  const exports = {
    _initialize() {},
    ...{ jolt_init: () => 0, jolt_penetration_slop: () => 0 },
    jolt_buffer: (which: number) => 128 + which * 64,
    ...more,
  }
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 4, contactEvents: 4 }
  return startJolt({ exports: exports as never, memory }, budget, 1, 1 / 60, 10)
}

test('the triangles of a handle are copied and their buffer given back; none of one unknown', () => {
  let released = 0
  const jolt = module({
    jolt_shape_triangles: (handle: number) => (handle === 7 ? 1 : 0),
    jolt_shape_triangle_buffer: () => 1024,
    jolt_shape_triangles_release: () => released++,
  })
  assert.deepEqual([...jolt.shapeTriangles(7)], [1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.equal(released, 1)
  assert.equal(jolt.shapeTriangles(8).length, 0)
  assert.equal(module({}).shapeTriangles(7).length, 0, 'a module without the read')
})

test('the worker tells them behind the commands sent before the question, which wait for a step', async () => {
  const { sent, receive } = await startedWorker(() => 0)
  const told = () => sent.filter((m) => m.type === 'triangles').map((m) => m.handle)
  const writer = new CommandWriter()
  writer.add(body(0))
  receive({ type: 'commands', words: writer.take() })
  receive({ type: 'triangles', handle: 7 })
  assert.deepEqual(told(), [])
  receive({ type: 'advance', to: 1, steps: 1 })
  assert.deepEqual(told(), [7])
  receive({ type: 'triangles', handle: 8 })
  assert.deepEqual(told(), [7, 8], 'at once with nothing queued')
})
