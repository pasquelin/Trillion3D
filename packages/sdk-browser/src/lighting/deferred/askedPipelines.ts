import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import { fullscreenDescriptor, preparedPipeline, type PreparedPipeline } from './fullscreen.ts'
import { askedWhileLoading, followCompile, trackSwapped } from './compileLedger.ts'
import { madeOnce } from '../../gpu/core/madeOnce.ts'

/**
 * THE PIPELINES OF PASSES THAT SWAP THEM IN AS THEY LAND, each compiled at once, off the frame, its
 * compilation's failure handed to `failed`: a fullscreen draw into a colour target or several, a compute
 * stage over one bind group, or a stage made elsewhere (`compiled`, the clouds' tracing). Each is
 * asked (the frames wait for it), unless `swaps`: known ahead, made ahead; arrived later, swapped in
 * — one made before the session's first image is asked, the first image waiting for it, one made
 * after it is started, no frame held (`askedWhileLoading`), the pass drawing without it, or with
 * what it drew with, until it lands — in the ledger meanwhile as a program swapped in, which a page's
 * read waits for (`trackSwapped`, `swapsSettled`): a flush ends on the image drawn with it. Every
 * caller swaps them, and hears a landing one of two ways.
 * Told: `settled` is called each time the pipelines started have all ended, one at least landed — once
 * for those started together; a group wholly refused tells nothing (`followCompile`) —, and the caller draws every view again with them, under a
 * cause of its own (`resourcesChanged`): the view's clouds (`cloudPrograms`), a planar reflection's
 * and a cube capture's (`reflectionPrograms`); a still view pays nothing while they compile,
 * and nothing is kept of them once ended. Read (no `settled`): the sky light's capture reads `compiling` and `landed` at each image, as a landing is its
 * state — the light keeps the cube it had, the view drawn on while one compiles, then until a cube
 * begun with it is whole (`SkyLightCapture.owed`).
 */
export function askedPipelines(
  device: GPUDevice,
  failed: (error: unknown) => void,
  swaps = false,
  settled?: () => void,
) {
  /** The pipelines started after the first image, for a caller that reads them (`compiling`,
   *  `landed`), which lets go of those ended: one told (`settled`) keeps none, nothing would. */
  const started: PreparedPipeline<unknown>[] = []
  const follow = settling(settled)
  const compiled = <P extends PreparedPipeline<unknown>>(pipeline: P) => {
    if (!swaps) pipeline.ask()
    else if (askedWhileLoading(device, pipeline)) {
      // A program swapped in: no frame waits for it, a page's read does (`swapsSettled`), so the
      // image a flush ends on and reads back is drawn with it — the clouds its sky declares.
      if (pipeline.pending) trackSwapped(device, pipeline.prepare())
      if (follow) follow(pipeline)
      else started.push(pipeline)
    }
    pipeline.prepare().catch(failed)
    return pipeline
  }
  return {
    draw(
      module: GPUShaderModule,
      groups: GPUBindGroupLayout[],
      entry: string,
      target: GPUColorTargetState | GPUColorTargetState[],
      label: string,
    ) {
      const targets = Array.isArray(target) ? target : [target]
      return compiled(
        preparedPipeline(
          device,
          fullscreenDescriptor(device, module, groups, entry, targets, label),
        ),
      )
    },
    compute(module: GPUShaderModule, group: GPUBindGroupLayout, entry: string, label: string) {
      return compiled(
        preparedComputeStage(
          device,
          device.createPipelineLayout({ bindGroupLayouts: [group] }),
          module,
          entry,
          undefined,
          label,
        ),
      )
    },
    compiled,
    ...landings(started),
  }
}

/** What a reader reads of the pipelines `started`, those landed or refused let go (`letGo`). */
function landings(started: PreparedPipeline<unknown>[]) {
  /** Whether one landed since `landed` was asked. */
  let landedSince = false
  const look = () => {
    landedSince = letGo(started) || landedSince
    return started.length > 0
  }
  return {
    /** Whether a pipeline started here still compiles: the same answer to every reader. */
    compiling: look,
    /** Whether a pipeline started here landed since the last call — between two images —, told
     *  once: its caller makes it state that every reader reads alike (`SkyLightCapture.owed`). */
    landed() {
      look()
      const landed = landedSince
      landedSince = false
      return landed
    },
  }
}

/** What follows each pipeline started (`askedPipelines`' `settled`), by the engine's one follower (`followCompile`): `settled` called
 *  once every pipeline followed and still compiling has ended, by its compile's own promise, no image reading anything — where one of
 *  them landed: a group wholly refused tells nothing, its passes drawing on as they drew while it compiled. None without `settled`. */
function settling(settled: (() => void) | undefined) {
  if (!settled) return undefined
  let compiling = 0,
    landed = false
  const ended = (lands: boolean) => {
    landed ||= lands
    if (--compiling > 0) return
    if (landed) settled()
    landed = false
  }
  return (pipeline: PreparedPipeline<unknown>) => {
    if (followCompile(pipeline, ended)) compiling++
  }
}

/** Lets go of each pipeline of `started` that landed or was refused — a refused one would keep the
 *  view drawn for a cube that never comes, one asked holds the frames itself —; whether one landed.
 *  A still view, whose started pipelines all landed, walks none and makes nothing (the every-image
 *  terms read it, `skyCaptureOwed`). */
function letGo(started: PreparedPipeline<unknown>[]) {
  let kept = 0,
    landed = false
  for (let k = 0; k < started.length; k++) {
    const pipeline = started[k]!
    if (pipeline.pending) started[kept++] = pipeline
    else landed ||= pipeline.ready
  }
  started.length = kept
  return landed
}

/** A pipeline made when first wanted (`ask`), and asked then: nothing is compiled for a pass a
 *  world never draws (`madeOnce`). */
export const lazily = <P>(make: () => P) => ({ ask: madeOnce(make) })
