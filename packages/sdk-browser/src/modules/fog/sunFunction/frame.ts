import { alignUp, ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { readLightPatternSetting as read } from '../../../../../sdk-core/src/contracts/lightPatternOptions.ts'
import { volumetricFogKnobs } from '../../../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import type { ResolvedVolumetricFog } from '../../../../../sdk-core/src/scene/core/fogVolumetric.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { FOG_SUN_LIGHT_PATTERN_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { fogSettingsOf } from '../../../frame/render/fogSettings.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { shiningSunSlot } from '../../../frame/backend/state/lights.ts'
import { forgetGroup, heldGroup, type HeldGroup } from '../../../gpu/bind/bindIdentity.ts'
import { computeUniformEntry } from '../../../gpu/core/computeBindings.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { oncePerSharedDevice } from '../../../gpu/core/deviceTenure.ts'
import { standInTexture } from '../../../gpu/core/standIns.ts'
import {
  fullscreenDescriptor,
  preparedPipeline,
  type PreparedPipeline,
} from '../../../lighting/deferred/fullscreen.ts'
import { programSwapped } from '../../../lighting/deferred/compileLedger.ts'
import {
  lightPatternDisabledOf,
  lightPatternFadeOf,
} from '../../../../../sdk-core/src/scene/light/lightPattern.ts'
import {
  lightAxesOf,
  STANDALONE_LIGHT_BYTES,
  writeStandaloneLight,
} from '../../../lighting/lightPattern/entries.ts'
import { lightPatternsDrawn, wearing } from '../../lightPatterns/engine.ts'
import { mapLayoutEntries } from '../../../lighting/lightPattern/maps.ts'
import {
  readyMaterial,
  type ReadyMaterial,
} from '../../../lighting/surfaceAtlas/lighting/standaloneMask.ts'
import {
  STANDALONE_MASK_GIVEN_BINDING,
  standaloneMaskBytes,
  standaloneMaskMapped,
  type StandaloneMaskProgram,
} from '../../../lighting/surfaceAtlas/lighting/standaloneMaskWgsl.ts'
import { cellGrid, historyHorizon } from '../../../lighting/fog/layout.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import {
  frustumSliceSphere,
  SUN_FOG_VIEW_FLOATS,
  sunFogSide,
  writeSunFogView,
  type SunFogCamera,
  type SunFogSphere,
  type Vec3,
} from './plan.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import { sunFogRenderWgsl } from './renderWgsl.ts'
import { SUN_FOG_VIEW_BINDING } from './viewWgsl.ts'
import { viewState } from '../../../frame/backend/state/viewState.ts'
import { clockMoves } from '../../../materials/graph/clocks.ts'

/**
 * THE SUN'S LIGHT PATTERN FOR THE VOLUMETRIC FOG, drawn into a texture of the fog's own where the atlas does not hold it (the setting
 * `lightPatternFog` off, the atlas not made, a limit that left the sun out): once an image, before the volume is built, when the sun
 * the volume lights wears a light pattern material and the view draws light patterns. The texture is a single grey channel
 * (`SUN_FOG_FORMAT`), its side and the sphere it covers made by `plan.ts`, its texels drawn by the material's own program
 * (`renderWgsl.ts`). The volume's scatter reads it with the view block (`sunFogResources`, `readWgsl.ts`); an image that draws none
 * gives it the stand-in texture and a block that says it is not drawn. A material whose program is compiling leaves the sun plain,
 * no frame held after the session's first image, its landing drawing the view again (`programSwapped`); one whose maps are not in the
 * colour atlas yet leaves it plain for that image, which is then drawn again, as is one whose graph reads a clock that moved since the
 * view's last image (`sunFogWaiting`). A function drawn with other content than the image before — another material, one
 * written, another program, or after an image that drew none (its program, its maps or the material graph's compiler arrived) —, or
 * none drawn after one was, is taken in by the volume over its history's horizon (`historyHorizon`): the view is drawn again till then
 * (`settling`), never its history cut, which would pop. The clocks a graph reads restart none of it.
 */

/** The format of the texture: one 8-bit channel, filtered. */
const SUN_FOG_FORMAT: GPUTextureFormat = 'r8unorm'

/** The program of a material: its bind group layout and its pipeline, compiled off the frame. */
interface Program {
  readonly layout: GPUBindGroupLayout
  readonly pipeline: PreparedPipeline<GPURenderPipeline>
}

/** What a view keeps of the sun's light pattern for the fog: each view reads its own, as its own sun and camera draw it. */
interface SunFog {
  readonly device: GPUDevice
  /** The view block (`SunFogView`), read by the pass that draws the texture and by the volume. */
  readonly viewBuffer: GPUBuffer
  texture?: GPUTexture
  view?: GPUTextureView
  side: number
  /** The sun's block and its material's, and the bytes it holds. */
  given?: GPUBuffer
  givenBytes: number
  /** What the last draw was made of, kept to draw again only when the image brings something else: the bytes of the sun's block and its
   *  material's, the view block, and the pipeline, none where nothing was drawn since the material's block was made. The arrays the next
   *  image writes (`next`) take turns with the held ones, so none is made new for an image. */
  readonly held: {
    data: Uint8Array<ArrayBuffer>
    view: Float32Array<ArrayBuffer>
    pipeline: GPURenderPipeline | undefined
  }
  readonly next: { data: Uint8Array<ArrayBuffer>; view: Float32Array<ArrayBuffer> }
  /** Whether the program of a material is compiled, as the material asks it (`readyMaterial`), one that is not swapped in
   *  (`programSwapped`): asked for the session's first image, started after it, no frame held, a page's read waiting for it and its
   *  landing telling the frame gate. Made once with the state. */
  readonly compiled: (program: StandaloneMaskProgram) => boolean
  /** Whether the image's program compiles (`compiled`): its landing draws the view again, the hold need not (`sunFogWaiting`). */
  compiling: boolean
  /** The bind group of the last draw and the resources it was made of. */
  readonly group: HeldGroup
  /** The image the texture was last drawn for (`WebgpuRunState.frame`), −1 for none: an image the pass did not run reads the stand-in, never a texture of an earlier one. And whether the last image left the sun's function not ready —
   *  its program or its maps —: such an image is drawn again. */
  drawn: number
  waiting: boolean
  /** The clocks the graph of the function the last image drew reads (`timeReadOf`), 0 for none: the next hold asks whether one moved since
   *  the view's last image (`sunFogWaiting`). */
  animated: number
  /** What the last image drew the function with — its material, the material's version, the pipeline —, none where it drew none
   *  (`followShown`). */
  shown?: {
    readonly material: Material
    readonly version: number
    readonly pipeline: GPURenderPipeline
  }
  /** The images after this one the volume still takes a change of the function in over (`followShown`): each is drawn
   *  (`sunFogWaiting`). */
  settling: number
}

/** What each view keeps, made at the first image of a view whose sun wears a light pattern; let go of with the view, or once the
 *  volume took in that its sun wears none (`drawNone`). */
const states = viewState<SunFog>((state) => {
  if (state.texture) retire(state.device, state.texture)
  retire(state.device, state.viewBuffer)
  if (state.given) retire(state.device, state.given)
})

/** What the view of `gpu` keeps of the sun's light pattern for the fog given back, retired with
 *  the image that may still name it — the fog's stop (`../release.ts`) —: whether it held any. The
 *  next image whose sun wears one makes it again. */
export const releaseSunFogView = (gpu: { viewKey?: object }) => states.release(gpu)

/** What the volume reads where a view draws none, shared by every view of a device: the stand-in texture and a block of zeros, which says nothing is drawn. */
const nothingDrawn = oncePerSharedDevice((device) => ({
  view: standInTexture(
    device,
    'Trillion3D fog sun light pattern stand-in',
    SUN_FOG_FORMAT,
  ).createView(),
  block: device.createBuffer({
    label: 'Trillion3D fog sun light pattern not drawn',
    size: SUN_FOG_VIEW_FLOATS * 4,
    usage: GPUBufferUsage.UNIFORM,
  }),
}))

function stateOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let state = states.get(rt.gpu)
  if (!state) {
    const made: SunFog = {
      device,
      viewBuffer: device.createBuffer({
        label: 'Trillion3D fog sun light pattern view',
        size: SUN_FOG_VIEW_FLOATS * 4,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
      held: {
        data: new Uint8Array(0),
        view: new Float32Array(SUN_FOG_VIEW_FLOATS),
        pipeline: undefined,
      },
      next: { data: new Uint8Array(0), view: new Float32Array(SUN_FOG_VIEW_FLOATS) },
      compiled: (p) => {
        made.compiling = !programSwapped(device, programOf(device, p).pipeline, rt.run.gate)
        return !made.compiling
      },
      compiling: false,
      side: 0,
      givenBytes: 0,
      group: heldGroup(),
      drawn: -1,
      waiting: false,
      animated: 0,
      settling: 0,
    }
    states.set(rt.gpu, (state = made))
  }
  return state
}

/** The key of a plain material's program, by whether it reads its map. */
const plainKey = (mapped: boolean) => (mapped ? 'plain|true' : 'plain|false')

/** The programs of a device, kept beyond the views that draw them — a view gives its state back when its sun stops wearing a
 *  function, and wearing one again finds them compiled —: a plain material's by whether it reads its map, a graph's by its compiled
 *  program, held weakly, an edit's going with the graph. */
const programs = oncePerDeviceKey((_device: GPUDevice, _of: object | string) => ({
  made: undefined as Program | undefined,
}))

/** The program of a material over the texture on `device` (`programs`): its layout (the sun's block and the material's, the maps'
 *  where it reads any, the view), its pipeline. */
function programOf(device: GPUDevice, p: StandaloneMaskProgram) {
  const held = programs(device, p.graph ?? plainKey(p.mapped))
  let program = held.made
  if (!program) {
    const label = `Trillion3D fog sun light pattern ${p.graph ? 'graph' : plainKey(p.mapped)}`
    const layout = device.createBindGroupLayout({
      entries: [
        computeUniformEntry(
          STANDALONE_MASK_GIVEN_BINDING,
          { minBindingSize: standaloneMaskBytes(p) },
          GPUShaderStage.FRAGMENT,
        ),
        ...(standaloneMaskMapped(p) ? mapLayoutEntries() : []),
        computeUniformEntry(SUN_FOG_VIEW_BINDING, {}, GPUShaderStage.FRAGMENT),
      ],
    })
    const module = device.createShaderModule({ label, code: sunFogRenderWgsl(p) })
    const targets = [{ format: SUN_FOG_FORMAT }]
    const pipeline = preparedPipeline(
      device,
      fullscreenDescriptor(device, module, layout, 'sunTexel', targets, label),
    )
    held.made = program = { layout, pipeline }
  }
  return program
}

/** The camera as the bounds read it (`cameraOf`), the cells of the volume (`volumeCells`), the slice's sphere
 *  (`frustumSliceSphere`) and the fade of the sun's function (`writeNext`), rewritten in place by each image. */
const bounds = frameRecord({
  eye: new Float64Array(3) as ArrayLike<number>,
  right: [0, 0, 0] as [number, number, number],
  up: [0, 0, 0] as [number, number, number],
  forward: [0, 0, 0] as [number, number, number],
  scaleX: 1,
  scaleY: 1,
  offsetX: 0,
  offsetY: 0,
  perspective: true,
})
const cells: [number, number, number] = [0, 0, 0]
const cellsGrid = { x: 0, y: 0, z: 0, pixelSize: 0 }
const sphere: SunFogSphere = { centre: [0, 0, 0], radius: 0 }
const fade = { distance: 0, disabled: 0 }

/** The camera as the bounds read it, written into its record. */
function cameraOf({ eye, world, projection, perspective }: EngineCamera): SunFogCamera {
  bounds.eye = eye
  bounds.right[0] = world[0]!
  bounds.right[1] = world[1]!
  bounds.right[2] = world[2]!
  bounds.up[0] = world[4]!
  bounds.up[1] = world[5]!
  bounds.up[2] = world[6]!
  bounds.forward[0] = -world[8]!
  bounds.forward[1] = -world[9]!
  bounds.forward[2] = -world[10]!
  bounds.scaleX = projection[0]!
  bounds.scaleY = projection[5]!
  // A perspective projection's third column shifts the field, its sign the opposite of an offset of the field; an orthographic one is
  // shifted by its translation, in the sign of the offset.
  bounds.offsetX = perspective === 1 ? -projection[8]! : projection[12]!
  bounds.offsetY = perspective === 1 ? -projection[9]! : projection[13]!
  bounds.perspective = perspective === 1
  return bounds
}

/** The sun the volume lights, where it shines (`shiningSunSlot`: none while the lights are off), wears a light pattern this view
 *  draws (`lightPatternsDrawn`: the light patterns module runs) and the atlas gives the volume none of it. */
function sunWithoutAtlas(rt: WebgpuPagesRuntime) {
  const slot = shiningSunSlot(rt.lights)
  if (slot < 0 || !lightPatternsDrawn(rt)) return undefined
  const frame = rt.lights.lightPattern
  const inAtlas =
    !!frame?.active && read(rt, 'lightPatternFog') && (frame.plan?.entryOf[slot] ?? 0) > 0
  if (inAtlas) return undefined
  for (const light of wearing(rt)) if (light.slot === slot) return light
  return undefined
}

/** The cells of the volume along each axis of the view, as the volume's grid cuts it (`cellGrid`), written into their record. */
function volumeCells(rt: WebgpuPagesRuntime, cell: number, slices: number): Vec3 {
  const width = rt.gpu.targetSize[0],
    height = rt.gpu.targetSize[1]
  const grid = cellGrid(width, height, cell, slices, undefined, cellsGrid)
  cells[0] = Math.min(ceilDiv(width, grid.pixelSize), grid.x)
  cells[1] = Math.min(ceilDiv(height, grid.pixelSize), grid.y)
  cells[2] = grid.z
  return cells
}

/** The texture at `side` texels, made again when the side moved. */
function fitTexture(state: SunFog, side: number) {
  if (state.texture && state.side === side) return state.view!
  if (state.texture) retire(state.device, state.texture)
  state.texture = state.device.createTexture({
    label: 'Trillion3D fog sun light pattern',
    size: [side, side],
    format: SUN_FOG_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  state.side = side
  return (state.view = state.texture.createView())
}

/** The buffer for a sun's block and its material's of `bytes`, made again when it grows. */
function fitGiven(state: SunFog, bytes: number) {
  if (state.given && state.givenBytes >= bytes) return state.given
  if (state.given) retire(state.device, state.given)
  state.givenBytes = alignUp(bytes, 16)
  state.held.pipeline = undefined
  return (state.given = state.device.createBuffer({
    label: 'Trillion3D fog sun light pattern material',
    size: state.givenBytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  }))
}

/** The bind group of a draw over `layout`, `given` at `bytes` and the maps' `maps`, made again only when one of them moved
 *  (`heldGroup`). */
function groupFor(
  state: SunFog,
  layout: GPUBindGroupLayout,
  given: GPUBuffer,
  bytes: number,
  maps: readonly GPUBindGroupEntry[],
) {
  const kept = state.group
  const { next } = kept.identity
  next.length = 3 + maps.length
  next[0] = layout
  next[1] = given
  next[2] = bytes
  for (let i = 0; i < maps.length; i++) next[3 + i] = maps[i]!.resource
  if (kept.identity.moved())
    kept.group = state.device.createBindGroup({
      layout,
      entries: [
        { binding: STANDALONE_MASK_GIVEN_BINDING, resource: { buffer: given, size: bytes } },
        ...maps,
        { binding: SUN_FOG_VIEW_BINDING, resource: { buffer: state.viewBuffer } },
      ],
    })
  return kept.group!
}

/**
 * Draws the sun's light pattern for the volume of this image, where `medium` is the volume it builds: the texture, and the view block
 * the volume reads it by. Nothing is drawn, and the block says so, where there is no volume, the sun wears no light pattern the view
 * draws, or the atlas holds the sun's for the volume.
 */
export function encodeSunFogFunction(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  medium: ResolvedVolumetricFog | undefined,
) {
  const sun = medium && sunWithoutAtlas(rt)
  // A view whose sun wears none has no state: the volume reads the shared stand-in and its block of zeros (`sunFogResources`).
  if (!sun) return void drawNone(rt)
  const state = stateOf(rt, device)
  const wasWaiting = state.waiting
  beginImage(state)
  const { material, light } = sun
  const camera = cameraOf(cam)
  const axes = lightAxesOf(light)
  const fog = fogSettingsOf(rt)
  const knobs = volumetricFogKnobs(fog.volumetricFogQuality)!
  const side = sunFogSide(
    camera,
    axes.forward,
    volumeCells(rt, knobs.cellSize, knobs.sliceCount),
    read(rt, 'lightPatternFogSupersample'),
    device.limits.maxTextureDimension2D,
  )
  const ready = readyMaterial(rt, material, state.compiled, side)
  if (ready === 'waits' || !ready) {
    // An image whose function is not ready draws none (the volume reads the stand-in and a block that says so, as a sun with no function),
    // never a projection of an older camera; one whose maps are on their way is drawn again, one whose program compiles or whose graph
    // waits for the material graph's compiler is not: the landing, or the arrival, draws the view again.
    state.waiting = !ready && !state.compiling
    return void followShown(state, material, undefined, fog)
  }
  const slice = frustumSliceSphere(camera, 0, medium.farEnd, sphere)
  writeNext(state, ready, light, axes, side, cam.eye, slice)
  const textureMade = !state.texture || state.side !== side
  drawSunFog(state, encoder, ready, fitTexture(state, side), textureMade || wasWaiting)
  state.drawn = rt.run.frame
  state.waiting = !ready.warm
  // The clocks its graph reads, which the next hold asks whether they moved (`sunFogWaiting`).
  state.animated = ready.program.graph?.animated ?? 0
  followShown(state, material, state.held.pipeline, fog)
}

/** What an image of the view starts from: nothing drawn, nothing waiting nor compiling, no clock read, one image fewer to settle. */
function beginImage(state: SunFog) {
  state.drawn = -1
  state.waiting = state.compiling = false
  state.animated = 0
  if (state.settling > 0) state.settling--
}

/** An image of a view whose sun wears no function any more — it lost its function, the light patterns module stopped, the atlas
 *  holds it now, no volume is built —: the texture and the material's block are given back at once; the function the last image
 *  drew going, the volume takes the stand-in in over its history's horizon, the view drawn again till then (`followShown`), and the
 *  view block goes with the rest of the state once it is taken in. */
function drawNone(rt: WebgpuPagesRuntime) {
  const state = states.get(rt.gpu)
  if (!state) return
  beginImage(state)
  if (state.texture) retire(state.device, state.texture)
  if (state.given) retire(state.device, state.given)
  state.texture = state.view = state.given = state.held.pipeline = undefined
  forgetGroup(state.group)
  state.side = state.givenBytes = 0
  if (state.shown) followShown(state, undefined, undefined, fogSettingsOf(rt))
  if (state.settling === 0) states.release(rt.gpu)
}

/** The sun's block and its material's, and the view block, that the function `ready` is drawn from this image, into `state.next`. */
function writeNext(
  state: SunFog,
  ready: ReadyMaterial,
  light: Parameters<typeof writeStandaloneLight>[2],
  axes: ReturnType<typeof lightAxesOf>,
  side: number,
  eye: EngineCamera['eye'],
  slice: SunFogSphere,
) {
  const { next } = state
  const bytes = standaloneMaskBytes(ready.program)
  if (next.data.length !== bytes) next.data = new Uint8Array(bytes)
  next.data.fill(0)
  writeStandaloneLight(next.data.buffer, 0, light, 0)
  next.data.set(ready.bytes, STANDALONE_LIGHT_BYTES)
  fade.distance = lightPatternFadeOf(light)
  fade.disabled = lightPatternDisabledOf(light)
  writeSunFogView(next.view, slice, axes, side, true, eye, fade)
}

/** The function this image drew from `material` with `pipeline`, none where it drew none: other content than the last image's —
 *  another material, one written, another program, drawn where none was or none where one was — has the volume take it in over its
 *  history's horizon (`settling`); the clocks a graph reads, which write its block anew each image, are none of it. */
function followShown(
  state: SunFog,
  material: Material | undefined,
  pipeline: GPURenderPipeline | undefined,
  fog: Parameters<typeof historyHorizon>[0],
) {
  const { shown } = state
  const same =
    pipeline && material
      ? shown?.material === material &&
        shown.version === material.version &&
        shown.pipeline === pipeline
      : !shown
  if (same) return
  state.shown = pipeline && material && { material, version: material.version, pipeline }
  state.settling = historyHorizon(fog) - 1
}

/** Draws the texture of the function `ready` into `view` from the block and the view `state.next` holds, where the last draw was made of
 *  another sun, material, view or program, or `again` asks it (a texture made anew, an image left waiting). */
function drawSunFog(
  state: SunFog,
  encoder: GPUCommandEncoder,
  ready: ReadyMaterial,
  view: GPUTextureView,
  again: boolean,
) {
  const { layout, pipeline: prepared } = programOf(state.device, ready.program)
  const pipeline = prepared.get()!
  const { next, held } = state
  // The block's bytes, which the image sized `next` to (`standaloneMaskBytes`).
  const bytes = next.data.length
  const given = fitGiven(state, bytes)
  const unchanged =
    !again &&
    held.pipeline === pipeline &&
    sameValues(held.data, next.data) &&
    sameValues(held.view, next.view)
  if (unchanged) return
  state.device.queue.writeBuffer(given, 0, next.data)
  state.device.queue.writeBuffer(state.viewBuffer, 0, next.view)
  attachment.view = view
  const pass = encoder.beginRenderPass(passDescriptor)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, groupFor(state, layout, given, bytes, ready.entries))
  pass.draw(3)
  pass.end()
  // The arrays the image wrote are held, the held ones written by the next image.
  const { data, view: block } = held
  held.data = next.data
  held.view = next.view
  held.pipeline = pipeline
  next.data = data
  next.view = block
}

/** The colour attachment of the pass that draws the texture and its descriptor, rewritten in place by each draw. */
const attachment: GPURenderPassColorAttachment = {
  view: undefined as unknown as GPUTextureView,
  loadOp: 'clear',
  storeOp: 'store',
  clearValue: [1, 1, 1, 1],
}
const passDescriptor = frameRecord<GPURenderPassDescriptor>({
  label: FOG_SUN_LIGHT_PATTERN_PASS,
  colorAttachments: [attachment],
})

/** What the volume reads the sun's light pattern by this image (`sunFogResources`), rewritten in place. */
const resources = frameRecord({} as { view: GPUTextureView; block: GPUBuffer })

/** The texture the volume reads the sun's light pattern from and its view block: the stand-in and a block that says nothing is drawn, where this image drew none.
 *  The one record, rewritten at each call. */
export function sunFogResources(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const state = states.get(rt.gpu)
  if (state?.drawn === rt.run.frame) {
    resources.view = state.view!
    resources.block = state.viewBuffer
    return resources
  }
  const none = nothingDrawn(device)
  resources.view = none.view
  resources.block = none.block
  return resources
}

/** Whether the last image left the sun's light pattern for the volume waiting for its maps, or not yet read at the detail it shows, drew one
 *  whose graph reads a clock that moved since the view's last image (`clockMoves`: not a paused world's, nor while a reference stands them),
 *  or one the volume still takes in (`settling`), asked by the hold itself: such an image is drawn again, never held. */
export function sunFogWaiting(rt: WebgpuPagesRuntime) {
  const state = states.get(rt.gpu)
  return !!state && (state.waiting || state.settling > 0 || clockMoves(rt, state.animated))
}
