// The casters' candidates of a session that draws copies that fade run the copies' variant over its
// group, which binds the placements' records, once that variant is compiled (`encodeCasters`); the
// plain kernel and group until then, and in a session that draws none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeCasters } from './renderEncode.ts'

const plain = { label: 'plain candidates' },
  variant = { label: 'candidates of copies' },
  closing = { label: 'closing' }
const cand = { label: 'group of the plain candidates' },
  candCopies = { label: 'group of the candidates of copies' },
  done = { label: 'group of the closing' }

/** The pipeline and the group 0 the candidates ran with, the copies' variant absent, compiling or
 *  ready. */
function candidatesRan(copies: 'none' | 'compiling' | 'ready') {
  const set: unknown[] = []
  const pass = {
    setPipeline: (pipeline: unknown) => set.push(pipeline),
    setBindGroup: (index: number, group: unknown) => void (index === 0 && set.push(group)),
    dispatchWorkgroupsIndirect: () => {},
    dispatchWorkgroups: () => {},
  }
  const prepared = { ready: copies === 'ready', get: () => variant }
  const lists = {
    cand,
    done,
    candCopies:
      copies === 'none'
        ? undefined
        : { pipe: { prepared: { start: () => prepared } }, group: candCopies },
  }
  const ctx = { candidates: { pipeline: plain } }
  encodeCasters(
    pass as never,
    ctx as never,
    lists as never,
    {} as never,
    { args: {} } as never,
    { pipeline: closing } as never,
  )
  assert.deepEqual(set.slice(2), [closing, done], 'the closing kernel over its group')
  return set.slice(0, 2)
}

test('the candidates of copies run over their group once compiled, the plain ones meanwhile and in a session of none', () => {
  assert.deepEqual(candidatesRan('none'), [plain, cand])
  assert.deepEqual(candidatesRan('compiling'), [plain, cand])
  const [pipeline, group] = candidatesRan('ready')
  assert.equal(pipeline, variant)
  assert.equal(group, candCopies)
})
