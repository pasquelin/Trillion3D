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
  const parts = { meshOf, objectOf: () => null, partOf: () => null, struck: () => {}, touching }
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
  const parts = {
    meshOf: (id: number) => meshes[id],
    objectOf: (id: number) => id,
    partOf: () => null,
    touching,
  }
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

test('a pair that passes through each other is told enter and leave, never contact; a touch is told contact; a blow goes to its ragdoll, no body', () => {
  const [a, b] = [bodyOf(1), bodyOf(2)]
  for (const name of ['enter', 'contact', 'leave'] as const) a.physics.on(name, () => a.heard.push(name))
  const struck: [number, unknown][] = []
  const parts = {
    meshOf: (id: number) => (id === 1 ? a.mesh : id === 2 ? b.mesh : null),
    objectOf: (id: number) => id,
    partOf: () => null,
    struck: (part: number, by: unknown) => struck.push([part, by]),
    touching: new Map(),
  }
  // Their channels overlap (or one is a sensor): the module's enter is an overlap.
  emitContacts(words([EVENT.overlap, 1, 2], [EVENT.end, 1, 2]), 0, 2, parts as never)
  assert.deepEqual(a.heard, ['enter', 'leave'], 'passed through: no contact')
  emitContacts(words([EVENT.begin, 1, 2]), 0, 1, parts as never)
  assert.deepEqual(a.heard.slice(2), ['enter', 'contact'], 'a real touch')
  emitContacts(words([EVENT.struck, 1, 2]), 0, 1, parts as never)
  assert.deepEqual(struck, [[1, 2]], "the part's ragdoll told the blow and what struck")
  assert.equal(a.heard.length, 4, 'no body hears a blow')
})
