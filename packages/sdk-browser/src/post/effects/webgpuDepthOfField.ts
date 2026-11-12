import type { DepthOfField } from '../../../../sdk-core/src/world/effect/depthOfField.ts'
import type { DepthOfFieldValues } from '../../../../sdk-core/src/contracts/depthOfFieldRules.ts'
import { encodeDof } from './depthOfField/dofEncode.ts'
import {
  dropHeld,
  heldBytes,
  newHeld,
  planOf,
  stepsOf,
  writeUniforms,
  type Held,
} from './depthOfField/dofHeld.ts'
import { fitHistory, markDrawn } from './depthOfField/dofHistory.ts'
import { createDofPrograms } from './depthOfField/dofPrograms.ts'
import { createDofOutputs } from './depthOfField/dofTargets.ts'
import { noLayers } from '../../blend/translucencyLayers.ts'
import { upsampleGroup } from '../../blend/translucencyCompose.ts'
import type { WebgpuResolveKind } from './webgpuKinds.ts'
import { dropHolds, resizeHolds } from './holds.ts'
import type { PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'

type Outputs = ReturnType<typeof createDofOutputs>
type Kit = Parameters<typeof stepsOf>[0]
type ResolveArgs = Parameters<WebgpuResolveKind<DepthOfField, DepthOfFieldValues>['resolve']>
type Pipelines = readonly PreparedPipeline<unknown>[]

/** What the last `resolve` left: the passes it encoded, whether any depth of field of the chain has
 *  drawn this frame, the pipelines each one's steps bound at its last image (`bound`, by its rank;
 *  none for one never drawn, `IDLE` for one that draws nothing), and the compile in flight of those
 *  an image was drawn without (`arriving`). */
type DofState = {
  passes: number
  drew: boolean
  bound: (Pipelines | undefined)[]
  arriving: Promise<void> | undefined
}

/** What a depth of field that draws nothing binds. */
const IDLE: Pipelines = []

/** Whether every pipeline each depth of field bound at its last image has landed, read live: none
 *  of a chain that holds one never drawn. */
function boundLanded({ bound }: DofState, count: number) {
  if (!count) return false
  for (let nth = 0; nth < count; nth++) {
    const pipelines = bound[nth]
    if (!pipelines) return false
    for (const pipeline of pipelines) if (!pipeline.ready) return false
  }
  return true
}

/** The compile of the pipelines of `pipelines` in flight, settled once each landed or was refused
 *  (`PreparedPipeline.prepare` hands the one in flight, no other); none where none is in flight: a
 *  pipeline refused, for good or until its retry, is waited for by no image. */
function inFlight(pipelines: Pipelines) {
  let compiles: Promise<void>[] | undefined
  for (const pipeline of pipelines) if (pipeline.pending) (compiles ??= []).push(pipeline.prepare())
  return compiles && Promise.allSettled(compiles).then(() => undefined)
}

/** Frees every hold and the output images. */
function releaseDof(device: GPUDevice, held: Held[], outputs: Outputs, state: DofState) {
  dropHolds(held, (mine) => dropHeld(device, mine))
  state.bound.length = 0
  outputs.release()
}

/** Bytes of the output images and of every hold. */
function dofBytes(held: Held[], outputs: Outputs) {
  let bytes = outputs.bytes
  for (const mine of held) bytes += heldBytes(mine)
  return bytes
}

/** Draws the nth depth of field, whose plan draws something, into the next output image; the
 *  input itself until every pipeline its steps bind has landed: each started, never asked — no
 *  frame waits for one —, their compile in flight told (`arriving`), so the image is drawn again
 *  once they landed, with it. */
function drawDof(
  device: GPUDevice,
  kit: Kit,
  outputs: Outputs,
  state: DofState,
  mine: Held,
  plan: ReturnType<typeof planOf>,
  last: boolean,
  [encoder, pass, nth, input, frame, settings]: ResolveArgs,
) {
  const { targets } = mine
  targets.ensure(plan)
  const cut = frame.temporal.cut || !fitHistory(device, mine, plan)
  writeUniforms(device, mine, frame, pass, settings, cut)
  const output = outputs.view(nth % 2, frame.extent)
  // The last depth of field of the chain composes the layers drawn after it, where there are some, scaled up where they were drawn smaller.
  const layers = last ? frame.layers : undefined
  const reduced = layers && frame.layersReduced?.set ? frame.layersReduced : undefined
  const made = stepsOf(kit, mine, frame, input, output, !!reduced)
  const { pipelines } = made.steps
  state.bound[nth] = pipelines
  let ready = true
  for (const pipeline of pipelines) ready = pipeline.start().ready && ready
  if (!ready) {
    state.arriving ??= inFlight(pipelines)?.then(() => void (state.arriving = undefined))
    return input
  }
  state.passes = encodeDof(
    encoder,
    made.steps,
    targets.buffers.drawArguments,
    plan.gather,
    layers ?? noLayers(device),
    reduced && upsampleGroup(device, reduced.host, reduced.set!, reduced.cam),
  )
  frame.layersComposed ||= !!layers
  if (made.stale) targets.tablesBuilt(encoder, plan.bokeh)
  state.drew = true
  markDrawn(mine, plan, frame)
  return output
}

/**
 * The WebGPU depth of field (`depthOfField/`): the passes of each depth of field of the chain, which run one
 * after the other — the output of one is the next one's input, two images taking turns
 * (`depthOfField/dofTargets.ts`) — and, for each, its uniforms, its plan, its images, its history and its
 * groups, made as the chain asks (`resize`) and kept while what they name holds
 * (`depthOfField/dofHeld.ts`). It runs on the lit image, at the size it is drawn, before the temporal pass:
 * where that pass accumulates the image, the setup is accumulated in time first at the display's size over
 * the divisor, from the motion the velocity stage measured (`ResolveFrame.temporal`), its history the setup
 * the image before wrote. The pipelines of a plan's constants are started off the frame at the first
 * image that draws it, no frame waiting for them: the image is drawn without the depth of field until
 * each landed (`arriving`, `landed`), then with it. `resolve` blurs the image it is handed with the
 * nth depth of field, and returns the image after it, the input itself where nothing is to be drawn — the blur is smaller than a pixel — and
 * the images of a plan that draws nothing given back. Nothing exists before the first depth of field that
 * draws.
 */
export async function createWebgpuDepthOfField(
  device: GPUDevice,
): Promise<WebgpuResolveKind<DepthOfField, DepthOfFieldValues>> {
  const programs = await createDofPrograms(device)
  const outputs = createDofOutputs(device)
  const kit = { device, programs }
  const held: Held[] = []
  const make = () => newHeld(device)
  const drop = (mine: Held) => dropHeld(device, mine)
  const state: DofState = { passes: 0, drew: false, bound: [], arriving: undefined }
  const release = () => releaseDof(device, held, outputs, state)
  return {
    get bytes() {
      return dofBytes(held, outputs)
    },
    get passes() {
      return state.passes
    },
    get arriving() {
      return state.arriving
    },
    get landed() {
      return boundLanded(state, held.length)
    },
    resize(_width: number, _height: number, count: number) {
      if (!count) return release()
      resizeHolds(held, count, make, drop)
      if (state.bound.length > count) state.bound.length = count
    },
    resolve(...args) {
      const [, pass, nth, input, frame, settings] = args
      state.passes = 0
      if (!nth) state.drew = false
      const mine = held[nth]
      const plan = planOf(mine, pass, frame, settings)
      if (plan.idle) {
        // One that draws nothing gives its images and its history back, and the output images go with the
        // last of a chain where none drew.
        fitHistory(device, mine, plan)
        mine.targets.release()
        state.bound[nth] = IDLE
        if (nth === held.length - 1 && !state.drew) outputs.release()
        return input
      }
      return drawDof(device, kit, outputs, state, mine, plan, nth === held.length - 1, args)
    },
    dispose: release,
  }
}
