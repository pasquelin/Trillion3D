import { CAUSE } from '../../../diagnostic/why/names.ts'
import { WATER_CAUSTICS_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { createCachedGroup } from '../../../gpu/bind/cachedGroup.ts'
import {
  computeStorageTextureEntry,
  computeTextureEntry,
  computeSamplerEntry,
  computeUniformEntry,
  namedEntries,
  namedGroup,
} from '../../../gpu/core/computeBindings.ts'
import { moduleStageOver } from '../../../gpu/core/computeStages.ts'
import { commitOnSubmit, retire } from '../../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { arrayLevelView, arrayView, layerLevelView } from '../../../gpu/core/textureViews.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { compiledOrSwapped } from '../../../lighting/deferred/compileLedger.ts'
import { preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { ProgramSet } from '../../../lighting/deferred/programSet.ts'
import type { MaskContributor, PagedShadowProjectionLight } from '../../shadows/engine.ts'
import { STAGE } from '../waterLayout.ts'
import { planCaustics, type CausticPlan, type CausticView } from './causticPlan.ts'
import { causticDrawShader, causticLayShader, causticLevelShader } from './causticsWgsl.ts'
import {
  CAUSTIC_DRAW_BINDINGS as D,
  CAUSTIC_LAY_BINDINGS as L,
  CAUSTIC_LEVEL_BINDINGS as M,
  CAUSTIC_MAP_FLOATS,
  CAUSTIC_MAP_FORMAT,
  CAUSTIC_MAP_LEVELS,
  CAUSTIC_MAP_SIDE,
  CAUSTIC_MAP_TEXTURE,
  CAUSTIC_SAMPLES_TEXTURE,
  CAUSTIC_QUADS,
  CAUSTIC_SAMPLES,
  CAUSTIC_SLICES,
  CAUSTIC_VIEW_AT,
  CAUSTIC_VIEW_FLOATS,
  CAUSTIC_WINDOWS,
} from './layout.ts'

const LABEL = WATER_CAUSTICS_PASS
const ADD: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }

/** The indices of the drawn grid's triangles, two a quad. */
function gridIndices() {
  const side = CAUSTIC_QUADS + 1,
    out = new Uint16Array(CAUSTIC_QUADS * CAUSTIC_QUADS * 6)
  let at = 0
  for (let row = 0; row < CAUSTIC_QUADS; row++)
    for (let column = 0; column < CAUSTIC_QUADS; column++) {
      const corner = row * side + column
      out[at++] = corner
      out[at++] = corner + 1
      out[at++] = corner + side
      out[at++] = corner + 1
      out[at++] = corner + side + 1
      out[at++] = corner + side
    }
  return out
}

const drawStage = (device: GPUDevice, layout: GPUBindGroupLayout) => {
  const module = device.createShaderModule({ label: LABEL, code: causticDrawShader() })
  return preparedPipeline(device, {
    label: LABEL,
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: 'vsCaustic' },
    fragment: {
      module,
      entryPoint: 'fsCaustic',
      targets: [{ format: CAUSTIC_MAP_FORMAT, blend: { color: ADD, alpha: ADD } }],
    },
    primitive: { topology: 'triangle-list' },
    multisample: { count: CAUSTIC_SAMPLES },
  })
}

/** The programs of the caustics, one set a device, with the layouts of their groups and the grid's indices. */
const kitOf = oncePerDevice((device: GPUDevice) => {
  const layoutOf = (name: string, entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label: `${LABEL} ${name}`, entries })
  const stage = (layout: GPUBindGroupLayout, code: string, entry: string) =>
    moduleStageOver(
      device,
      [layout],
      device.createShaderModule({ label: LABEL, code }),
      entry,
      LABEL,
    )
  const drawLayout = layoutOf('draw', [
    { binding: D.map, visibility: STAGE.vertex, buffer: { type: 'uniform' } },
    { binding: D.waves, visibility: STAGE.vertex, buffer: { type: 'read-only-storage' } },
  ])
  const levelLayout = layoutOf('level', [
    computeTextureEntry(M.finer, 'unfilterable-float', '2d-array'),
    computeStorageTextureEntry(M.coarser, CAUSTIC_MAP_FORMAT, 'write-only', '2d-array'),
  ])
  const layLayout = layoutOf('lay', [
    computeUniformEntry(L.map),
    computeUniformEntry(L.view),
    computeTextureEntry(L.depth, 'depth'),
    computeTextureEntry(L.caustics, 'float', '2d-array'),
    computeSamplerEntry(L.linear),
    computeStorageTextureEntry(L.sunMask, 'r32float', 'read-write', '2d-array'),
  ])
  const draw = drawStage(device, drawLayout),
    level = stage(levelLayout, causticLevelShader(), 'csCausticLevel'),
    lay = stage(layLayout, causticLayShader(), 'csCausticLay')
  const list = gridIndices()
  const indices = device.createBuffer({
    label: `${LABEL} grid`,
    size: list.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(indices, 0, list)
  return {
    drawLayout,
    levelLayout,
    layLayout,
    draw,
    level,
    lay,
    indices,
    count: list.length,
    programs: new ProgramSet(LABEL, [draw, level, lay]),
  }
})
type Kit = ReturnType<typeof kitOf>

/** What a view keeps of its caustics: the map and its samples, the uniforms, the waves, and what they were last written
 *  from. `revision` moves with every word the pass reads; `drawn` is the one of the map's words the map was drawn from. */
interface Held extends CausticPlan {
  readonly device: GPUDevice
  readonly texture: GPUTexture
  readonly samples: GPUTexture
  readonly mapBuffer: GPUBuffer
  readonly viewBuffer: GPUBuffer
  waveBuffer: GPUBuffer | undefined
  readonly sent: { map: Float32Array; view: Float32Array; waves: Float32Array }
  readonly passes: GPURenderPassDescriptor[]
  readonly levels: GPUBindGroup[]
  readonly whole: GPUTextureView
  readonly drawGroup: ReturnType<typeof createCachedGroup>
  readonly layGroup: ReturnType<typeof createCachedGroup>
  mapRevision: number
  revision: number
  drawn: number
}

const views = new WeakMap<object, Held>()

function makeHeld(device: GPUDevice, kit: Kit): Held {
  const texture = device.createTexture({
    label: `${LABEL} map`,
    ...CAUSTIC_MAP_TEXTURE,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.STORAGE_BINDING,
  })
  const samples = device.createTexture({
    label: `${LABEL} samples`,
    ...CAUSTIC_SAMPLES_TEXTURE,
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })
  const view = samples.createView()
  return {
    device,
    texture,
    samples,
    mapBuffer: uniformBuffer(device, `${LABEL} map`, CAUSTIC_MAP_FLOATS * 4),
    viewBuffer: uniformBuffer(device, `${LABEL} view`, CAUSTIC_VIEW_FLOATS * 4),
    waveBuffer: undefined,
    map: new Float32Array(CAUSTIC_MAP_FLOATS),
    view: new Float32Array(CAUSTIC_VIEW_FLOATS),
    waves: new Float32Array(0),
    origin: new Float64Array(2),
    sent: {
      map: new Float32Array(CAUSTIC_MAP_FLOATS),
      view: new Float32Array(CAUSTIC_VIEW_FLOATS),
      waves: new Float32Array(0),
    },
    passes: Array.from({ length: CAUSTIC_WINDOWS }, (_, layer) => ({
      label: LABEL,
      colorAttachments: [
        {
          view,
          resolveTarget: layerLevelView(texture, layer, 0),
          loadOp: 'clear',
          storeOp: 'discard',
          clearValue: [0, 0, 0, 0],
        },
      ],
    })),
    levels: Array.from({ length: CAUSTIC_MAP_LEVELS - 1 }, (_, level) =>
      namedGroup(device, kit.levelLayout, M, {
        finer: arrayLevelView(texture, level),
        coarser: arrayLevelView(texture, level + 1),
      }),
    ),
    whole: arrayView(texture),
    drawGroup: createCachedGroup(),
    layGroup: createCachedGroup(),
    mapRevision: 0,
    revision: 0,
    drawn: 0,
  }
}

/** Sends `next` to `buffer` where it moved since `sent`; whether it did. */
function follow(
  device: GPUDevice,
  buffer: GPUBuffer,
  sent: Float32Array,
  next: Float32Array<ArrayBuffer>,
) {
  if (sameValues(sent, next)) return false
  sent.set(next)
  device.queue.writeBuffer(buffer, 0, next)
  return true
}

/** The planned words sent where they moved, the revisions moved with them. */
function sendPlan(held: Held) {
  const { device, sent } = held
  if (sent.waves.length !== held.waves.length || !held.waveBuffer) {
    if (held.waveBuffer) retire(device, held.waveBuffer)
    held.waveBuffer = device.createBuffer({
      label: `${LABEL} waves`,
      size: held.waves.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
    // No float equals a NaN: the first words are always sent.
    sent.waves = new Float32Array(held.waves.length).fill(NaN)
  }
  const waves = follow(device, held.waveBuffer, sent.waves, held.waves),
    map = follow(device, held.mapBuffer, sent.map, held.map),
    view = follow(device, held.viewBuffer, sent.view, held.view)
  if (waves || map) held.mapRevision++
  if (waves || map || view) held.revision++
}

/** Draws the map's windows and their levels, where what they are drawn from moved since. */
function drawMap(encoder: GPUCommandEncoder, kit: Kit, held: Held) {
  const { mapRevision } = held
  if (held.drawn === mapRevision) return
  const group = held.drawGroup(held.device, kit.drawLayout, [held.mapBuffer, held.waveBuffer], () =>
    namedEntries(D, {
      map: { buffer: held.mapBuffer },
      waves: { buffer: held.waveBuffer! },
    }),
  )
  const slices = CAUSTIC_SLICES.length
  for (let window = 0; window < CAUSTIC_WINDOWS; window++) {
    const pass = encoder.beginRenderPass(held.passes[window]!)
    pass.setPipeline(kit.draw.get()!)
    pass.setBindGroup(0, group)
    pass.setIndexBuffer(kit.indices, 'uint16')
    pass.drawIndexed(kit.count, slices, 0, 0, window * slices)
    pass.end()
  }
  // An image dropped before its submit leaves the map undrawn.
  commitOnSubmit(encoder, () => void (held.drawn = mapRevision))
}

const LAY_PASS: GPUComputePassDescriptor = { label: LABEL }

/** The levels of a map just drawn, then the lay into the sun's layer of `sunMask`. */
function lay(
  encoder: GPUCommandEncoder,
  kit: Kit,
  held: Held,
  depth: GPUTextureView,
  sunMask: GPUTextureView,
) {
  const pass = encoder.beginComputePass(LAY_PASS)
  if (held.drawn !== held.mapRevision) {
    pass.setPipeline(kit.level.get()!)
    for (let level = 1; level < CAUSTIC_MAP_LEVELS; level++) {
      const groups = ceilDiv(CAUSTIC_MAP_SIDE >> level, 8)
      pass.setBindGroup(0, held.levels[level - 1]!)
      pass.dispatchWorkgroups(groups, groups, CAUSTIC_WINDOWS)
    }
  }
  const words = CAUSTIC_VIEW_AT.rect,
    rect = new Uint32Array(held.view.buffer, words * 4, 4)
  pass.setPipeline(kit.lay.get()!)
  pass.setBindGroup(
    0,
    held.layGroup(held.device, kit.layLayout, [depth, sunMask], () =>
      namedEntries(L, {
        map: { buffer: held.mapBuffer },
        view: { buffer: held.viewBuffer },
        depth,
        caustics: held.whole,
        linear: postSamplers(held.device).mipped,
        sunMask,
      }),
    ),
  )
  pass.dispatchWorkgroups(ceilDiv(rect[2]! - rect[0]!, 8), ceilDiv(rect[3]! - rect[1]!, 8))
  pass.end()
}

/** The contributor of a view: its map drawn and laid once the suns' shadows are complete. */
function contributorOf(kit: Kit, held: Held, given: { depth: GPUTextureView }): MaskContributor {
  return {
    sun(encoder, _lights, _suns, sunMask) {
      drawMap(encoder, kit, held)
      lay(encoder, kit, held, given.depth, sunMask)
    },
    get holdKey() {
      return held.revision
    },
  }
}
const contributors = new WeakMap<
  Held,
  { given: { depth: GPUTextureView }; contributor: MaskContributor }
>()

/**
 * THE CAUSTICS OF THE IMAGE, a contributor to the suns' mask (`MaskContributor`): the light the waves gather and spread on
 * the floor under them multiplies the shadow of the first sun, which weighs that sun's direct light alone. So a floor in
 * shadow stays dark, the other lights stay as they are, and no lighting program changes. None — nothing drawn, nothing
 * held by the projection — where no sun is projected, the view shows no water that moves, or the programs are not there yet.
 */
export function causticContributor(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  projection: Float64Array,
  lights: readonly PagedShadowProjectionLight[],
): MaskContributor | undefined {
  // Off, the default: nothing is made, and what an earlier image made is given back.
  if (!readThinWaterSetting(rt, 'thinWaterCaustics')) {
    releaseCaustics(rt.gpu)
    return undefined
  }
  const sun = lights[0],
    depth = rt.gpu.depthView
  if (sun?.type !== 'directional' || !depth) return undefined
  const kit = kitOf(device)
  if (!compiledOrSwapped(device, kit.programs, rt.run.gate, CAUSE.programLanded)) return undefined
  const key = viewKey(rt.gpu)
  let held = views.get(key)
  if (held?.device !== device) views.set(key, (held = makeHeld(device, kit)))
  const view: CausticView = {
    items: rt.blendState.waterItems,
    cam,
    projection,
    sun: sun.direction,
    layer: 0,
    width: rt.gpu.targetSize[0],
    height: rt.gpu.targetSize[1],
    fadeDepth: readThinWaterSetting(rt, 'thinWaterCausticsDepth'),
  }
  if (!planCaustics(held, view)) return undefined
  sendPlan(held)
  let own = contributors.get(held)
  if (!own) {
    const given = { depth }
    contributors.set(held, (own = { given, contributor: contributorOf(kit, held, given) }))
  }
  own.given.depth = depth
  return own.contributor
}

/** The caustics a view holds given back, retired with the image that may still name them. Whether it held any. */
export function releaseCaustics(gpu: Parameters<typeof viewKey>[0]) {
  const key = viewKey(gpu),
    held = views.get(key)
  if (!held) return false
  for (const resource of [held.texture, held.samples, held.mapBuffer, held.viewBuffer])
    retire(held.device, resource)
  if (held.waveBuffer) retire(held.device, held.waveBuffer)
  views.delete(key)
  return true
}
