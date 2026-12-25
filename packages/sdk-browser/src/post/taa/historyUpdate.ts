import { TAA_UPDATE_HISTORY_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { namedEntries } from '../../gpu/core/computeBindings.ts'
import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import type { AccumulatedImage } from '../../lighting/deferred/program.ts'
import type { createTaaAnalysis } from './analysis.ts'
import { TAA_BINDINGS } from './bindingsWgsl.ts'
import type { FrameSlices } from './historyFrames.ts'
import { isUpscaled } from './historyShape.ts'
import type { createTaaHistoryTargets, HistoryFrame } from './historyTargets.ts'
import type { HistoryResolve } from './historyResolve.ts'
import { INPUTS, placeEntries, taaGroupEntries, type TaaInputs } from './inputs.ts'
import type { createTaaFilterHistory } from './layers.ts'
import type { TaaResolves, Update } from './resolve.ts'
import type { TaaExecution } from './waveOps.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** What the history update names and writes: the resolves, the history's frames, the display
 *  layers' history, the analysis whose targets it reads, the resolve that brings a larger history
 *  down to the display's size, and the sampler and view uniform every group names. */
export interface HistoryUpdateParts {
  resolves: TaaResolves
  history: ReturnType<typeof createTaaHistoryTargets>
  filterHistory: ReturnType<typeof createTaaFilterHistory>
  analysis: Awaited<ReturnType<typeof createTaaAnalysis>>
  resolve: HistoryResolve
  sampler: GPUSampler
  uniform: GPUBuffer
}

/** The update program an image runs, and what it writes: whether the history is larger than the
 *  display (`upscaled`) and whether the update writes the half-size image (`wrote`). Where a
 *  diagnostic view is shown (`viewed`), the update that stores it to the view's own target once it
 *  is compiled and the device binds it (`Update.viewed`); the beauty's else. Where the water told where it sampled its colour
 *  (`inputs.place`), the update that takes it there. */
function chooseUpdate(
  { resolves, history, filterHistory }: HistoryUpdateParts,
  inputs: TaaInputs,
  half: boolean,
  execution: TaaExecution,
  viewed: boolean,
) {
  const { shape } = history
  const upscaled = !!shape && isUpscaled(shape)
  // The update writes the half-size image where the history is the display's size and the
  // device binds the storage textures it takes; else the resolve does, or the chain draws it.
  const writing = half && !upscaled
  // Until the layered update is compiled, the image resolves no layer: composition reads the raw ones.
  const layered = inputs.filter
    ? resolves.of(true, writing && resolves.fits(true, true), execution, viewed)
    : undefined
  if (!layered) inputs.filter = undefined
  const wrote = writing && resolves.fits(!!layered, true)
  const plain = layered ?? resolves.of(false, wrote, execution, viewed)!
  const placed = inputs.place && !viewed && resolves.placedOf(!!layered, wrote, execution)
  const update = placed || plain
  filterHistory.follow(inputs.filter, history.width, history.height)
  return { update, upscaled, wrote }
}

const UPDATE_PASS: GPUComputePassDescriptor = { label: TAA_UPDATE_HISTORY_PASS }

/** The update's dispatch over the history. */
function dispatchUpdate(
  steps: ComputeRun,
  update: Update,
  group: GPUBindGroup,
  history: { width: number; height: number },
) {
  const pipeline = update.stage.get()
  if (pipeline)
    steps.tiled(
      UPDATE_PASS,
      pipeline,
      group,
      history.width,
      history.height,
      update.tile[0],
      update.tile[1],
    )
}

/** The group of the update `update` over the frames of `slices` and, where the image resolves
 *  layers, the layers' history read (`layersRead`), kept in `groups` by them — without layers both
 *  histories' groups name the same: one group; a `viewed` update's names the view's target. */
function updateGroup(
  device: GPUDevice,
  parts: HistoryUpdateParts,
  groups: Map<number, GPUBindGroup>,
  inputs: TaaInputs,
  slices: FrameSlices,
  update: Update,
  wrote: boolean,
  layersRead: number,
) {
  const { history, filterHistory, analysis, sampler, uniform } = parts
  const frames = history.frames.length
  const rank = inputs.filter ? layersRead : 0
  const key =
    (((slices.previous * frames + slices.resurrection) * frames + slices.current) << 1) | rank
  let group = groups.get(key)
  if (!group) {
    const frame = history.frames[slices.current]
    const entries = taaGroupEntries(
      inputs,
      history.frames[slices.previous],
      history.frames[slices.resurrection],
      sampler,
      uniform,
      analysis.views,
    )
    appendAll(entries, filterHistory.entries(inputs.filter, layersRead))
    appendAll(
      entries,
      namedEntries(TAA_BINDINGS, {
        historyOut: frame.color,
        validityOut: frame.validity,
        ...(wrote && { halfOut: history.half! }),
        ...(update.viewed && { viewOut: history.view() }),
        ...(update.placed && placeEntries(device, inputs)),
      }),
    )
    group = device.createBindGroup({ layout: update.layout, entries })
    groups.set(key, group)
  }
  return group
}

/** The update's groups over `parts`, and which of the layers' two histories the next image reads. */
function createUpdateGroups(device: GPUDevice, parts: HistoryUpdateParts) {
  const { filterHistory } = parts
  /** The groups, for each identity the inputs were seen with — the lit image is one of two HDR targets that take turns, references
   *  traded (`lighting/reflections/litImage.ts`) —, by the frames read and written and, where the image resolves layers, the layers'
   *  history read. */
  const held: Map<number, GPUBindGroup>[] = []
  /** What the groups name: the layout, then each of `INPUTS` (`bindIdentity.ts`); two held, the HDR targets' turns. */
  const identity = createWebgpuBindIdentity(2)
  /** The layers' history read on the next frame: the other is written. */
  let layersRead = 0
  return {
    /** The group of `update` over `inputs` and the frames of `slices` (`updateGroup`). */
    of(inputs: TaaInputs, slices: FrameSlices, update: Update, wrote: boolean) {
      const groups = heldGroups(identity, held, update.layout, inputs)
      return updateGroup(device, parts, groups, inputs, slices, update, wrote, layersRead)
    },
    /** The layers' history the image just encoded wrote where it resolves them (`layers`), read by the next one. */
    turned(layers: TaaInputs['filter']) {
      layersRead = 1 - layersRead
      const filter = layers && filterHistory.target(layersRead)
      filterHistory.written = !!filter
      return filter
    },
    /** Forgets the groups, which name the targets that are gone. */
    drop: () => void (held.length = 0),
  }
}

/** What the last image encoded ran — its layers, its half-size image, its execution, and whether it showed a view —, and whether the
 *  update of the same that takes samples where they were read is compiled (`places`). */
function lastRun(resolves: HistoryUpdateParts['resolves']) {
  let [filtered, half, shown] = [false, false, false]
  let run: TaaExecution | undefined
  return {
    note(layers: boolean, wrote: boolean, execution: TaaExecution, viewed: boolean) {
      filtered = layers
      half = wrote
      run = execution
      shown = viewed
    },
    places: (gate: LandingGate) => run && !shown && resolves.placedOf(filtered, half, run, gate),
  }
}

/** The history update of the temporal pass: a compute dispatch over the history, composing the image from the last image's frame
 *  and, where a pixel is resurrected, the frame it is resurrected from, and storing it to the frame the image is kept in, with
 *  its validity and the display layers (`resolveWgsl.ts`, one program for every render scale and history size); where the history
 *  is the display's size, the half-size image beside it; where the history is larger than the display, then the resolve that
 *  brings it down (`historyResolve.ts`), which writes the half-size image. The bind groups are made once for each identity the
 *  inputs were seen with and each frames read and written, never per frame. */
export function createHistoryUpdate(device: GPUDevice, parts: HistoryUpdateParts) {
  const { resolves, history, resolve } = parts
  const groups = createUpdateGroups(device, parts)
  /** The image the composition reads where the history needs no resolve: rewritten at each image. */
  const image = {} as AccumulatedImage
  /** The frame the resolve brings down where a view is stored apart: the view's target in place of
   *  the colour, rewritten at each image. */
  const shown = {} as HistoryFrame
  /** The update's chain then its resolve's (`stages`), held: rewritten in place at each ask, nothing allocated. */
  const chain: UpdateChain = [undefined, undefined, undefined]
  const last = lastRun(resolves)
  return {
    /** Whether an image as the last one takes the water's samples where they were read: asked by the water, before it samples. */
    places: last.places,
    /** The programs the update of `inputs` runs, then its resolve where the history is larger than
     *  the display (`half`, `execution`, `viewed` as `encode`): the chain, run whole or not at all.
     *  As `encode`, drops the layers `inputs` carries while their program is not compiled. One list
     *  held, rewritten at each ask: read before the next. */
    stages: (inputs: TaaInputs, half: boolean, execution: TaaExecution, viewed = false) =>
      updateStages(chain, parts, inputs, half, execution, viewed),
    /** Asks the programs a history of the display's size (`half`) or a larger one runs. */
    ask: (half: boolean) => resolves.ask(half),
    /** Makes the groups again: they name the analysis's targets. */
    regroup: groups.drop,
    /** Forgets the groups, which name the targets that are gone. */
    drop: groups.drop,
    /**
     * Encodes the update of `inputs` into the frame `slices.current`, reading the frames
     * `slices.previous` and `slices.resurrection`, as `execution` runs it, then, where the history is
     * larger than the display, its resolve. Both write the half-size image when `half`, if the
     * device binds it. Returns the image the composition reads: the frame's colour or the resolved
     * one, and the display layers. Where a diagnostic view is shown (`viewed`) and its update runs
     * (`chooseUpdate`), the view's own target in place of the frame's colour, the frame written as
     * the beauty writes it.
     */
    encode(
      steps: ComputeRun,
      inputs: TaaInputs,
      slices: FrameSlices,
      half: boolean,
      execution: TaaExecution,
      viewed = false,
    ): AccumulatedImage {
      const { update, upscaled, wrote } = chooseUpdate(parts, inputs, half, execution, viewed)
      last.note(!!inputs.filter, wrote, execution, viewed)
      const frame = writtenFrame(history, slices.current, update.viewed, shown)
      dispatchUpdate(steps, update, groups.of(inputs, slices, update, wrote), history)
      const filter = groups.turned(inputs.filter)
      if (upscaled) return resolve.encode(steps, frame, filter, history.half!, half)
      return composedImage(image, frame, filter, wrote ? history.half : undefined)
    },
  }
}

/** The update's chain then its resolve's, a slot each, empty ones `undefined` (`listSwapped` skips them). */
type UpdateChain = (Update['stage'] | undefined)[]

/** The programs the update of `inputs` runs, then its resolve where the history is larger than the
 *  display (`createHistoryUpdate`'s `stages`), written into `chain`. */
function updateStages(
  chain: UpdateChain,
  parts: HistoryUpdateParts,
  inputs: TaaInputs,
  half: boolean,
  execution: TaaExecution,
  viewed: boolean,
): readonly (Update['stage'] | undefined)[] {
  const { update, upscaled } = chooseUpdate(parts, inputs, half, execution, viewed)
  chain[0] = update.stage
  const resolved = upscaled ? parts.resolve.stages(!!inputs.filter, half) : undefined
  chain[1] = resolved?.[0]
  chain[2] = resolved?.[1]
  return chain
}

/** The update's groups held for the identity `inputs` name on `layout` (`held`, by its slot):
 *  emptied where what they name moved. */
function heldGroups(
  identity: ReturnType<typeof createWebgpuBindIdentity>,
  held: Map<number, GPUBindGroup>[],
  layout: GPUBindGroupLayout,
  inputs: TaaInputs,
) {
  const { next } = identity
  next[0] = layout
  for (let i = 0; i < INPUTS.length; i++) next[1 + i] = inputs[INPUTS[i]]
  const moved = identity.moved(),
    groups = (held[identity.slot] ??= new Map())
  if (moved) groups.clear()
  return groups
}

/** The frame `current` of `history` the update writes; where a diagnostic view is shown
 *  (`viewed`), `shown`: that frame with the view's own target in place of its colour. */
function writtenFrame(
  history: HistoryUpdateParts['history'],
  current: number,
  viewed: boolean,
  shown: HistoryFrame,
) {
  const frame = history.frames[current]
  if (!viewed) return frame
  shown.color = history.view()
  shown.validity = frame.validity
  return shown
}

/** `image`, what the composition reads where the history needs no resolve, rewritten: the colour
 *  of `frame`, the display layers (`filter`) and the half-size image where the update wrote it. */
function composedImage(
  image: AccumulatedImage,
  frame: HistoryFrame,
  filter: AccumulatedImage['filter'],
  half: AccumulatedImage['half'],
) {
  image.color = frame.color
  image.filter = filter
  image.half = half
  return image
}
