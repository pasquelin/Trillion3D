// The opening of a session on a slow network, watched (`../openWatch.ts`): the pages its queue reads
// and the bytes of its scene's files make it advance though no step is noted, and an opening that
// stands still is said once, by its own watch alone, never by its world's as well (#1702).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { stepUntil, turns } from '../../../../../tests/kit/turns.ts'
import { indexManifestPages } from '../../scene/manifestPageIndex.ts'
import { served } from '../../geometry/streaming/served.ts'
import type { PageQueue } from '../../geometry/streaming/types.ts'
import type { Engine, EngineContext } from '../engine/types.ts'
import { watchOpening } from '../openWatch.ts'
import type { Inputs } from '../prepare.ts'
import type { ExplorerSession } from '../session.ts'
import { sessionScene } from '../sessionScene.ts'
import { engineWorld } from './engineWorld.fixture.ts'

/** The seconds between two looks of a watch, in milliseconds. */
const LOOK_MS = 10_000

/** The console's warnings, and the watches' looks, led by the test. */
function led(t: TestContext) {
  const { mock } = t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  const warned = () => mock.calls.map((call) => String(call.arguments[0]))
  return { warned, look: () => t.mock.timers.tick(LOOK_MS) }
}

/** A world whose session opens and waits for its engine, which never comes: `context` is what that
 *  engine was handed, `urls` the pages of its scene. */
async function heldOpening(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let context: EngineContext | undefined,
    urls: string[] = []
  const engine = (given: EngineContext) => {
    context = given
    return { prepare: () => new Promise(() => {}), dispose() {} } as unknown as Engine
  }
  const { scene, said } = engineWorld(
    t,
    ({ metadata }) => {
      const { pages, geometryPages } = indexManifestPages(metadata)
      urls = [...pages, ...geometryPages].map(({ url }) => url)
    },
    undefined,
    { given: { engine } },
  )
  const watch = led(t)
  scene.add(object.mesh(geometry.box(1, 1, 1, 12, 12, 12), material.meshStandard()))
  await stepUntil(
    () => !!context,
    2000,
    async () => {
      t.mock.timers.tick(1)
      await turns(1)
    },
  )
  assert.ok(context, `its engine is asked: ${said.failed}`)
  return { ...watch, urls, context }
}

test('an opening whose pages alone land, one every 10 s, is not warned of', async (t) => {
  const { warned, look, urls, context } = await heldOpening(t)
  const LOOKS = 9
  assert.ok(urls.length > LOOKS, `${urls.length} pages`)
  const lands: (() => void)[] = []
  const { read } = served
  t.mock.method(served, 'read', async (...given: Parameters<typeof read>) => {
    await new Promise<void>((land) => lands.push(land))
    return read.apply(served, given)
  })
  void Promise.allSettled(urls.map((url) => context.readGeometryPage!(url)))
  await turns(5)
  for (let at = 0; at < LOOKS; at++) {
    look()
    lands.shift()?.()
    await turns(5)
  }
  assert.deepEqual(warned(), [])
})

test('an opening that stands still is warned of once, by its own watch, not by its world’s too', async (t) => {
  const { warned, look } = await heldOpening(t)
  for (let at = 0; at < 20; at++) look()
  assert.equal(warned().length, 1, warned().join('\n'))
  assert.match(warned()[0], /the session has not opened after .*unchanged for 60 s/)
})

test('an opening whose scene file trickles in for 90 s is not warned of', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { warned, look } = led(t)
  let body!: ReadableStreamDefaultController<Uint8Array>
  const file = new ReadableStream<Uint8Array>({ start: (controller) => void (body = controller) })
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(file, { headers: { 'content-type': 'application/json' } }),
  )
  const opening = watchOpening('world')
  t.after(opening.done)
  const session = {
    ...{ options: { manifestUrl: '' }, scope: 'full', diagnose: opening.note },
    metadata: { selectedTriangles: 1, primitives: [] },
  } as unknown as ExplorerSession
  const inputs = {
    ...{ base: 'http://localhost/slow/', resources: {}, moved: opening.moved },
    progress: (phase: string, _done: number, _total: number, message: string) =>
      opening.note(phase, message),
  } as unknown as Inputs
  const ended = new AbortController()
  const scene = sessionScene(session, inputs, {} as PageQueue, ended.signal).catch(() => 'refused')
  await turns(50)
  for (let at = 0; at < 9; at++) {
    look()
    body.enqueue(new Uint8Array([32]))
    await turns(5)
  }
  assert.deepEqual(warned(), [])
  body.close()
  assert.equal(await scene, 'refused', 'an empty table is no scene')
})
