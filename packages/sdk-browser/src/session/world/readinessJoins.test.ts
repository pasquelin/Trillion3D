// A model joining a session holds the waits that read what the session reflects: the world's
// settling (`settledOf`) and the wait for its image (`drawableOf`) last until the join is through.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawableOf, settledOf } from './readiness.ts'

type Parts = Parameters<typeof settledOf>[0]
type Reopens = Parameters<typeof settledOf>[1]

/** A world's runtime parts holding `session`, a model joining it, the join cleared once through as
 *  `contents.ts` clears it; `join()` ends it. */
function joining(session: object) {
  // Its cuts refine nothing: no mesh's coarser levels on their way (`cuts.ts`, `through`).
  const cuts = { asked: 0, through: () => undefined }
  const contents: { joining?: Promise<void>; cuts: typeof cuts } = { cuts }
  let join!: () => void
  contents.joining = new Promise<void>((resolve) => (join = resolve)).finally(
    () => void (contents.joining = undefined),
  )
  const parts = {
    state: { explorer: session, disposed: false },
    resolves: { running: null },
    contents,
    inputs: { flying: () => undefined },
  } as unknown as Parts
  return { parts, join }
}

const reopens = {
  running: null,
  request: () => assert.fail('no opening asked'),
} as unknown as Reopens
const turns = async () => {
  for (let turn = 0; turn < 8; turn++) await new Promise((resolve) => setImmediate(resolve))
}

test('the world settles once a model joining its session is through', async () => {
  const world = joining({ frameWaits: async () => {} })
  let settled = false
  const wait = settledOf(world.parts, reopens).then(() => void (settled = true))
  await turns()
  assert.equal(settled, false, 'the join under way')
  world.join()
  await wait
})

test('the wait for the image lasts while a model joins, then hands the session its changes once', async () => {
  const session = { frameWaits: async () => {} }
  const world = joining(session)
  let applied = 0,
    answered = false
  const wait = drawableOf(world.parts, reopens, () => void applied++).then((held) => {
    answered = true
    return held
  })
  await turns()
  assert.deepEqual([answered, applied], [false, 0], 'the join under way')
  world.join()
  assert.equal(await wait, session)
  assert.equal(applied, 1)
})
