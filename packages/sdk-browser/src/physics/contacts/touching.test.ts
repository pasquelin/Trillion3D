// The pairs a session keeps open for its end (`Touching`) cost nothing to a world whose bodies no
// handler listens to: no pair listed, no event built; a listening body's pairs open and close with
// its events, and are told `leave` once when the session ends (`leaveAll`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { EVENT, EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { reportThrown } from '../pageThrown.ts'
import { emitContacts, leaveAll, type Touching } from './contacts.ts'

/** A body in slot `id`, its handlers counted. */
function bodyOf(id: number) {
  const heard: string[] = []
  return { id, physics: new ObjectPhysics('dynamic'), heard }
}

/** `records` — kind, two engine ids — told through `parts` as a tick's events, then the step of
 *  each (all 0), as its result buffer holds them; the leaves queued told first. */
function tell(parts: Parameters<typeof emitContacts>[3], ...records: [number, number, number][]) {
  const out = new Uint32Array(records.length * (EVENT_WORDS + 1))
  records.forEach((record, r) => out.set(record, r * EVENT_WORDS))
  emitContacts(out, 0, records.length, parts, records.length * EVENT_WORDS, 0)
}

test('no body listens: no pair listed, whatever the events', () => {
  const [a, b] = [bodyOf(1), bodyOf(2)]
  const touching: Touching = new Map()
  const physicsOf = (id: number) => (id === 1 ? a.physics : id === 2 ? b.physics : null)
  const parts = {
    ...{ physicsOf, objectOf: () => null, partOf: () => null, struck: () => {} },
    ...{ touching, left: [] },
  }
  for (let n = 0; n < 100; n++) {
    tell(parts, [EVENT.begin, 1, 2])
    tell(parts, [EVENT.end, 1, 2])
  }
  tell(parts, [EVENT.begin, 1, 2])
  assert.equal(touching.size, 0)
})

test('a listening body’s pairs open and close with its events, each told leave once at the end', () => {
  const [a, b, c] = [bodyOf(1), bodyOf(2), bodyOf(3)]
  a.physics.on('enter', () => a.heard.push('enter'))
  a.physics.on('leave', ({ other }) => a.heard.push(`leave ${String(other)}`))
  const touching: Touching = new Map()
  const bodies = [null, a.physics, b.physics, c.physics]
  const parts = {
    ...{ physicsOf: (id: number) => bodies[id], objectOf: (id: number) => id },
    ...{ partOf: () => null, touching, left: [] },
  }
  tell(parts as never, [EVENT.begin, 1, 2], [EVENT.begin, 3, 1])
  assert.deepEqual([...touching.get(a.physics)!], [2, 3])
  assert.equal(touching.has(b.physics), false, 'b listens to nothing')
  tell(parts as never, [EVENT.end, 2, 1])
  assert.deepEqual([...touching.get(a.physics)!], [3], 'closed by its leave')
  leaveAll(parts as never, 0)
  leaveAll(parts as never, 0)
  assert.deepEqual(a.heard, ['enter', 'enter', 'leave 2', 'leave 3'])
  assert.equal(touching.size, 0)
})

test('a pair that passes through each other is told enter and leave, never contact; a touch is told contact; a blow goes to its ragdoll, no body', () => {
  const [a, b] = [bodyOf(1), bodyOf(2)]
  for (const name of ['enter', 'contact', 'leave'] as const)
    a.physics.on(name, () => a.heard.push(name))
  const struck: [number, unknown][] = []
  const reports: unknown[] = []
  const parts = {
    physicsOf: (id: number) => (id === 1 ? a.physics : id === 2 ? b.physics : null),
    objectOf: (id: number) => id,
    partOf: () => null,
    struck: (part: number, by: unknown, report: unknown) => {
      struck.push([part, by])
      reports.push(report)
    },
    touching: new Map(),
    left: [],
  }
  // Their channels overlap (or one is a sensor): the module's enter is an overlap.
  tell(parts as never, [EVENT.overlap, 1, 2], [EVENT.end, 1, 2])
  assert.deepEqual(a.heard, ['enter', 'leave'], 'passed through: no contact')
  tell(parts as never, [EVENT.begin, 1, 2])
  assert.deepEqual(a.heard.slice(2), ['enter', 'contact'], 'a real touch')
  tell(parts as never, [EVENT.struck, 1, 2])
  assert.deepEqual(struck, [[1, 2]], "the part's ragdoll told the blow and what struck")
  assert.deepEqual(reports, [reportThrown], "what the ragdoll's handlers throw is reported")
  assert.equal(a.heard.length, 4, 'no body hears a blow')
})

test('each event is told the step its record names, the leaves queued before them the tick’s', () => {
  const a = bodyOf(1)
  for (const name of ['enter', 'contact', 'leave'] as const)
    a.physics.on(name, ({ step }) => a.heard.push(`${name} ${step}`))
  const parts = {
    ...{ physicsOf: (id: number) => (id === 1 ? a.physics : null), objectOf: () => null },
    ...{ partOf: () => null, struck: () => {}, touching: new Map() },
    left: [{ physics: a.physics, other: null }],
  }
  // Two records, then their steps, 7 and 9; the tick left the world at 10.
  const words = new Uint32Array(2 * (EVENT_WORDS + 1))
  words.set([EVENT.begin, 1, 2])
  words.set([EVENT.end, 1, 2], EVENT_WORDS)
  words.set([7, 9], 2 * EVENT_WORDS)
  emitContacts(words, 0, 2, parts, 2 * EVENT_WORDS, 10)
  assert.deepEqual(a.heard, ['leave 10', 'enter 7', 'contact 7', 'leave 9'])
})
