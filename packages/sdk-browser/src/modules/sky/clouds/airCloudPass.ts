// A compute pass of the clouds over the air: group 0 the air's tables, group 1 the clouds', and a
// third group where the pass binds one (the tracing's options, `traceExtraLayout.ts`).
import { COMPUTE } from '../../../gpu/core/computeBindings.ts'
import { stageOver } from '../../../gpu/core/computeStages.ts'
import type { PreparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { airLayoutEntries, type AirBindings } from '../../../lighting/atmosphere/programs.ts'
import type { AirShape } from '../../../lighting/atmosphere/shape.ts'

/** What a pass over the air and the clouds is: the air's bindings, the clouds' entries, a third
 *  group's where it has one, and its program's text, entry point and label. */
type AirCloudPass = {
  air: AirBindings
  cloud: GPUBindGroupLayoutEntry[]
  extra?: GPUBindGroupLayoutEntry[]
  code: string
  entry: string
  label: string
}

/** The layouts of `pass` — the air's written for `shape` — and its pipeline, compiled now off the
 *  frame as `compiled` says (the view's programs: asked before the session's first image, started
 *  after it, `viewPrograms.ts`). The caller releases nothing: a pipeline and its layouts are the
 *  device's. */
export function airCloudPass(
  device: GPUDevice,
  compiled: <P extends PreparedPipeline<unknown>>(pipeline: P) => P,
  pass: AirCloudPass,
  shape: AirShape,
) {
  const air = device.createBindGroupLayout({ entries: airLayoutEntries(pass.air, COMPUTE, shape) })
  const cloud = device.createBindGroupLayout({ entries: pass.cloud })
  const extra = pass.extra && device.createBindGroupLayout({ entries: pass.extra })
  const layouts = extra ? [air, cloud, extra] : [air, cloud]
  const pipeline = compiled(stageOver(device, layouts, pass.code, pass.entry, pass.label))
  return { air, cloud, extra, pipeline }
}
