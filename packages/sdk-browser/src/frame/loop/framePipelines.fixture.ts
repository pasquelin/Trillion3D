// The runtime, census, class and graph-raster helpers the frame-pipeline tests share.
import { keptTwice } from './holdFrame.fixture.ts'
import { startProgramsAhead } from './framePipelines.ts'
import { settledRt } from './hold.fixture.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { landUntil as landUntilDone } from '../../lighting/deferred/swapIn.fixture.ts'
import { createWebgpuShadePipelines } from '../../visibility/passes/shadePipelines.ts'
import type { ClassKeys, ShadeCensus } from '../../visibility/passes/shadeCensus.ts'
import type { SurfaceRow } from '../../geometry/rows/surfaceRow.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { GraphSurface } from '../../materials/graph/surfaceProgram.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { graphRastersJoined } from '../prepare/lateGraphs.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A settled runtime on a gated device, its hold armed by two identical frames. */
export function armed() {
  const gpu = gatedDevice(),
    rt = settledRt()
  Object.assign(rt.gpu, { device: gpu.device })
  // The coplanar layers the session draws (`WebgpuVisState.drawLayerSlots`).
  Object.assign(rt.vis, { drawLayerSlots: 1 })
  keptTwice(rt)
  return { ...gpu, rt }
}

/** A runtime, and what lands its device's compiles (`gateCompiles`): `armed`'s, or a test's. */
type Landing = { rt: WebgpuPagesRuntime; land: () => Promise<void> }

/** `rt` as a page's is past prepare: what no frame waits for started as prepare's end starts it
 *  (`startProgramsAhead`, `finishPreparation`) — the composition's kernels, every session's — and
 *  landed, so that what a frame entry starts or asks is the entry's own. */
export async function preparedAhead({ rt, land }: Landing) {
  startProgramsAhead(rt)
  await land()
}

/** A census whose classes and emission the test sets, taken anew once moved: no class a displaced
 *  surface draws under, no surface that carries a lobe, no surface worn whose rows a value written
 *  in place would move (`keysAs` names none). */
export function census(keys: number[], emits = false) {
  let stale = false
  return {
    keys,
    displaced: new Set<number>(),
    emits,
    lights: false,
    lobed: false,
    blended: false,
    blendedSurfaces: [] as readonly PageSurface[],
    ahead: [] as number[],
    aheadDisplaced: [] as number[],
    surfaces: [] as GraphSurface[],
    revision: 0,
    keysAs: (_surface: object, _row: SurfaceRow, into: ClassKeys) =>
      void (into.keys.length = into.displaced.length = 0),
    moved: () => void (stale = true),
    count: () => void (stale = true),
    retake: () => (stale ? !(stale = false) : false),
  } satisfies ShadeCensus
}

/** The scene's resolve classes, compiled as prepare leaves them: writing the feedback, which their
 *  one module's override `FEEDBACK` says (`feedbackConstants`). */
export async function classes(
  gpu: ReturnType<typeof gatedDevice>,
  keys: number[],
  emissiveAo = true,
) {
  let done = false
  const module = {} as GPUShaderModule
  const made = createWebgpuShadePipelines(
    gpu.device,
    module,
    keys,
    undefined,
    true,
    undefined,
    emissiveAo,
  ).finally(() => (done = true))
  while (!done) await gpu.land()
  return (await made).shadeClasses
}

/** A class's compute stage, as the kit's device makes it: its module, entry point and overrides. */
export const stageOf = (pipeline: unknown) => pipeline as GPUProgrammableStage

/** A surface graph cut in `stripes` stripes along its first texture axis: a program of its own. */
export function cutOut(stripes: number) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output(
    'opacityMask',
    g.frac(g.multiply(g.componentMask(g.texCoord(0), 'r'), g.constant(stripes))),
  )
  return g
}

/** `armedRt` opened on rasters over the programs `surfaces` wear, its classes those of `scene`. */
export async function opened(
  armedRt: ReturnType<typeof armed>,
  scene: ReturnType<typeof census>,
  surfaces: Iterable<GraphSurface>,
) {
  Object.assign(armedRt.rt.vis, {
    shadeCensus: scene,
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf(surfaces),
    visBindGroupLayout: {},
  })
}

/** The compiles landed until the rasters' rebuild ended, twenty rounds at most (`landUntil`). */
export const rebuilt = (armedRt: ReturnType<typeof armed>) =>
  landUntil(armedRt, () => !armedRt.rt.vis.rasterRebuild)

/** The compiles landed until `done` holds, twenty rounds at most. */
export const landUntil = ({ land }: ReturnType<typeof armed>, done: () => boolean) =>
  landUntilDone(land, done, 20)

/** What `rt` says it failed at, by name, in turn (`diagnosticFailure`); the sets put aside unsaid. */
export function failures(rt: ReturnType<typeof armed>['rt']) {
  const said: string[] = []
  Object.assign(rt.diag, {
    engineDiagnostic() {},
    diagnosticFailure: (name: string) => void said.push(name),
  })
  return said
}

/** What a join wearing `surfaces` answers once the rebuild it asks ended. */
export async function joinedAfter(armedRt: ReturnType<typeof armed>, surfaces: GraphSurface[]) {
  const join = graphRastersJoined(armedRt.rt, armedRt.device, { surfaces })
  await rebuilt(armedRt)
  return join
}

/** `rt`'s records, each wearing one of `surfaces`, as the catalogue holds them: what every set
 *  made over the programs worn alone keeps (`liveSurfaces`). */
export function wearing(rt: ReturnType<typeof armed>['rt'], surfaces: GraphSurface[]) {
  const allPages = surfaces.map((material) => ({ material }) as unknown as PageRec)
  Object.assign(rt.setup, { allPages })
}

/** `device`'s shader modules whose text `refused` names refused, as a device that cannot compile
 *  them: the function returned gives it back its own. */
export function refuseModules(device: GPUDevice, refused: (code: string) => boolean) {
  const make = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) =>
    refused(descriptor.code)
      ? ({
          ...make(descriptor),
          getCompilationInfo: async () => ({ messages: [{ type: 'error', message: 'refused' }] }),
        } as unknown as GPUShaderModule)
      : make(descriptor)
  return () => void (device.createShaderModule = make)
}

/** `device`'s visibility raster pipelines refused for a cause that may pass — the device's internal
 *  error, as memory short — while `on` holds, each refusal counted (`asked`). */
export function failVisRasters(device: GPUDevice) {
  const fails = { on: true, asked: 0 }
  const build = device.createRenderPipelineAsync.bind(device)
  device.createRenderPipelineAsync = (descriptor) => {
    if (!fails.on || descriptor.vertex.entryPoint !== 'vis_vs') return build(descriptor)
    fails.asked++
    return Promise.reject(new GPUPipelineError('memory short', { reason: 'internal' }))
  }
  return fails
}
