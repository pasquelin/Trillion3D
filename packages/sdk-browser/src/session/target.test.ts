import { MIB } from '../../../math/src/constants.ts'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { openMeasuredWorld } from './explorer.ts'
import { createMeasuredWorldJob } from '../measurement/measurement.ts'
import { resolveExplorerTarget } from './target.ts'
import { interactiveOptions, interactiveSize } from './interactiveOptions.ts'

const canvas = () =>
  ({
    nodeName: 'CANVAS',
    getContext() {},
    clientWidth: 640,
    clientHeight: 360,
    ownerDocument: { defaultView: { devicePixelRatio: 2 } },
  }) as unknown as HTMLCanvasElement
function documentFor(t: TestContext, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  })
}
const options = { manifestUrl: 'http://localhost/cache/manifest.json' }

test('element targets need no global document; literal IDs resolve the same element', (t) => {
  const element = canvas()
  assert.equal(resolveExplorerTarget(element), element)
  documentFor(t, {
    getElementById: (id: string) => (id === 'a:b' ? element : null),
  } as Document)
  assert.equal(resolveExplorerTarget('a:b'), element)
  assert.throws(() => resolveExplorerTarget('#a:b'), /No canvas/)
})

test('invalid targets fail before any network request, including job targets', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('must not fetch')
  })
  await assert.rejects(openMeasuredWorld('', options), /must not be empty/)
  await assert.rejects(openMeasuredWorld('missing', options), /requires a document/)
  documentFor(t, {
    getElementById: (id: string) => (id === 'div' ? { nodeName: 'DIV' } : null),
  } as Document)
  await assert.rejects(openMeasuredWorld('missing', options), /No canvas/)
  await assert.rejects(openMeasuredWorld('div', options), /must be a canvas/)
  await assert.rejects(
    openMeasuredWorld(null as unknown as HTMLCanvasElement, options),
    /must be a canvas/,
  )
  const job = await createMeasuredWorldJob('job-id', 'missing', options)
  await assert.rejects(job.promise, /No canvas/)
  assert.equal(fetch.mock.callCount(), 0)
})

test('interactive options derive CSS size and DPR with explicit overrides; manual defaults stay intact', () => {
  const element = canvas()
  const manual = interactiveOptions(element, options)
  assert.notEqual(
    manual,
    options,
    'a copy: what the session measures is never written in the host’s',
  )
  assert.deepEqual(manual, options)
  const automatic = interactiveOptions(element, { ...options, interactive: true, scope: 'full' })
  assert.deepEqual([automatic.width, automatic.height, automatic.pixelRatio], [640, 360, 2])
  // #274: no engine is forced here; the WebGPU raster renders unless the host injects one.
  assert.equal(automatic.engine, undefined)
  assert.equal(automatic.scope, 'full')
  assert.equal(automatic.geometryPoolBytes, undefined)
  assert.deepEqual(interactiveSize(element, { ...options, width: 10, pixelRatio: 1 }), {
    width: 10,
    height: 360,
    pixelRatio: 1,
  })
  const explicit = {
    ...options,
    interactive: true,
    engine: () => ({}) as never,
    geometryPoolBytes: 16 * MIB,
  }
  assert.equal(interactiveOptions(element, explicit).engine, explicit.engine)
  assert.equal(interactiveOptions(element, explicit).geometryPoolBytes, explicit.geometryPoolBytes)
})

test('hidden or invalid initial viewports fail with an actionable error', () => {
  const element = canvas()
  Object.defineProperty(element, 'clientWidth', { value: 0 })
  assert.throws(() => interactiveSize(element, options), /positive CSS size/)
  assert.equal(interactiveSize(element, { ...options, width: 40 }).width, 40)
  assert.throws(
    () => interactiveSize(element, { ...options, width: 1, pixelRatio: 0.1 }),
    /at least one pixel/,
  )
  for (const pixelRatio of [0, -1, NaN, Infinity])
    assert.throws(
      () => interactiveSize(element, { ...options, width: 40, pixelRatio }),
      /Pixel ratio/,
    )
})
