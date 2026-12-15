import test from 'node:test'
import assert from 'node:assert/strict'
import { createListeners } from './listeners.ts'

test('a listener hears each emit until it leaves, and none after a clear', () => {
  const listeners = createListeners<[string]>()
  const heard: string[] = []
  const leave = listeners.subscribe((word) => heard.push(`a${word}`))
  listeners.subscribe((word) => heard.push(`b${word}`))
  listeners.emit('1')
  leave()
  listeners.emit('2')
  listeners.clear()
  listeners.emit('3')
  assert.deepEqual(heard, ['a1', 'b1', 'b2'])
})

test('a listener that leaves while it is told does not skip the next one', () => {
  const listeners = createListeners()
  const heard: string[] = []
  const leave = listeners.subscribe(() => {
    heard.push('first')
    leave()
  })
  listeners.subscribe(() => heard.push('second'))
  listeners.emit()
  listeners.emit()
  assert.deepEqual(heard, ['first', 'second', 'second'])
})

test('with several listeners, one added while told waits for the next emit and one that left is still told', () => {
  const listeners = createListeners()
  const heard: string[] = []
  const late = () => heard.push('late')
  const second = () => heard.push('second')
  listeners.subscribe(() => {
    heard.push('first')
    listeners.subscribe(late)
    listeners.unsubscribe(second)
  })
  listeners.subscribe(second)
  listeners.emit()
  assert.deepEqual(heard, ['first', 'second'])
  listeners.emit()
  assert.deepEqual(heard, ['first', 'second', 'first', 'late'])
})

test('a single listener is told in place: one it adds is told in the same emit', () => {
  const listeners = createListeners()
  const heard: string[] = []
  let added = false
  listeners.subscribe(() => {
    heard.push('only')
    if (!added) {
      added = true
      listeners.subscribe(() => heard.push('added'))
    }
  })
  listeners.emit()
  assert.deepEqual(heard, ['only', 'added'])
})

test('the list told is rebuilt when a listener comes or goes, and kept otherwise', () => {
  const listeners = createListeners<[number]>()
  const heard: string[] = []
  const a = (n: number) => heard.push(`a${n}`)
  const b = (n: number) => heard.push(`b${n}`)
  listeners.subscribe(a)
  const leave = listeners.subscribe(b)
  listeners.emit(1)
  listeners.subscribe(a)
  listeners.emit(2)
  leave()
  leave()
  listeners.emit(3)
  listeners.subscribe(b)
  listeners.emit(4)
  listeners.clear()
  listeners.emit(5)
  assert.deepEqual(heard, ['a1', 'b1', 'a2', 'b2', 'a3', 'a4', 'b4'])
  assert.equal(listeners.size, 0)
})

test('an error from a listener stops the emit and leaves the set intact; size and returns are plain', () => {
  const listeners = createListeners()
  const heard: string[] = []
  listeners.subscribe(() => {
    throw new Error('boom')
  })
  listeners.subscribe(() => heard.push('after'))
  assert.throws(() => listeners.emit(), /boom/)
  assert.deepEqual(heard, [])
  assert.equal(listeners.size, 2)
  assert.equal(
    listeners.unsubscribe(() => undefined),
    undefined,
  )
  assert.equal(listeners.clear(), undefined)
  assert.equal(listeners.subscribe(() => undefined)(), undefined)
})

test('an empty set tells nobody, and a pair told twice is the same pair', () => {
  const listeners = createListeners<[string]>()
  listeners.emit('x')
  const seen: string[] = []
  const f = (word: string) => seen.push(word)
  listeners.subscribe(f)
  listeners.subscribe(f)
  assert.equal(listeners.size, 1)
  listeners.emit('y')
  assert.deepEqual(seen, ['y'])
})

test('several listeners told again and again copy the set once, and again only when one comes or goes', () => {
  const set = createListeners()
  const first = () => {}
  set.subscribe(first)
  set.subscribe(() => {})
  const walk = Set.prototype[Symbol.iterator]
  let copies = 0
  Set.prototype[Symbol.iterator] = function (this: Set<unknown>) {
    copies++
    return walk.call(this)
  } as typeof walk
  try {
    for (let k = 0; k < 3; k++) set.emit()
    assert.equal(copies, 1)
    set.subscribe(first)
    set.unsubscribe(() => {})
    set.emit()
    assert.equal(copies, 1, 'nothing came nor went')
    set.subscribe(() => {})
    set.emit()
    assert.equal(copies, 2)
  } finally {
    Set.prototype[Symbol.iterator] = walk
  }
})

test('tell hands what a listener throws to the report, once, and tells the next all the same; emit lets it through', () => {
  const listeners = createListeners<[string]>()
  const thrown = new Error('the page’s own'),
    reported: unknown[] = [],
    heard: string[] = []
  listeners.subscribe(() => {
    throw thrown
  })
  listeners.subscribe((word) => heard.push(word))
  listeners.tell((error) => void reported.push(error), 'x')
  assert.deepEqual([reported, heard], [[thrown], ['x']])
  assert.throws(
    () => listeners.emit('y'),
    (error) => error === thrown,
  )
  assert.deepEqual(heard, ['x'], 'emit stops at the throw')
})

test('tell walks the listeners as they were when it began, one alone too: one that leaves and comes back in its own call is told once, one it adds waits for the next', () => {
  const listeners = createListeners()
  const unheard = (error: unknown) => assert.fail(`nothing thrown: ${String(error)}`)
  let told = 0,
    late = 0
  const added = () => void late++
  const again = () => {
    // Bounded: a walk of the live set meets it again at its end, again and again.
    if (++told > 3) return
    listeners.unsubscribe(again)
    listeners.subscribe(again)
    listeners.subscribe(added)
  }
  listeners.subscribe(again)
  listeners.tell(unheard)
  assert.deepEqual([told, late], [1, 0])
  listeners.tell(unheard)
  assert.deepEqual([told, late], [2, 1])
})

test('a method handed on unbound does not compile', () => {
  const set = createListeners()
  // @ts-expect-error `this` is the set: `() => set.emit()` instead.
  const handed: (this: void) => void = set.emit
  assert.throws(() => handed(), TypeError)
})

test('notify tells each listener with no arguments as they were when it began, one alone too, and lets a throw through', () => {
  const listeners = createListeners()
  const heard: string[] = []
  const late = () => heard.push('late')
  const leave = listeners.subscribe(() => {
    heard.push('only')
    listeners.subscribe(late)
    leave()
  })
  listeners.notify()
  assert.deepEqual(heard, ['only'], 'one added waits, one that left was told')
  listeners.notify()
  assert.deepEqual(heard, ['only', 'late'])
  listeners.clear()
  listeners.notify()
  listeners.subscribe(() => {
    throw new Error('boom')
  })
  assert.throws(() => listeners.notify(), /boom/)
  // @ts-expect-error listeners that take arguments are told by `emit`.
  createListeners<[string]>().notify()
})
