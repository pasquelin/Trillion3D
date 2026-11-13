// The pipelines of a text a session's programs are written into (`heldPipelines`): one made a key
// while what asked it holds it, every asker sharing it, made again once it was let go — never kept
// for the device's life, as the engine's own (`preparedPipelines`) are.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { heldPipelines } from './preparedPipelines.ts'

test('a pipeline held by its askers is shared while held, made again once let go', async () => {
  let made = 0
  const table = heldPipelines(
    (source: { code: string }) => ({ code: source.code, n: ++made }),
    ({ code }) => code,
  )
  const live = [table.of({ code: 'set 1' })]
  assert.equal(table.of({ code: 'set 1' }), live[0], 'one a text, every asker sharing it')
  assert.equal(made, 1)
  const gone = new WeakRef(live[0])
  live.length = 0
  assert.ok(await collectUntil(() => !gone.deref()), 'let go by every asker')
  assert.equal(table.of({ code: 'set 1' }).n, 2, 'made again')
})
