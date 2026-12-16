// The raster's pipelines the drawn view draws with (`drawnRaster`, a read): the session's for every view that cuts at
// its plane as the session does — a scene with no mirror asks no other —; for a planar mirror's view while the
// session's do not cut, a set made apart, asked once by its frame (`clippedRasterReady`), drawn with once it landed,
// its landing drawing the views again, made again when the graph outputs change, a refusal said by name; with the
// project switch on, the session's for the mirror too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { clippedRasterReady, drawnRaster } from './clippedRaster.ts'
import { clippedAside } from './clippedRelease.ts'
import { CAUSE, VIEW_ROLE } from '../../diagnostic/why/names.ts'
import type { visRasterOver } from '../prepare/lateGraphs.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

type Build = typeof visRasterOver
type Made = Awaited<ReturnType<Build>>

/** A session drawing a view of `role`, whose programs cut `clipping`; a build that hands its sets when told
 *  (`land`, `refuse`), each ask kept with the way it was asked to cut. */
function session(role: number, clipping?: 'distance' | 'pixel') {
  const asked: (string | undefined)[] = [],
    changed: number[] = [],
    failed: string[] = []
  let landing: ((made: Made) => void) | undefined, refusing: ((error: Error) => void) | undefined
  const sessionSet = { visPipelineBack: {}, visPipelineNone: {}, visPipelineFront: {}, raster: {} }
  const view = { role }
  const rt = {
    setup: { clipping, planeClipping: clipping ?? 'pixel' },
    views: { main: { role: VIEW_ROLE.main }, active: view },
    gpu: { device: {} },
    // Nothing displaced: the mirror's tessellation holds nothing back (`mirrorKernelsReady`).
    context: {},
    vis: {
      ...sessionSet,
      rasters: { set: 1 },
      clipped: undefined,
      materialTable: { displaced: { count: 0 } },
    },
    run: { gate: { resourcesChanged: (cause: number) => void changed.push(cause) } },
    diag: { diagnosticFailure: (code: string) => void failed.push(code) },
  } as unknown as WebgpuPagesRuntime
  const build: Build = (_rt, _device, _set, way) => {
    asked.push(way)
    return new Promise<Made>((resolve, reject) => ((landing = resolve), (refusing = reject)))
  }
  const land = async () => {
    const made = {
      visPipelineBack: { clipped: true },
      visPipelineNone: {},
      visPipelineFront: {},
      raster: {},
    }
    landing!(made as unknown as Made)
    await Promise.resolve()
    return made
  }
  const refuse = async (error: Error = new Error('refused')) => {
    refusing!(error)
    await Promise.resolve()
  }
  return { rt, view, build, asked, changed, failed, land, refuse }
}

test('a view that cuts as the session does draws with the session’s set, and a scene with no mirror asks none', () => {
  const main = session(VIEW_ROLE.main)
  assert.equal(drawnRaster(main.rt), main.rt.vis)
  const switched = session(VIEW_ROLE.planarReflection, 'distance')
  assert.equal(drawnRaster(switched.rt), switched.rt.vis)
  assert.deepEqual([...main.asked, ...switched.asked], [], 'nothing made apart')
})

test('a mirror’s view draws with its own set once the one its frame asked lands, the views drawn again; a read asks none', async () => {
  const { rt, build, asked, changed, land } = session(VIEW_ROLE.planarReflection)
  assert.equal(drawnRaster(rt), rt.vis, 'nothing held yet')
  assert.deepEqual(asked, [], 'a read asks nothing')
  clippedRasterReady(rt, 'pixel', build)
  const made = await land()
  assert.equal(drawnRaster(rt), made)
  assert.deepEqual(changed, [CAUSE.reflectionPrograms])
  // The main view, drawn next, keeps the session's.
  ;(rt.views as { active: unknown }).active = rt.views.main
  assert.equal(drawnRaster(rt), rt.vis)
})

test('new graph outputs make the mirror’s set again; a refusal is said by name', async () => {
  const { rt, build, asked, failed, land, refuse } = session(VIEW_ROLE.planarReflection)
  clippedRasterReady(rt, 'pixel', build)
  await land()
  ;(rt.vis as { rasters: unknown }).rasters = { set: 2 }
  clippedRasterReady(rt, 'pixel', build)
  assert.equal(drawnRaster(rt), rt.vis, 'the old set let go, nothing held meanwhile')
  assert.equal(asked.length, 2)
  await refuse()
  assert.deepEqual(failed, ['planar-reflection-failed'])
})

test('a view that cuts apart is ready only once its set made over the outputs in place landed; one that cuts as the session does always is', async () => {
  const { rt, build, asked, land } = session(VIEW_ROLE.planarReflection)
  assert.equal(clippedRasterReady(rt, undefined, build), true, 'no cut asked: the session’s')
  assert.equal(clippedRasterReady(rt, 'pixel', build), false, 'asked, not landed')
  assert.equal(clippedRasterReady(rt, 'pixel', build), false)
  assert.deepEqual(asked, ['pixel'], 'asked once')
  await land()
  assert.equal(clippedRasterReady(rt, 'pixel', build), true, 'landed')
  ;(rt.vis as { rasters: unknown }).rasters = { set: 2 }
  assert.equal(
    clippedRasterReady(rt, 'pixel', build),
    false,
    'new outputs: not ready until made over them',
  )
  assert.equal(asked.length, 2)
  const switched = session(VIEW_ROLE.planarReflection, 'distance')
  assert.equal(
    clippedRasterReady(switched.rt, 'distance', switched.build),
    true,
    'the session cuts so',
  )
})

test('a refusal that may pass is asked again once its wait is over, said once; one for good never again over the same outputs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { rt, build, asked, failed, changed, refuse, land } = session(VIEW_ROLE.planarReflection)
  assert.equal(clippedRasterReady(rt, 'pixel', build), false)
  await refuse(new DOMException('memory short', 'OperationError'))
  assert.equal(clippedRasterReady(rt, 'pixel', build), false, 'refused: not asked again at once')
  assert.equal(asked.length, 1)
  t.mock.timers.tick(60_000)
  assert.deepEqual(changed, [CAUSE.reflectionPrograms], 'its wait over: the views drawn again')
  assert.equal(clippedRasterReady(rt, 'pixel', build), false, 'asked again')
  assert.equal(asked.length, 2)
  await refuse(new DOMException('memory short', 'OperationError'))
  assert.deepEqual(failed, ['planar-reflection-failed'], 'said once in a row')
  t.mock.timers.tick(120_000)
  clippedRasterReady(rt, 'pixel', build)
  await land()
  assert.equal(clippedRasterReady(rt, 'pixel', build), true, 'landed on a try')
  // Refused for good: held as it is, however long, until other graph outputs.
  ;(rt.vis as { rasters: unknown }).rasters = { set: 2 }
  clippedRasterReady(rt, 'pixel', build)
  await refuse(new Error('validation'))
  t.mock.timers.tick(600_000)
  assert.equal(clippedRasterReady(rt, 'pixel', build), false)
  assert.equal(asked.length, 4, 'never asked again over the same outputs')
})

test('a set swapped in with the session’s ends the row of refusals: the next one is said again, its wait the shortest', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { rt, build, failed, refuse } = session(VIEW_ROLE.planarReflection)
  clippedRasterReady(rt, 'pixel', build)
  await refuse(new DOMException('memory short', 'OperationError'))
  assert.deepEqual(failed, ['planar-reflection-failed'])
  // The wait over, asked again: the graph outputs change meanwhile, a set made over them swapped in.
  t.mock.timers.tick(60_000)
  clippedRasterReady(rt, 'pixel', build)
  const next = { set: 2 }
  const aside = await clippedAside(rt.vis, next as never, async () => ({ raster: {} }) as never)
  ;(rt.vis as { rasters: unknown }).rasters = next
  aside.swap()
  assert.ok(rt.vis.clipped?.made, 'swapped in')
  // Asked again over newer outputs and refused: a row of its own, said once more.
  ;(rt.vis as { rasters: unknown }).rasters = { set: 3 }
  clippedRasterReady(rt, 'pixel', build)
  await refuse(new DOMException('memory short', 'OperationError'))
  assert.deepEqual(
    failed,
    ['planar-reflection-failed', 'planar-reflection-failed'],
    'a new row: said',
  )
})
