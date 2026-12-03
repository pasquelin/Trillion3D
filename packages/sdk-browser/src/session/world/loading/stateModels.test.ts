// A world's loading (`state.ts`): the models' count across the loads in flight together. The test
// names the mutant that turns it red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawing, seeded } from './state.fixture.ts'

test('the models’ count only moves forward while any load is in flight, ends equal, and starts again after', () => {
  // Mutant: the count sums the loads in flight alone — one that ends takes its bytes from both.
  const random = seeded(4)
  for (let run = 0; run < 200; run++) {
    const { loading } = drawing()
    loading.granted()
    const count = 1 + Math.floor(random() * 4)
    const loads = Array.from({ length: count }, () => ({
      hears: loading.started(),
      total: 10 + Math.floor(random() * 90),
      done: 0,
    }))
    let last = { completed: 0, total: 0 }
    while (loads.length) {
      const at = Math.floor(random() * loads.length),
        load = loads[at]
      if (load.done < load.total && random() < 0.7) {
        load.done = Math.min(load.total, load.done + 1 + Math.floor(random() * 30))
        load.hears.progress({ phase: 'bytes', completed: load.done, total: load.total })
      } else {
        if (loads.length === 1) {
          const { completed, total } = loading.read()
          if (load.done === load.total) assert.equal(completed, total, `run ${run}: ends equal`)
        }
        load.hears.ended()
        loads.splice(at, 1)
      }
      const { completed, total } = loading.read()
      if (!loads.length) break
      if (total === null) continue
      assert.ok(completed! >= last.completed && total >= last.total, `run ${run}: never back`)
      assert.ok(completed! <= total, `run ${run}: never past its total`)
      last = { completed: completed!, total }
    }
    const after = loading.started()
    after.progress({ phase: 'bytes', completed: 1, total: 4 })
    assert.deepEqual([loading.read().completed, loading.read().total], [1, 4], 'a new count')
  }
})
