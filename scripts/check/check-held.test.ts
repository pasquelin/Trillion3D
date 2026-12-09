import test from 'node:test'
import assert from 'node:assert/strict'
import { heldVerdict, heldWritesIn } from './check-held.ts'
import { plantedProgram } from './ts-projects.fixture.ts'

// Each module state a line names ending `// held` must be reported, with its kind, and no other:
// a binding, a record and a list a function writes an object to, a table it fills with one; never
// a number, a record `frameRecord` puts back nor a part it holds, a weak table, a table of numbers;
// a write through a local made of module state is a write to it.
const planted = `import { frameRecord } from './frame/frameRecord.ts'
let session: object | undefined // held binding
let count = 0
const record = { view: undefined as object | undefined } // held record
const kept = frameRecord({ view: undefined as object | undefined })
const part = { view: undefined as object | undefined }
export const parent = frameRecord({ colorAttachments: [part] })
const list: object[] = [] // held record
const table = new Map<string, object>() // held table
const weak = new WeakMap<object, object>()
const numbers = new Map<string, number>()
const aliased = { view: undefined as object | undefined } // held record
export function frame(made: object) {
  session = made
  count = 3
  record.view = made
  kept.view = made
  part.view = made
  list.push(made)
  table.set('a', made)
  weak.set(made, made)
  numbers.set('a', count)
  const through = count ? aliased : record
  through.view = made
}
`
const FILE = 'packages/sdk-browser/src/planted-held.ts'

/** What the check reports of `source`, planted among the engine's sources: `name kind`. */
function reported(source: string) {
  return [...heldWritesIn(plantedProgram('tsconfig.browser.json', FILE, source)).values()]
    .filter((write) => write.key.startsWith(`${FILE}:`))
    .map((write) => `${write.key.slice(FILE.length + 1)} ${write.kind}`)
    .sort()
}

/** The `name kind` of each line of `source` that ends `// held kind`. */
const marked = (source: string) =>
  source
    .split('\n')
    .flatMap((line) => {
      const held = /(?:let|const) (\w+).*\/\/ held (\w+)$/.exec(line)
      return held ? [`${held[1]} ${held[2]}`] : []
    })
    .sort()

test('every module state a function writes an object to is reported by name and kind, and nothing else', () => {
  assert.deepEqual(reported(planted), marked(planted))
})

// A module table the maths' fillers fill (`entryOf`, `appendTo`) is written as one its own `set`
// fills: reported when what it holds can keep an object, never a weak table nor one of numbers.
const filled = `import { appendTo, entryOf } from '../../math/src/sequence/counts.ts'
const made = new Map<boolean, object>() // held table
const lists = new Map<string, object[]>() // held table
const weakMade = new WeakMap<object, object>()
const counts = new Map<string, number>()
const one = () => ({}),
  zero = () => 0
export function ask(key: boolean, item: object) {
  entryOf(made, key, one)
  appendTo(lists, 'a', item)
  entryOf(weakMade, item, one)
  entryOf(counts, 'a', zero)
}
`

test("a module table the maths' fillers fill is reported as one its own set fills", () => {
  assert.deepEqual(reported(filled), marked(filled))
})

// A table a module state holds is filled as the state is: one read from a table by its key
// (`map.get(key)!.add`), one a module object holds (`state.byKey.set`), a list of its own class, a
// table written through a local; a value of a type
// parameter, `this` too, can name an object; never a weak table's value — it lives by its key —, a
// table `frameRecord` empties at every close, nor what a record copies by a spread or a call it is
// handed makes.
const nested = `import { frameRecord } from './frame/frameRecord.ts'
const sets = new Map<string, Set<object>>() // held record
const state = { byKey: new Map<string, object>() } // held record
const generic = new Set<unknown>() // held table
const lives = new Set<Live>() // held table
const weakSets = new WeakMap<object, Set<object>>()
const passes = frameRecord(new Map<string, object>())
class Ring {
  push(item: object) {
    return item
  }
}
const ring = new Ring() // held record
const cache = new Map<string, object>() // held table
const copied = { view: undefined as object | undefined } // held record
const handed = { view: undefined as object | undefined } // held record
const make = (from: object) => ({ ...from })
export const copy = frameRecord({ ...copied, made: make(handed) })
export class Live {
  live() {
    lives.add(this)
  }
}
export function frame<T>(made: object, value: T) {
  sets.get('a')!.add(made)
  state.byKey.set('a', made)
  generic.add(value)
  weakSets.get(made)!.add(made)
  passes.set('a', made)
  ring.push(made)
  const local = cache
  local.set('a', made)
  copied.view = made
  handed.view = made
}
`

test("a table a module state holds, a type parameter's value, a record's copies: reported as they keep", () => {
  assert.deepEqual(reported(nested), marked(nested))
})

test('a write the baseline names passes, one it does not fails, and a name nothing writes is stale', () => {
  const writes = [
    { key: 'a.ts:one', kind: 'binding' as const, at: 'a.ts:3' },
    { key: 'a.ts:two', kind: 'table' as const, at: 'a.ts:9' },
  ]
  const { unnamed, stale } = heldVerdict(writes, { 'a.ts:one': 'device-wide', 'a.ts:gone': 'old' })
  assert.deepEqual([unnamed.map((write) => write.key), stale], [['a.ts:two'], ['a.ts:gone']])
})

// What a factory called at a module's top keeps in its own scope lives as long as the page: the
// closures it returns writing an object there are reported under the module state the call made —
// never what they keep weakly, by a weak table or by a `frameRecord` it makes, nor numbers; a table
// a record holds is no part its rest clears.
const made = `import { frameRecord } from './frame/frameRecord.ts'
function remembering() {
  let last: object | undefined
  return (seen: object) => {
    last = seen
    return last
  }
}
function counting() {
  let count = 0
  return () => ++count
}
function weakly() {
  const seen = new WeakMap<object, object>()
  const refs: WeakRef<object>[] = []
  return (seen2: object) => {
    seen.set(seen2, seen2)
    refs.push(new WeakRef(seen2))
  }
}
function recorded() {
  const pass = frameRecord({ view: undefined as object | undefined })
  return (view: object) => {
    pass.view = view
  }
}
function tabled() {
  const cache = new Map<string, object>()
  frameRecord({ cache: cache, view: undefined as object | undefined })
  return (seen: object) => {
    cache.set('a', seen)
  }
}
export const remember = remembering() // held binding
export const count = counting()
export const weak = weakly()
export const record = recorded()
export const table = tabled() // held record
function shortly() {
  const view = { at: undefined as object | undefined }
  frameRecord({ view })
  return (seen: object) => {
    view.at = seen
  }
}
export const short = shortly()
`

test('a factory a module calls keeps its writes as the module state it made', () => {
  assert.deepEqual(reported(made), marked(made))
})

// A value that holds numbers alone — a typed array, an array buffer — keeps no object of a session
// as a binding's or a record part's own value, a scratch the next write replaces: a binding made
// one again, a record's part, one part of a tuple pass, and so do a list, a tuple and a table whose
// type holds no object either. Put into a list or a table — pushed, set, written at an index —, one
// more each time a session puts one there, it is reported as any object, and so is a binding made
// a list of them; a record of numbers is reported — a richer value may stand in for its type —, the
// same binding holding objects too, and a type an engine source declares by a typed array's name,
// which the language's own is not.
const numeric = `let words = new Uint32Array(0)
let bytes: ArrayBuffer | undefined
const scratch = { pairs: new Int32Array(4), count: 0 }
const pair: [Float32Array, Float32Array] = [new Float32Array(1), new Float32Array(1)]
const views: Float32Array<ArrayBuffer>[] = [] // held record
const boxes = new Map<number, Float64Array>() // held table
const elements: Float32Array[] = [] // held record
let rows: Float32Array[] = [] // held binding
let names: readonly string[] = []
let pairs: [number, number][] = []
const lists = new Map<string, readonly number[]>()
let record = { at: 0 } // held binding
const objects: object[] = [] // held record
export function frame(made: object, size: number) {
  words = new Uint32Array(size)
  bytes = new ArrayBuffer(size)
  scratch.pairs = new Int32Array(size)
  pair[1] = new Float32Array(size)
  views.push(new Float32Array(size))
  boxes.set(size, new Float64Array(6))
  elements[size] = new Float32Array(size)
  rows = [new Float32Array(size)]
  names = Object.keys(made)
  pairs = [[size, size]]
  lists.set('a', [size])
  record = { at: size }
  objects.push(made)
}
`
/** `numeric` with its words a list of objects: the same binding, written an object. */
const wordsOfObjects = numeric
  .replace('let words = new Uint32Array(0)', 'let words: object[] = [] // held binding')
  .replace('words = new Uint32Array(size)', 'words = [made]')
const ownClass = `class Float32Array {
  held: object | undefined = undefined
}
let shadowed = new Float32Array() // held binding
export function frame() {
  shadowed = new Float32Array()
}
`

test("a typed array or its buffer as a binding's or a part's own value, a list or a table of no object keep nothing; typed arrays put into a list or a table, a record, the same binding of objects and an engine's type by that name do", () => {
  assert.deepEqual(reported(numeric), marked(numeric))
  assert.deepEqual(reported(wordsOfObjects), marked(wordsOfObjects))
  assert.ok(marked(wordsOfObjects).includes('words binding'))
  assert.deepEqual(reported(ownClass), marked(ownClass))
})
