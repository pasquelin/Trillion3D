import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import type { EngineCamera } from '../camera/engineCamera.ts'
import { composeGroup, heldGroup } from '../gpu/bind/bindIdentity.ts'
import { retire, retireOrDestroy } from '../gpu/core/frameRetire.ts'
import { writeChanged } from '../gpu/core/writeChanged.ts'
import { createTextOverlay, TEXT_LINE } from '../diagnostic/see/textOverlay.ts'
import { DEBUG_COLORS } from '../diagnostic/see/debugLines.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { PreparedPipeline } from './deferred/fullscreen.ts'
import { followLanding, type LandingGate } from './deferred/compileLedger.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import {
  clipOverlay,
  layOverlay,
  overlayBlit,
  overlayGroup,
  type OverlayRect,
} from './overlayBlit.ts'

/** The pixel the figures start at. */
const TEXT_LEFT = 50
const TEXT_TOP = 100
/** The figures' names, padded to one column. */
const NAME_WIDTH = 18

/** How the formats an atlas is made in are named, for the figures' `Atlas format` row. */
const FORMAT_NAMES: Partial<Record<GPUTextureFormat, string>> = {
  r16float: 'PF_R16',
  rg11b10ufloat: 'PF_FloatR11G11B10',
  rgba16float: 'PF_FloatRGBA',
}

/** The name for `format`: the format's own where it has none. */
export const atlasFormatName = (format: GPUTextureFormat) => FORMAT_NAMES[format] ?? format

/** One figure of a view: its name, its text and the colour it is written in. */
export type OverlayRow = readonly [name: string, value: string, colour: number]

/** The colour the on/off figures are written in: green for on, red for off. */
export const switchColour = (on: boolean) => (on ? DEBUG_COLORS.green : DEBUG_COLORS.red)

/** What a view hands the overlay once its pipelines are ready: the figures and the bindings its compute pass reads, none where the picture is
 *  not shown (`OverlayContext.shown`). The bindings should be the same objects from one image to the next while the resources are the same
 *  (`upload` and `picture` give them so): the pass keeps its bind group until one changes. */
export interface OverlayContent {
  readonly rows: readonly OverlayRow[]
  readonly entries?: readonly GPUBindGroupEntry[]
}

/** What a view's callback is given: the display's size, `picture`, which gives the texture its pass draws into (its last binding) for the
 *  pixels `rect` of the display — a texture of that size, made again only when the size changes, the pass dispatched over it alone —, and
 *  `shown`, whether the display holds any pixel of a rectangle (the picture of one it does not hold is not drawn, nor its bindings needed),
 *  and `upload`, which writes `data` into the buffer kept under `key` (made, or grown, as `data` needs; written only where `data` changed) and
 *  returns it as a binding, the same object while the buffer is. A rectangle the display holds in part is drawn, and its texture made, for that part. */
export interface OverlayContext {
  readonly width: number
  readonly height: number
  shown(rect: OverlayRect): boolean
  picture(rect: OverlayRect): GPUTextureView
  upload(
    key: string,
    usage: GPUBufferUsageFlags,
    data: Uint32Array<ArrayBuffer>,
  ): GPUBindingResource
}

/** A buffer a view reads: its binding, handed out again while the buffer is. */
interface HeldBuffer {
  readonly buffer: GPUBuffer
  readonly binding: { readonly buffer: GPUBuffer }
}

/** What the view keeps of a runtime: the text, the texture the atlas is drawn into with its view and the bindings that lay it over the image, the buffers it
 *  reads, and the bind group of its compute pass with what it names. */
interface OverlayState {
  readonly text: ReturnType<typeof createTextOverlay>
  readonly buffers: Map<string, HeldBuffer>
  texture?: GPUTexture
  view?: GPUTextureView
  group?: GPUBindGroup
  /** The rectangle this image's picture was asked for, none before the view asks one. */
  rect?: OverlayRect
  readonly compute: ReturnType<typeof heldGroup>
}

/** What a view hands the overlay at its making (`createDebugOverlay`): the label of its passes and
 *  of its blit, and its compute pass. */
interface OverlayOptions {
  label: string
  blitLabel: string
  program: (device: GPUDevice) => PreparedPipeline<GPUComputePipeline>
}

/** Gives the view's resources back, retired on the session's device, destroyed at once where it
 *  has none (`retireOrDestroy`); whether it held them. */
function disposeOverlay(states: WeakMap<object, OverlayState>, owner: WebgpuPagesRuntime) {
  const state = states.get(owner)
  if (!state) return false
  const { device } = owner.gpu
  state.text.dispose(device)
  retireOrDestroy(device, state.texture)
  for (const held of state.buffers.values()) retireOrDestroy(device, held.buffer)
  return states.delete(owner)
}

/** What a view's callback is given for `state` (`OverlayContext`); the rectangle its picture was
 *  asked for left in `state.rect`. */
function overlayContext(
  device: GPUDevice,
  options: OverlayOptions,
  state: OverlayState,
  displaySize: readonly [number, number],
): OverlayContext {
  const [width, height] = displaySize
  return {
    width,
    height,
    shown: (at) => !!clipOverlay(at, displaySize),
    picture(at) {
      const rect = (state.rect = clipOverlay(at, displaySize))
      // A rectangle the display holds nothing of keeps a texel, bound by the view that does not use it.
      const w = rect?.width ?? 1
      const h = rect?.height ?? 1
      if (state.texture?.width !== w || state.texture.height !== h) {
        if (state.texture) retire(device, state.texture)
        state.texture = device.createTexture({
          label: options.label,
          size: [w, h],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        })
        state.view = state.texture.createView()
        state.group = overlayGroup(device, state.view)
      }
      return state.view!
    },
    upload(key, usage, data) {
      const size = Math.max(16, data.byteLength)
      let held = state.buffers.get(key)
      if (!held || held.buffer.size < size) {
        if (held) retire(device, held.buffer)
        const buffer = device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
        held = { buffer, binding: { buffer } }
        state.buffers.set(key, held)
      }
      writeChanged(device, held.buffer, data, 0, data.length)
      return held.binding
    },
  }
}

/** The atlas, drawn by the view's pass over the pixels of its picture alone (`state.rect`) and laid
 *  there over `target`; nothing where the display holds none of them. */
function drawOverlayAtlas(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  options: OverlayOptions,
  { compute: held, group, rect }: OverlayState,
  entries: readonly GPUBindGroupEntry[],
  target: GPUTextureView,
  displaySize: readonly [number, number],
) {
  if (!rect || !group) return
  const compute = options.program(device).get()!
  // The group is made again only where the pipeline or a resource the view binds moved.
  held.identity.entries[0] = entries as GPUBindGroupEntry[]
  composeGroup(device, held, compute)
  const pass = encoder.beginComputePass({ label: options.label })
  pass.setPipeline(compute)
  pass.setBindGroup(0, held.group!)
  pass.dispatchWorkgroups(ceilDiv(rect.width, 8), ceilDiv(rect.height, 8))
  pass.end()
  layOverlay(device, encoder, options.blitLabel, target, group, rect, displaySize)
}

/**
 * Whether `pipeline` is compiled. One that is not is started, never asked — no image waits for a debug view, the session's first
 * included —, and its compile followed on `device`'s ledger (`followLanding`): `gate` is told once it lands (`CAUSE.programLanded`),
 * so a view at rest is drawn again with the overlay, and a page's read waits for it. A refused one is tried again by its own timer.
 */
function overlayLanded(device: GPUDevice, pipeline: PreparedPipeline<unknown>, gate: LandingGate) {
  if (pipeline.ready) return true
  followLanding(device, pipeline.start(), gate, CAUSE.programLanded)
  return false
}

/** Draws the view over the display image, once its pipelines are compiled; nothing, nothing made, while they are not — the image
 *  drawn without the overlay, no frame held (`overlayLanded`). */
function encodeOverlay(
  states: WeakMap<object, OverlayState>,
  options: OverlayOptions,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  content: (context: OverlayContext) => OverlayContent,
) {
  const { gpu } = rt
  const target = gpu.displayView
  if (!target) return
  // Both followed, whatever the other answers.
  const blit = overlayLanded(device, overlayBlit(device), rt.run.gate),
    compute = overlayLanded(device, options.program(device), rt.run.gate)
  if (!blit || !compute) return
  const state: OverlayState = states.get(rt) ?? {
    text: createTextOverlay(device, rt.run.gate),
    buffers: new Map(),
    compute: heldGroup(),
  }
  states.set(rt, state)
  state.rect = undefined
  const { rows, entries } = content(overlayContext(device, options, state, gpu.displaySize))
  if (entries) drawOverlayAtlas(device, encoder, options, state, entries, target, gpu.displaySize)
  // The figures, as text over the picture.
  state.text.begin(cam)
  rows.forEach(([name, value, colour], at) => {
    const y = TEXT_TOP + at * TEXT_LINE
    state.text.lines.text(name.padEnd(NAME_WIDTH), TEXT_LEFT, y, DEBUG_COLORS.silver)
    state.text.lines.text(value, TEXT_LEFT + (NAME_WIDTH + 1) * 8, y, colour)
  })
  state.text.encode(encoder, target, gpu.displaySize, cam)
}

/**
 * The shared body of the atlas debug views: the figures as text, then the atlas drawn (a compute pass, `program`, entry `mainCs`, writing a texture
 * of the picture's size that is the last binding of its group, dispatched over it alone) and laid over the image there. Each view supplies its pass and its content; this owns
 * the per-runtime state, the texture, the buffers (kept, grown when the data outgrows them), the readiness check and the text.
 */
export function createDebugOverlay(options: OverlayOptions) {
  const states = new WeakMap<object, OverlayState>()
  return {
    /** Gives the view's resources back (`disposeOverlay`); whether it held them. */
    dispose: (owner: WebgpuPagesRuntime) => disposeOverlay(states, owner),
    /** Draws the view over the display image (`encodeOverlay`). */
    encode: (
      rt: WebgpuPagesRuntime,
      device: GPUDevice,
      encoder: GPUCommandEncoder,
      cam: EngineCamera,
      content: (context: OverlayContext) => OverlayContent,
    ) => encodeOverlay(states, options, rt, device, encoder, cam, content),
  }
}
