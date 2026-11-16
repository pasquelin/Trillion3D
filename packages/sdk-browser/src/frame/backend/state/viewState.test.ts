// The states a stage keeps by view (`./viewState.ts`) and the values it publishes (`./viewPublished.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewPublished } from './viewPublished.ts'
import { disposeViewStates, viewState, viewStateBytes } from './viewState.ts'
import { releaseEveryView } from './view.ts'

test('a view state is released with its view and with no other', () => {
  const disposed: object[] = []
  const states = viewState<{ id: number }>((state) => disposed.push(state))
  const a: { viewKey?: object } = {},
    b: { viewKey?: object } = {}
  const mine = { id: 1 },
    theirs = { id: 2 }
  states.set(a, mine)
  states.set(b, theirs)
  assert.equal(states.get(a), mine)
  disposeViewStates(a)
  assert.deepEqual(disposed, [mine])
  assert.equal(states.get(a), undefined)
  assert.equal(states.get(b), theirs)
  assert.equal(states.release(b), true, 'it held one')
  assert.deepEqual(disposed, [mine, theirs])
  assert.equal(states.release(b), false, 'none left')
  disposeViewStates(b)
  assert.equal(disposed.length, 2)
})

test("a module's stop releases the state of every view of a session: the drawn one, the main one and those beside it", () => {
  const states = viewState<{ id: number }>(() => {})
  const drawn = {},
    main = { gpu: {} },
    beside = { gpu: {} }
  const rt = {
    gpu: drawn,
    views: { main, active: undefined, persistent: [beside] },
  } as unknown as Parameters<typeof releaseEveryView>[0]
  for (const gpu of [drawn, main.gpu, beside.gpu]) states.set(gpu, { id: 1 })
  assert.equal(releaseEveryView(rt, states.release), true)
  for (const gpu of [drawn, main.gpu, beside.gpu]) assert.equal(states.get(gpu), undefined)
  assert.equal(releaseEveryView(rt, states.release), false, 'nothing left')
})

// The main view drawn: the runtime's share of the GPU group is its own (`viewGpu`), released once.
test("a module's stop releases the view drawn once, the main one or one beside it", () => {
  const released: object[] = []
  const release = (gpu: object) => (released.push(gpu), false)
  const drawn = {},
    main = { gpu: {} },
    beside = { gpu: {} }
  const views = { main, active: main as object, persistent: [beside] }
  const rt = { gpu: drawn, views } as unknown as Parameters<typeof releaseEveryView>[0]
  releaseEveryView(rt, release)
  assert.deepEqual(released, [drawn, beside.gpu], 'the main view by the runtime’s share alone')
  released.length = 0
  views.active = beside
  releaseEveryView(rt, release)
  assert.deepEqual(released, [drawn, main.gpu], 'the view beside by the runtime’s share alone')
})

test("a published value is the view's own and goes with undefined", () => {
  const published = viewPublished<{ id: number }>()
  const a: { viewKey?: object } = {},
    b: { viewKey?: object } = {}
  const value = { id: 1 }
  published.publish(a, value)
  assert.equal(published.of(a), value)
  assert.equal(published.of(b), undefined)
  published.publish(a, undefined)
  assert.equal(published.of(a), undefined)
})

test("a view's bytes count the states of the stages that hold some, and give no view a key", () => {
  const counted = viewState<{ bytes: number }>(
    () => {},
    (state) => state.bytes,
  )
  // A stage that holds no target counts nothing.
  const uncounted = viewState<{ bytes: number }>(() => {})
  const a: { viewKey?: object } = {},
    b: { viewKey?: object } = {}
  assert.equal(viewStateBytes(a), 0)
  assert.equal(a.viewKey, undefined, 'read without a key made')
  counted.set(a, { bytes: 4096 })
  uncounted.set(a, { bytes: 1 << 20 })
  counted.set(b, { bytes: 64 })
  assert.equal(viewStateBytes(a), 4096)
  assert.equal(viewStateBytes(b), 64)
  counted.release(a)
  assert.equal(viewStateBytes(a), 0, 'released, none held')
  disposeViewStates(b)
})
