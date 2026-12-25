import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from './object3d.ts'
import type { SceneLink } from './sceneLink.ts'

/** Calls `left` as it leaves its world. */
class Leaving extends Object3D {
  left = () => {}
  protected override linked(inWorld: boolean) {
    if (!inWorld) this.left()
  }
}

/** The orders children leave in, each as the ranks of `count` children. */
const ORDERS: Record<string, (count: number) => number[]> = {
  'first added first': (count) => Array.from({ length: count }, (_, i) => i),
  'last added first': (count) => Array.from({ length: count }, (_, i) => count - 1 - i),
  // 7 shares no factor with the counts used here: each rank once, all over the list.
  scattered: (count) => Array.from({ length: count }, (_, i) => (i * 7 + 3) % count),
}

/** A parent and its children, named by their rank. */
function family(count: number) {
  const parent = new Object3D()
  const children = Array.from({ length: count }, (_, i) => {
    const child = new Leaving()
    child.name = `${i}`
    return child
  })
  for (const child of children) parent.add(child)
  return { parent, children }
}

/** `gone` taken off in one call, as a page writes it. */
const removeAll = (parent: Object3D, gone: Object3D[]) =>
  // eslint-disable-next-line no-restricted-syntax -- the call under test, of 2,000 children at most
  parent.remove(...gone)

const names = (parent: Object3D) => parent.children.map(({ name }) => name)

/** Entries of `parent`'s list its own code reads while `run` runs; those `splice` moves are not. */
function entriesRead(parent: Object3D, run: () => void) {
  const holder = parent as unknown as { childNodes: Object3D[] }
  const list = holder.childNodes
  let reads = 0
  holder.childNodes = new Proxy(list, {
    get(target, key) {
      if (key === 'splice') return target.splice.bind(target)
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++
      return Reflect.get(target, key)
    },
  })
  run()
  holder.childNodes = list
  return reads
}

test('the list entries read as children leave in one call grow as their number', () => {
  for (const [order, ranks] of Object.entries(ORDERS))
    for (const count of [500, 1000, 2000]) {
      const { parent, children } = family(count)
      const gone = ranks(count).map((rank) => children[rank])
      const reads = entriesRead(parent, () => removeAll(parent, gone))
      assert.ok(reads <= 3 * count, `${order}: ${reads} entries read for ${count} children`)
      assert.deepEqual(names(parent), [])
    }
})

test('children at the end of a long list leave in one call without a read of the whole list', () => {
  const { parent, children } = family(2000)
  const reads = entriesRead(parent, () => parent.remove(children[1997], children[1999]))
  assert.ok(reads <= 6, `${reads} entries read`)
  assert.equal(parent.children.length, 1998)
  assert.equal(parent.children[1997], children[1998])
})

test('children taken off one call each, in the order of the list, are found at once', () => {
  for (const order of ['first added first', 'last added first']) {
    const { parent, children } = family(1000)
    // Two stay ahead: the children that leave need not start the list.
    const gone = ORDERS[order](998).map((rank) => children[rank + 2])
    const reads = entriesRead(parent, () => gone.forEach((child) => parent.remove(child)))
    // The first of them alone is searched from the end.
    assert.ok(reads <= 3 * 1000, `${order}: ${reads} entries read`)
    assert.deepEqual(names(parent), ['0', '1'])
  }
})

test('the children that stay keep their order, whichever leave and however', () => {
  for (const ranks of Object.values(ORDERS))
    for (const together of [true, false]) {
      const { parent, children } = family(60)
      const gone = ranks(60).filter((rank) => rank % 3 !== 1)
      const leaving = gone.map((rank) => children[rank])
      if (together) removeAll(parent, leaving)
      else leaving.forEach((child) => parent.remove(child))
      const stay = children.filter((_, rank) => rank % 3 === 1)
      assert.deepEqual(
        names(parent),
        stay.map(({ name }) => name),
      )
      assert.ok(leaving.every((child) => child.parent === null))
      assert.ok(stay.every((child) => child.parent === parent))
    }
})

/** A family in a world, whose `events` say who left and each structure told, in order. */
function worldFamily(count: number) {
  const { parent, children } = family(count)
  const events: string[] = []
  const world = { structure: () => events.push('structure') } as unknown as SceneLink
  parent._link = world
  for (const child of children) {
    child._link = world
    child.left = () => events.push(child.name)
  }
  return { parent, children, events }
}

test('one call tells each child in the order named, then the world once', () => {
  const { parent, children, events } = worldFamily(4)
  parent.remove(children[2], new Object3D(), children[0], children[2], children[3])
  assert.deepEqual(events, ['2', '0', '3', 'structure'])
  assert.deepEqual(names(parent), ['1'])
})

test('a child told it leaves reads the list as it stands, and may change it', () => {
  const { parent, children } = worldFamily(8)
  const other = new Object3D()
  const seen: string[][] = []
  children[0].left = () => seen.push(names(parent))
  // Back at the end, though the call has more children to take.
  children[2].left = () => void parent.add(children[0])
  children[4].left = () => {
    parent.remove(children[1], children[7])
    seen.push(names(parent))
    other.add(children[5], children[2])
    other.remove(children[2], children[5])
  }
  children[6].left = () => seen.push(names(parent))
  parent.remove(children[0], children[2], children[4], children[5], children[6])
  assert.deepEqual(seen, [
    ['1', '2', '3', '4', '5', '6', '7'],
    ['3', '5', '6', '0'],
    ['3', '0'],
  ])
  assert.deepEqual(names(parent), ['3', '0'])
  assert.deepEqual(names(other), [])
  assert.equal(children[0].parent, parent)
})

test('a parent destroyed as its children leave ends those it still holds, not those gone', () => {
  const { parent, children } = worldFamily(4)
  children[1].left = () => {
    children[1].left = () => {}
    parent.destroy()
  }
  assert.throws(() => parent.remove(children[0], children[1], children[2]), /destroyed/)
  assert.deepEqual(
    children.map(({ _alive }) => _alive),
    [true, true, false, false],
  )
})

test('a call refused part way leaves the list without the children gone', () => {
  const { parent, children, events } = worldFamily(4)
  const dead = new Object3D()
  dead.destroy()
  assert.throws(() => parent.remove(children[0], children[2], dead, children[3]), /destroyed/)
  assert.deepEqual(names(parent), ['1', '3'])
  assert.deepEqual(events, ['0', '2', 'structure'])
  parent.remove(children[1])
  assert.deepEqual(names(parent), ['3'])
})
