// A pass's work as the hooks tally it from the calls the engine makes: a direct draw of some size
// is a call; an indirect one and a render bundle executed are indirect work, whose size only the
// GPU knows — the engine's bundles draw only the counts the GPU writes, and may draw nothing, so a
// pass of a bundle alone that wrote half its pair reads `unknown` and voids no frame
// (`passTimer.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Proto } from '../page/hook.ts'
import { emptyWork, installWorkHooks } from './passWorkHooks.ts'

/** WebGPU's globals as the hooks see them, a render pass's prototype holding the calls `render`,
 *  each doing nothing. */
const globals = (render: string[]) => {
  const of = (names: string[]) => ({
    prototype: Object.fromEntries(names.map((name) => [name, () => undefined])) as Proto,
  })
  return {
    GPUDevice: of([]),
    GPUTexture: of([]),
    GPUComputePassEncoder: of([]),
    GPURenderPassEncoder: of(render),
  }
}

test('a render bundle executed is indirect work, never a direct call: its draws are sized by the GPU alone', () => {
  const g = globals(['draw', 'drawIndirect', 'executeBundles'])
  const work = emptyWork()
  const pass = Object.create(g.GPURenderPassEncoder.prototype) as Record<
    string,
    (...args: unknown[]) => void
  >
  installWorkHooks(g, (self) => (self === pass ? work : undefined))
  pass.executeBundles([{}])
  assert.deepEqual(
    [work.calls, work.indirect, work.unsized],
    [0, 1, 1],
    'a pass of a bundle alone encoded no direct call',
  )
  pass.executeBundles([])
  assert.equal(work.indirect, 1, 'an empty list executes nothing')
  pass.drawIndirect({}, 0)
  pass.draw(3)
  assert.deepEqual(
    [work.calls, work.indirect, work.vertices],
    [1, 2, 3],
    'an indirect draw beside it, then a direct one of three vertices',
  )
})
