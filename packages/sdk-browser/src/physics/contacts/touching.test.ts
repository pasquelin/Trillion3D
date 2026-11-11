// The pairs a session keeps open for its end (`Touching`) cost nothing to a world whose bodies no
// handler listens to: no pair listed, no event built; a listening body's pairs open and close with
// its events, and are told `leave` once when the session ends (`leaveAll`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { EVENT, EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Bodied } from '../bodies/bodied.ts'
import { emitContacts, leaveAll, type Touching } from './contacts.ts'

/** A body in slot `id`, its handlers counted. */
function bodyOf(id: number) {
  const heard: string[] = []
  const physics = new ObjectPhysics('dynamic')
  return { id, physics, heard, mesh: { physics } as unknown as Bodied }
}

/** `records` — kind, two engine ids — as a tick's event words. */
function words(...records: [number, number, number][]) {
  const out = new Uint32Array(records.length * EVENT_WORDS)
  records.forEach((record, r) => out.set(record, r * EVENT_WORDS))
  return out
}

test('no body listens: no pair listed, whatever the events', () => {
  const [a, b] = [bodyOf(1), bodyOf(2)]
  const touching: Touching = new Map()
  const meshOf = (id: number) => (id === 1 ? a.mesh : id === 2 ? b.mesh : null)
  const parts = { meshOf, objectOf: () => null, touching }
  for (let n = 0; n < 100; n++) {
    emitContacts(words([EVENT.begin, 1, 2]), 0, 1, parts)
    emitContacts(words([EVENT.end, 1, 2]), 0, 1, parts)
  }
  emitContacts(words([EVENT.begin, 1, 2]), 0, 1, parts)
  assert.equal(touching.size, 0)
})

test('a listening body’s pairs open and close with its events, each told leave once at the end', () => {
  const [a, b, c] = [bodyOf(1), bodyOf(2), bodyOf(3)]
  a.physics.on('enter', () => a.heard.push('enter'))
  a.physics.on('leave', ({ other }) => a.heard.push(`leave ${String(other)}`))
  const touching: Touching = new Map()
  const meshes = [null, a.mesh, b.mesh, c.mesh]
  const parts = { meshOf: (id: number) => meshes[id], objectOf: (id: number) => id, touching }
  emitContacts(words([EVENT.begin, 1, 2], [EVENT.begin, 3, 1]), 0, 2, parts as never)
  assert.deepEqual([...touching.get(a.mesh)!], [2, 3])
  assert.equal(touching.has(b.mesh), false, 'b listens to nothing')
  emitContacts(words([EVENT.end, 2, 1]), 0, 1, parts as never)
  assert.deepEqual([...touching.get(a.mesh)!], [3], 'closed by its leave')
  leaveAll(parts as never)
  leaveAll(parts as never)
  assert.deepEqual(a.heard, ['enter', 'enter', 'leave 2', 'leave 3'])
  assert.equal(touching.size, 0)
})
