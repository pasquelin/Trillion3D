// The headless worlds as a test of another repository reaches them: the package by its name, under
// Node's own resolution, with no GPU, no canvas and no document. `trillion3d/module` is the browser
// entry built as one module (`dist/trillion3d.module.js`, with its chunks, as an editor builds its
// own `engine.js`); `trillion3d` there is the compiler's face, typed for Node alone. `headless()`
// fetches its chunk, and the worlds it makes are the module's own: its `fields()` takes them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { summaryOf } from '../../packages/math/src/scalar/quantile.ts'
import { turns } from '../kit/turns.ts'

/** An open in the time a page leaves: a world's opening is synchronous and asks nothing, so the
 *  median of fifty is the cost of one. */
const OPEN_MS = 100
/** Past this, an open did work it should not: any single one, held up by a collection or another
 *  process's load as a whole run may be, stays far below. */
const HELD_UP_MS = 1000

type Engine = typeof import('../../packages/sdk/browser.ts')

/** The package's names, read at run time: what a test of another repository imports, resolved by
 *  Node as the package's `exports` say (`package.json`), never by the type checker. */
const MODULE: string = 'trillion3d/module',
  PACKAGE: string = 'trillion3d'

test('the package’s face for Node is the compiler’s: the headless worlds are its module’s', async () => {
  assert.ok(existsSync(fileURLToPath(new URL('../../dist/sdk/node.mjs', import.meta.url))))
  const node: Record<string, unknown> = await import(PACKAGE)
  assert.equal(typeof node.prepare, 'function', 'the compiler’s face')
  assert.equal(node.headless, undefined, 'typed for Node alone: no world, no DOM, no WebGPU')
})

test('a headless world from the package’s module opens at once, takes its fields by name and the quality’s layers, ticks, asks no device nor worker, and is disposed', async (t) => {
  const bundle = new URL('../../dist/trillion3d.module.js', import.meta.url)
  assert.ok(existsSync(fileURLToPath(bundle)), 'dist/ must exist; run pnpm run build')
  // What a world that draws would read and start: `navigator.gpu`, a physics worker; neither here.
  const asked = { gpu: 0, workers: 0 }
  const gpu = () => (asked.gpu++, undefined)
  Object.defineProperty(navigator, 'gpu', { get: gpu, configurable: true })
  Object.assign(globalThis, {
    Worker: class {
      constructor() {
        asked.workers++
      }
    },
  })
  t.after(() => {
    Reflect.deleteProperty(navigator, 'gpu')
    Reflect.deleteProperty(globalThis, 'Worker')
  })
  const engine: Engine = await import(MODULE)
  const { createWorld } = await engine.headless()
  const byName = await engine.fields()
  const opened: number[] = []
  for (let at = 0; at < 50; at++) {
    const start = performance.now()
    const world = createWorld(null, {
      physics: { step: 1 / 120, gravity: 'moon', simulationRange: 80 },
      quality: { preset: 'fine' },
      fixedTimeStep: 10,
    })
    opened.push(performance.now() - start)
    byName.physics.set(world, 'timeScale', 0.5)
    assert.deepEqual(
      [world.physics.enabled, world.physics.timeScale, world.physics.simulationRange],
      [true, 0.5, 80],
    )
    byName.settings.set(world, 'indirectLight', 'bounce', false)
    assert.equal(world.bounce, false)
    world.quality.set('indirectLight', 'preset')
    assert.equal(byName.settings.get(world, 'indirectLight', 'bounce'), true, 'the page’s cleared')
    world.bounce = false
    world.quality.set('indirectLight', 'max')
    assert.deepEqual([world.bounce, world.quality.preset], [true, 'custom'])
    const ticks: number[] = []
    world.beforeFrame(({ delta }) => void ticks.push(delta))
    world.render()
    world.render()
    assert.deepEqual(ticks, [0, 0.01], 'ticked by its page, 10 ms a frame')
    await world.awaitPages()
    world.dispose()
    assert.throws(() => byName.physics.set(world, 'paused', true), /World disposed/)
  }
  const { p50, max } = summaryOf(opened)!
  assert.ok(
    p50 < OPEN_MS,
    `each open at once: median ${p50.toFixed(2)} ms, ${opened.map(Math.round)}`,
  )
  assert.ok(max < HELD_UP_MS, `no open that works: ${max.toFixed(1)} ms, ${opened.map(Math.round)}`)
  await turns(1)
  assert.deepEqual(asked, { gpu: 0, workers: 0 })
})
