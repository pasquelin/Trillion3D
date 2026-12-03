import test from 'node:test'
import assert from 'node:assert/strict'
import { trimmed } from './trimmed.ts'

test('a file alone in a larger buffer leaves in one of its size, the bytes before or after it left behind', () => {
  const roomy = new Uint8Array(new ArrayBuffer(64), 0, 3)
  roomy.set([1, 2, 3])
  const inner = new Uint8Array(new ArrayBuffer(64), 8, 2)
  inner.set([4, 5])
  const exact = new Uint8Array([6])
  const shared = new ArrayBuffer(16)
  const [a, b] = [new Uint8Array(shared, 0, 4), new Uint8Array(shared, 4, 4)]
  const out = trimmed(
    new Map([
      ['roomy', roomy],
      ['inner', inner],
      ['exact', exact],
      ['a', a],
      ['b', b],
    ]),
  )
  assert.deepEqual([...(out.get('roomy') ?? [])], [1, 2, 3])
  assert.equal(out.get('roomy')?.buffer.byteLength, 3)
  assert.equal(roomy.buffer.byteLength, 0, 'moved, not copied: the room it held is let go')
  assert.deepEqual([...(out.get('inner') ?? [])], [4, 5])
  assert.equal(out.get('inner')?.buffer.byteLength, 2)
  assert.equal(out.get('exact'), exact, 'a file its buffer fits is kept as it is')
  assert.equal(out.get('a'), a, 'files sharing one buffer keep it')
  assert.equal(out.get('b'), b)
})
