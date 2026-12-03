// What an `ObjectPhysics` asks of its host: writes, impulses, velocity reads and contact events.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ObjectPhysics, type ContactEvent, type PhysicsHost } from './objectPhysics.ts'

/** A host recording each request a body makes of it. */
function host() {
  const calls: unknown[][] = []
  const value = Object.fromEntries(
    [
      ...['rebuild', 'tune', 'velocity', 'impulse', 'wake', 'flagged'],
      ...['angularVelocity', 'force', 'torque'],
    ].map((name) => [name, (...args: unknown[]) => calls.push([name, ...args])]),
  ) as unknown as PhysicsHost
  return { calls, value }
}
const touch: ContactEvent = { other: null, impulse: 3, point: { x: 1, y: 2, z: 3 }, step: 0 }
/** Where a handler's throw goes in a test that throws none. */
const unheard = (error: unknown) => assert.fail(`nothing thrown: ${String(error)}`)

test('a write asks the attached simulation to rebuild or tune the body; detached, it is only kept', () => {
  const detached = new ObjectPhysics('dynamic')
  detached.mass = 3
  detached.gravityScale = 2
  detached.friction = 0.4
  detached.restitution = 0.8
  detached.applyImpulse(1, 2, 3)
  detached.applyImpulse({ x: 1, y: 2, z: 3 })
  detached.wake()
  detached.velocity.set(1, 2, 3)
  assert.deepEqual(
    [detached.mass, detached.gravityScale, detached.friction, detached.restitution],
    [3, 2, 0.4, 0.8],
  )
  const body = new ObjectPhysics('dynamic'),
    { calls, value } = host()
  body._host = value
  body.mass = 12
  body.gravityScale = 0
  body.friction = 0
  body.restitution = 1
  body.mass = undefined
  assert.deepEqual(
    [body.mass, body.gravityScale, body.friction, body.restitution],
    [undefined, 0, 0, 1],
  )
  assert.deepEqual(calls, [
    ['rebuild', body],
    ['tune', body],
    ['tune', body],
    ['tune', body],
    ['rebuild', body],
  ])
})

test('an impulse reaches the simulation as three numbers, given so or as a vector; a wake too', () => {
  const body = new ObjectPhysics('dynamic'),
    { calls, value } = host()
  body._host = value
  body.applyImpulse(4)
  body.applyImpulse(1, 2, 3)
  body.applyImpulse({ x: -3, y: 5, z: 7 })
  body.wake()
  assert.deepEqual(calls, [
    ['impulse', body, 4, 0, 0],
    ['impulse', body, 1, 2, 3],
    ['impulse', body, -3, 5, 7],
    ['wake', body],
  ])
  calls.length = 0
  body.velocity.set(2, 3, 4)
  assert.ok(calls.length > 0)
  assert.ok(calls.every(([name, of]) => name === 'velocity' && of === body))
})

test('a force, a torque and a written spin reach the host; detached, they reach nothing', () => {
  const body = new ObjectPhysics('dynamic'),
    { calls, value } = host()
  body._host = value
  const [force, point, torque] = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 2, z: 0 },
    { x: 0, y: 3, z: 0 },
  ]
  body.applyForce(force)
  body.applyForce(force, point)
  body.applyTorque(torque)
  assert.deepEqual(calls, [
    ['force', body, force, null],
    ['force', body, force, point],
    ['torque', body, torque],
  ])
  calls.length = 0
  body.angularVelocity.set(0, 2, 0)
  assert.ok(calls.length > 0)
  assert.ok(calls.every(([name, of]) => name === 'angularVelocity' && of === body))
  const detached = new ObjectPhysics('dynamic')
  detached.applyForce(force, point)
  detached.applyTorque(torque)
  detached.angularVelocity.set(1, 2, 3)
  assert.deepEqual([...detached.angularVelocity.elements], [1, 2, 3], 'kept')
})

test('a push or a velocity not finite is refused by name before it reaches the host', () => {
  const body = new ObjectPhysics('dynamic'),
    { calls, value } = host()
  body._host = value
  const at = { x: 0, y: 0, z: 0 }
  const refused = (push: () => unknown, field: string) =>
    assert.throws(push, (error: unknown) => {
      assert.ok(error instanceof RangeError)
      assert.match(error.message, new RegExp(`^A body's ${field} is three finite numbers`))
      return true
    })
  refused(() => body.applyImpulse(0, Number.NaN, 0), 'impulse')
  refused(() => body.applyImpulse({ x: Infinity, y: 0, z: 0 }), 'impulse')
  refused(() => body.applyForce({ x: 0, y: 0, z: Number.NaN }), 'force')
  refused(() => body.applyForce(at, { x: 0, y: -Infinity, z: 0 }), 'force point')
  refused(() => body.applyTorque({ x: Number.NaN, y: 0, z: 0 }), 'torque')
  refused(() => body.angularVelocity.set(0, Number.NaN, 0), 'angularVelocity')
  refused(() => (body.velocity.z = Infinity), 'velocity')
  assert.deepEqual(calls, [], 'the simulation is handed none of them')
  // Detached, refused all the same: the page learns of it where it wrote it.
  refused(() => new ObjectPhysics('dynamic').applyTorque({ x: 0, y: Infinity, z: 0 }), 'torque')
})

test('the spin is read beside the velocity from the last step of its slot: its last three numbers', () => {
  const body = new ObjectPhysics('dynamic'),
    { value } = host()
  const state = {
    asleep: new Uint8Array(1),
    stamp: new Uint32Array([1]),
    velocity: new Float32Array([1, 2, 3, 4, 5, 6]),
  }
  body._attach(value, 0, state)
  assert.deepEqual([...body.angularVelocity.elements], [0, 0, 0], 'no step since it was attached')
  state.stamp[0]++
  assert.deepEqual([...body.angularVelocity.elements], [4, 5, 6])
  assert.deepEqual([...body.velocity.elements], [1, 2, 3])
  state.velocity.set([7, 8, 9], 3)
  state.stamp[0]++
  body._detach()
  assert.deepEqual([...body.angularVelocity.elements], [7, 8, 9], 'the last step, read on leaving')
})

test('the velocity is read from the last step that wrote the slot; detached, the last read is kept', () => {
  const body = new ObjectPhysics('dynamic'),
    { value, calls } = host()
  const state = {
    asleep: new Uint8Array([0, 1]),
    stamp: new Uint32Array([1, 5]),
    velocity: new Float32Array([91, 92, 93, 94, 95, 96, 1, 2, 3, 7, 8, 9]),
  }
  body._attach(value, 1, state)
  assert.deepEqual([body._host, body._state, body._index], [value, state, 1])
  assert.equal(body.asleep, true)
  assert.deepEqual([...body.velocity.elements], [0, 0, 0], 'no step since it was attached')
  state.stamp[1]++
  assert.deepEqual([...body.velocity.elements], [1, 2, 3], 'the linear velocity of its slot')
  state.velocity.set([11, 12, 13], 6)
  assert.deepEqual([...body.velocity.elements], [1, 2, 3], 'no step since it was read')
  assert.equal(calls.length, 0, 'a read asks nothing of the simulation')
  state.stamp[1]++
  body._detach()
  assert.deepEqual([body._host, body._state, body._index], [null, null, -1])
  assert.deepEqual([...body.velocity.elements], [11, 12, 13], 'the last step, read on leaving')
  assert.equal(body.asleep, true)
  state.asleep[1] = 0
  state.velocity.fill(0)
  state.stamp[1]++
  assert.equal(body.asleep, true, 'what it left with')
  assert.deepEqual([...body.velocity.elements], [11, 12, 13])
  const other = new ObjectPhysics('static')
  assert.equal(other.asleep, false)
  state.asleep[0] = 2
  other._attach(value, 0, state)
  assert.equal(other.asleep, false, 'only 1 is asleep')
})

test('a handler set twice is one, and a remover called again takes no other off', () => {
  const body = new ObjectPhysics('dynamic'),
    hear = () => {}
  const off = body.on('contact', hear)
  body.on('contact', hear)
  off()
  assert.equal(body.listens, false, 'set twice, taken off once: none left')
  const offEnter = body.on('enter', () => {})
  off()
  assert.equal(body.listens, true, 'a remover called again leaves the others')
  offEnter()
  assert.equal(body.listens, false)
})

test('contact handlers hear their own event; the host hears the first and the last of them', () => {
  const body = new ObjectPhysics('dynamic'),
    { value, calls } = host()
  body._host = value
  const seen: unknown[] = []
  assert.equal(body.listens, false)
  body._emit('leave', touch, unheard)
  const offContact = body.on('contact', (event) => seen.push(['contact', event]))
  assert.deepEqual(calls, [['flagged', body]])
  const offEnter = body.on('enter', (event) => seen.push(['enter', event]))
  const offAgain = body.on('enter', (event) => seen.push(['again', event]))
  assert.equal(body.listens, true)
  assert.equal(calls.length, 1, 'already listened to')
  body._emit('contact', touch, unheard)
  body._emit('enter', touch, unheard)
  body._emit('leave', touch, unheard)
  assert.deepEqual(seen, [
    ['contact', touch],
    ['enter', touch],
    ['again', touch],
  ])
  offContact()
  offAgain()
  assert.equal(body.listens, true)
  assert.equal(calls.length, 1)
  body._emit('contact', touch, unheard)
  assert.equal(seen.length, 3)
  offEnter()
  assert.equal(body.listens, false)
  assert.deepEqual(calls, [
    ['flagged', body],
    ['flagged', body],
  ])
  const detached = new ObjectPhysics('dynamic')
  detached.on('contact', () => undefined)()
  assert.equal(detached.listens, false)
})

test('a contact handler that throws is handed to the report, once, and the body’s next handler hears the event all the same', () => {
  const body = new ObjectPhysics('dynamic')
  const thrown = new TypeError('the page’s own'),
    reported: unknown[] = [],
    seen: unknown[] = []
  body.on('leave', () => {
    throw thrown
  })
  body.on('leave', (event) => seen.push(event))
  body._emit('leave', touch, (error) => void reported.push(error))
  assert.deepEqual(reported, [thrown])
  assert.deepEqual(seen, [touch], 'the next handler told')
})

test('a contact handler that lets itself go and sets itself again in its own call hears that event once, and the next one once', () => {
  const body = new ObjectPhysics('dynamic')
  let heard = 0,
    off = () => {}
  const handler = () => {
    // Bounded: a walk of the live handlers meets it again at their end, again and again.
    if (++heard > 3) return
    off()
    off = body.on('enter', handler)
  }
  off = body.on('enter', handler)
  body._emit('enter', touch, unheard)
  assert.equal(heard, 1)
  body._emit('enter', touch, unheard)
  assert.equal(heard, 2)
  assert.equal(body.listens, true, 'still listening')
})

test('a contact handler told from a least impulse hears none lighter; none is made that no handler takes', () => {
  const body = new ObjectPhysics('dynamic')
  const heard: number[] = []
  const strike = (impulse: number) => body._emit('contact', { ...touch, impulse }, unheard)
  const off = body.on('contact', (event) => heard.push(event.impulse), { leastImpulse: 100 })
  assert.deepEqual(
    [body._contactLeast, body._hears('contact'), body._hears('enter')],
    [100, true, false],
  )
  strike(50)
  strike(150)
  assert.deepEqual(heard, [150], 'the lighter one unheard')
  const offAll = body.on('contact', () => {})
  assert.equal(body._contactLeast, 0, 'a handler asking none takes every contact')
  offAll()
  assert.equal(body._contactLeast, 100, 'and taken off, the least asked again')
  off()
  assert.deepEqual([body._contactLeast, body.listens], [0, false])
  assert.throws(() => body.on('contact', () => {}, { leastImpulse: -1 }), /leastImpulse/)
})
