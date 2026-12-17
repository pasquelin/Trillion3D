import type { Material } from '../../../../../../sdk-core/src/world/material/material.ts'
import { GRASS_BLADES_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import { computeTextureEntry, computeUniformEntry } from '../../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { loadedAttachment } from '../../../../gpu/core/passTargets.ts'
import type { UniformBlock } from '../../../../gpu/core/uniformBlock.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { transformPointRow } from '../../../../../../math/src/vector/vector.ts'
import { preparedFullscreenCode } from '../../../../lighting/deferred/fullscreen.ts'
import { SURFACE_COLOURS_FORMAT } from '../../../../materials/surface/surfaceOutputs.ts'
import { reliefOf } from '../../../../session/world/materials/relief.ts'
import {
  displacementRange,
  displacementReach,
} from '../../../../visibility/tessellation/numbers.ts'
import { boxRect } from '../../../effects/engine.ts'
import type { GrassBladesEntry } from '../bladesStore.ts'
import type { CheckedBlades } from '../grassOptions.ts'
import { bladeRoughness, bladeTrample, type BladeSpace } from './blade.ts'
import type { GroundClipmap } from './groundClipmap.ts'
import { groundClipmapLayoutEntries } from './groundClipmapWgsl.ts'
import {
  GRASS_LAY,
  GRASS_LAY_BINDINGS,
  GRASS_LAY_ENTRY,
  grassLayWgsl,
  LAY_ANGLES,
  LAY_DIRECTIONS,
  LAY_LEAST,
  LAY_SLACK,
  LAY_TILE,
  LAY_TUFT,
} from './layWgsl.ts'
import { pushReadGroup, pushReadLayout } from './pushPass.ts'
import type { PushField } from './pushers.ts'
import { PUSH_FIELD_TEXEL } from './pushWgsl.ts'

/**
 * THE FINE GRASS LAID BY A STEP ON THE DEVICE (`layWgsl.ts` is its program): at the blades'
 * `writtenSurfaces` point, once the varieties are sown and before their blades are drawn, one
 * full-screen triangle a variety that lies down and grows a fine grass, over the surfaces' base
 * colour and roughness, held by a scissor to the box the push field bends (`PushField.bent`, grown
 * by a texel of the field: `layReach`) over the variety's terrain. Encoded only where the field
 * holds a push (`PushField.bound`): a meadow no one walks costs nothing, and its surfaces are left
 * bit for bit.
 */

/** @internal The pass's label. */
export const GRASS_BLADES_LAY_PASS = `${GRASS_BLADES_PASS_PREFIX}lay`

const FRAGMENT = 2
/** `LAY_LEAST` as the shader holds it, a float32. */
const LEAST = Math.fround(LAY_LEAST)

/** The pass's group 0 on `device` (`GRASS_LAY_BINDINGS`). */
const layLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: GRASS_BLADES_LAY_PASS,
    entries: [
      computeUniformEntry(
        GRASS_LAY_BINDINGS.lay,
        { minBindingSize: 4 * GRASS_LAY.words },
        FRAGMENT,
      ),
      computeTextureEntry(GRASS_LAY_BINDINGS.depth, 'depth', '2d', FRAGMENT),
      computeTextureEntry(GRASS_LAY_BINDINGS.flags, 'uint', '2d', FRAGMENT),
      ...groundClipmapLayoutEntries(GRASS_LAY_BINDINGS.ground, FRAGMENT),
    ],
  }),
)

/** The base colour's blend: `dst · src`, the shader's factor `1 + s · (m − 1)` a channel
 *  (`layWgsl.ts`) — a float target, its factor never clamped —, the metalness kept. */
const BASE: GPUBlendState = {
  color: { srcFactor: 'zero', dstFactor: 'src', operation: 'add' },
  alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
}
/** The roughness's blend: toward the blend constant's alpha by the shader's share, the normal
 *  kept. */
const ROUGH: GPUBlendState = {
  color: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
  alpha: { srcFactor: 'constant', dstFactor: 'one-minus-src-alpha', operation: 'add' },
}

/** The pass's pipeline on `device`, prepared off the frame. */
export const grassLayProgram = oncePerDevice((device: GPUDevice) =>
  preparedFullscreenCode(
    device,
    GRASS_BLADES_LAY_PASS,
    grassLayWgsl(),
    [layLayout(device), pushReadLayout(device)],
    GRASS_LAY_ENTRY,
    // The base colour, its colour alone written; the normal and roughness, the roughness alone.
    [
      { format: SURFACE_COLOURS_FORMAT, blend: BASE, writeMask: 7 },
      { format: SURFACE_COLOURS_FORMAT, blend: ROUGH, writeMask: 8 },
    ],
  ),
)

/** A variety's laying in a view: its uniform and group, its clipmap this image, the rectangle
 *  its scissor holds (`[x0, y0, x1, y1]` pixels) and the roughness it lays (the blend constant's
 *  alpha), both written by `writeGrassLay`. */
export interface GrassLayDraw {
  readonly layUniform: UniformBlock
  readonly layGroup: ReturnType<typeof createCachedGroup>
  readonly layRect: Float64Array
  layRoughness: number
  ground: GroundClipmap | undefined
}

/** Whether `entry` lays any fine grass under a step: its variety lies down, grows a fine grass of
 *  blades of some width and length — a blade of none lays no streak —, and its terrain wears the
 *  ground cover that lays that fine grass (`entry.covered`) — a surface the cover leaves bare
 *  holds no fine grass to lay. */
export function laysGrass(entry: GrassBladesEntry) {
  const { groundCover, blades } = entry.variety
  return (
    entry.covered === true &&
    groundCover > 0 &&
    blades.trampleDepth > 0 &&
    blades.width[1] > 0 &&
    blades.height[1] > 0
  )
}

/** Into `out`, the world's box along x and z (`[x0, z0, x1, z1]`) the pass lays within: the
 *  field's `bent` (`PushField.bent`) grown by a texel of the field (`PUSH_FIELD_TEXEL`) each side,
 *  as the push is read between texels (`pushAt`) and bends the grass that far past the paths —
 *  as the blades' shadows grow it outward (`shadowFrame.ts`) —; empty where it is. Allocates
 *  nothing. */
export function layReach(out: Float64Array, bent: Float64Array) {
  out[0] = bent[0]! - PUSH_FIELD_TEXEL
  out[1] = bent[1]! - PUSH_FIELD_TEXEL
  out[2] = bent[2]! + PUSH_FIELD_TEXEL
  out[3] = bent[3]! + PUSH_FIELD_TEXEL
  return out
}

/** The image of a view a variety is laid in. */
export interface GrassLayFrame {
  /** From clip space to the world relative to the eye (`GRASS_LAY.clipToEye`). */
  readonly clipToEye: Float64Array
  /** The world relative to the eye to clip space: the rectangle's projection. */
  readonly worldToClip: Float64Array
  readonly eyeWorld: ArrayLike<number>
  readonly size: readonly [number, number]
}

/** A uniform's words, read signed and float — or a twin's, its floats doubles. */
type LayWords = { readonly i: Int32Array; readonly f: Float32Array | Float64Array }

/** Into the words of `cut` (`GRASS_LAY.cutWhole`) and of `part` (`cutPart`), `value` split: its
 *  whole count, wrapped to 32 bits as a signed word, and its fraction. */
function splitCut(words: LayWords, cut: number, part: number, value: number) {
  const whole = Math.floor(value)
  words.i[cut] = whole
  words.f[part] = value - whole
}

/**
 * Into `words` (`GRASS_LAY`), what the corner of the eye's tile `(tileX, tileZ)` (`LAY_TILE`) adds
 * to the laid blades' streaks along each of the `LAY_ANGLES` directions — the float32 words the
 * shader reads (`LAY_DIRECTIONS`), so its cuts and the shader's run along the same line —, for
 * blades `width` wide and `length` long in the terrain's metres as the shader draws them (its
 * float32 words, `LAY_LEAST` at least): the columns across a blade and across a tuft
 * (`LAY_TUFT` blades) and the blades along, counted in doubles — their whole count wrapped and its
 * fraction —, so the shader adds to them the point's metres from the corner alone. Allocates
 * nothing.
 *  @internal */
export function writeLayCuts(
  words: LayWords,
  tileX: number,
  tileZ: number,
  width: number,
  length: number,
) {
  const { at } = GRASS_LAY,
    x = tileX * LAY_TILE,
    z = tileZ * LAY_TILE
  for (let k = 0; k < LAY_ANGLES; k++) {
    const dx = LAY_DIRECTIONS[2 * k]!,
      dy = LAY_DIRECTIONS[2 * k + 1]!,
      across = z * dx - x * dy,
      w = at.cutWhole + 4 * k,
      p = at.cutPart + 4 * k
    splitCut(words, w, p, across / width)
    splitCut(words, w + 1, p + 1, across / (width * LAY_TUFT))
    splitCut(words, w + 2, p + 2, (x * dx + z * dy) / length)
    words.i[w + 3] = 0
    words.f[p + 3] = 0
  }
}

/** What a material moves its surface by, read at its `version`: its displacement's reach, in its
 *  object's space, and its `worldPositionOffset`'s along any direction, in the world's metres. */
type Moved = { version: number; displaced: number; offset: number }
const moved = new WeakMap<Material, Moved>()

/**
 * The most, in the local metres of a terrain of stretch `scale` (`BladeSpace.scale`), that a
 * terrain wearing `material` draws its surface off the one its samples give — the clipmap's
 * (`grassLayReach`): its displacement's reach where it is displaced (`reliefOf`,
 * `displacementReach`), in its components' space, the terrain's own; and where its graph wires a
 * `worldPositionOffset`, the bound it declares along each axis (`maxWorldPositionOffset`), `√3` of
 * it along a direction, over the least stretch. 0 for a material that moves nothing: the slack
 * stays `LAY_SLACK`, a plank's thickness never reached. A `pixelDepthOffset` declares no bound
 * and is not counted. Read again where the material was written (`Material.version`); allocates
 * nothing otherwise.
 *  @internal */
export function layDrawnReach(material: Material, scale: ArrayLike<number>) {
  let held = moved.get(material)
  if (!held || held.version !== material.version) {
    const { displacement } = reliefOf(material),
      offset =
        material.domain === 'surface' && material.graph?.outputs.worldPositionOffset
          ? Math.sqrt(3) * Math.abs(material.maxWorldPositionOffset)
          : 0
    held = {
      version: material.version,
      displaced: displacement ? displacementReach(displacementRange(displacement)) : 0,
      offset,
    }
    moved.set(material, held)
  }
  const least = Math.min(scale[0]!, scale[1]!, scale[2]!)
  return held.displaced + (held.offset > 0 ? held.offset / least : 0)
}

/** The terrain a variety is laid on: its matrix's inverse and its stretch (`bladeSpace`). */
export interface GrassLayTerrain {
  readonly inverse: ArrayLike<number>
  readonly space: BladeSpace
}

/**
 * `draw`'s uniform written for `variety` on `terrain`, which wears `material`, and its scissor's
 * rectangle: `box`, the
 * world's box relative to the eye the field bends over the ground (six bounds), projected
 * (`boxRect`). The laid blades' width and length in the terrain's metres, as the shader draws them
 * on its ground: the world's over the ground's mean stretch (`BladeSpace.across`, the stretch the
 * seeding measures distances on the ground by). What the eye's tile adds to the streaks
 * (`writeLayCuts`) is counted again only where the tile or the blades' size changed. Whether it
 * lays any pixel: a rectangle of no area lays none. Allocates nothing.
 */
export function writeGrassLay(
  draw: GrassLayDraw,
  variety: CheckedBlades,
  frame: GrassLayFrame,
  terrain: GrassLayTerrain,
  box: Float64Array,
  material: Material,
) {
  const rect = boxRect(draw.layRect, box, frame.worldToClip, frame.size[0], frame.size[1])
  if (!(rect[2]! > rect[0]!) || !(rect[3]! > rect[1]!)) return false
  const words = draw.layUniform.words,
    { f } = words,
    { at } = GRASS_LAY,
    { inverse } = terrain
  f.set(frame.clipToEye, at.clipToEye)
  for (let c = 0; c < 3; c++) {
    const to = at.toLocalX + 4 * c
    for (let r = 0; r < 3; r++) f[to + r] = inverse[4 * c + r]!
    f[to + 3] = 0
  }
  writeLayEye(words, variety, frame, terrain)
  writeLayVariety(f, variety, frame, terrain, material)
  draw.layUniform.send()
  draw.layRoughness = bladeRoughness(variety.blades.roughness, 1)
  return true
}

/**
 * Into `words`, the eye of `frame` in its tile on `terrain` and the tile's index (`LAY_TILE`), and
 * the laid blades' width and length in the terrain's metres: the shader's points taken from them
 * with no float32 sum of kilometres; the cuts the tile's corner lies on counted again where it or
 * the blades' size moved — the words held, as the shader reads them, say what they were counted
 * for.
 */
function writeLayEye(
  words: GrassLayDraw['layUniform']['words'],
  variety: CheckedBlades,
  frame: GrassLayFrame,
  terrain: GrassLayTerrain,
) {
  const { f } = words,
    { at } = GRASS_LAY,
    { inverse } = terrain,
    eye = frame.eyeWorld
  const { width: across, height: along } = variety.blades
  const stretch = terrain.space.across,
    wide = Math.fround((across[0] + across[1]) / 2 / stretch),
    long = Math.fround((along[0] + along[1]) / 2 / stretch)
  let moved = f[at.blade] !== wide || f[at.blade + 1] !== long
  f[at.eyeLocal + 1] = transformPointRow(inverse, 1, eye[0]!, eye[1]!, eye[2]!)
  for (let r = 0; r < 3; r += 2) {
    const e = transformPointRow(inverse, r, eye[0]!, eye[1]!, eye[2]!),
      tile = Math.floor(e / LAY_TILE),
      t = at.eyeTile + r / 2
    f[at.eyeLocal + r] = e - tile * LAY_TILE
    if (f[t] !== tile) moved = true
    f[t] = tile
  }
  f[at.eyeLocal + 3] = f[at.eyeTile + 2] = f[at.eyeTile + 3] = 0
  if (moved)
    writeLayCuts(
      words,
      f[at.eyeTile]!,
      f[at.eyeTile + 1]!,
      Math.max(wide, LEAST),
      Math.max(long, LEAST),
    )
  f[at.blade] = wide
  f[at.blade + 1] = long
}

/** Into `f`, the eye of `frame` in the world, its viewport, and what the laying reads of `variety`
 *  and of the ground of `terrain`, which wears `material`. */
function writeLayVariety(
  f: Float32Array,
  variety: CheckedBlades,
  frame: GrassLayFrame,
  terrain: GrassLayTerrain,
  material: Material,
) {
  const { at } = GRASS_LAY,
    eye = frame.eyeWorld
  for (let r = 0; r < 3; r++) f[at.eyeWorld + r] = eye[r]!
  f[at.eyeWorld + 3] = 0
  f[at.viewport] = frame.size[0]
  f[at.viewport + 1] = frame.size[1]
  f[at.viewport + 2] = f[at.viewport + 3] = 0
  bladeTrample(f, at.trample, variety.blades)
  f[at.cover] = variety.groundCover
  f[at.cover + 1] = variety.allowedDensityRange[0]
  f[at.cover + 2] = variety.allowedDensityRange[1]
  f[at.cover + 3] = 0
  f[at.blade + 2] = variety.blades.colorVariation
  f[at.blade + 3] = 0
  const { scale } = terrain.space
  f[at.ground] = LAY_SLACK / scale[1]!
  f[at.ground + 1] = layDrawnReach(material, scale)
  f[at.ground + 2] = f[at.ground + 3] = 0
}

/** What a group names, written in place. */
const named: unknown[] = frameRecord([])
const naming = frameRecord({
  draw: undefined as unknown as GrassLayDraw,
  targets: undefined as unknown as GrassLayTargets,
})
const layEntries = (): GPUBindGroupEntry[] => {
  const { draw, targets } = naming,
    ground = draw.ground!
  return [
    { binding: GRASS_LAY_BINDINGS.lay, resource: { buffer: draw.layUniform.buffer } },
    { binding: GRASS_LAY_BINDINGS.depth, resource: targets.depth },
    { binding: GRASS_LAY_BINDINGS.flags, resource: targets.flags },
    { binding: GRASS_LAY_BINDINGS.ground, resource: { buffer: ground.block } },
    { binding: GRASS_LAY_BINDINGS.ground + 1, resource: ground.heightsView },
    { binding: GRASS_LAY_BINDINGS.ground + 2, resource: ground.wordsView },
  ]
}

/** `draw`'s group over the scene's depth and surface flags in `targets`, made again where one of
 *  what it names moved. */
function layGroup(device: GPUDevice, draw: GrassLayDraw, targets: GrassLayTargets) {
  named[0] = draw.layUniform.buffer
  named[1] = targets.depth
  named[2] = targets.flags
  named[3] = draw.ground!
  naming.draw = draw
  naming.targets = targets
  const group = draw.layGroup(device, layLayout(device), named, layEntries, GRASS_BLADES_LAY_PASS)
  for (let k = 0; k < named.length; k++) named[k] = undefined
  naming.draw = undefined as unknown as GrassLayDraw
  naming.targets = undefined as unknown as GrassLayTargets
  return group
}

/** The surfaces' base colour and normal the pass lays over, and the scene's depth and surface
 *  flags it reads. */
export interface GrassLayTargets {
  readonly base: GPUTextureView
  readonly normal: GPUTextureView
  readonly depth: GPUTextureView
  readonly flags: GPUTextureView
}

/** The pass's record, its views set in place at each image. */
const layPass = frameRecord({
  label: GRASS_BLADES_LAY_PASS,
  colorAttachments: [loadedAttachment(), loadedAttachment()],
})
/** The blend constant, its alpha the laid roughness, written in place. */
const constant = frameRecord({ r: 0, g: 0, b: 0, a: 0 })
const NO_VIEW = undefined as unknown as GPUTextureView

/**
 * The varieties `draws[0..count)` (`writeGrassLay` said each lays some pixel) laid over `targets`
 * (`GrassLayTargets`) of the image of `size` through `pipeline`, the field's group bound.
 * Allocates nothing once its groups are made.
 */
export function encodeGrassLay(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pipeline: GPURenderPipeline,
  field: PushField,
  draws: readonly GrassLayDraw[],
  count: number,
  targets: GrassLayTargets,
  size: readonly [number, number],
) {
  if (!count) return
  layPass.colorAttachments[0]!.view = targets.base
  layPass.colorAttachments[1]!.view = targets.normal
  const pass = encoder.beginRenderPass(layPass)
  pass.setViewport(0, 0, size[0], size[1], 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(1, pushReadGroup(field))
  for (let k = 0; k < count; k++) {
    const draw = draws[k]!,
      rect = draw.layRect
    // Written where it changed alone: a number stored in the record is boxed where the optimiser
    // keeps it unboxed in the draw's.
    if (constant.a !== draw.layRoughness) constant.a = draw.layRoughness
    pass.setBlendConstant(constant)
    pass.setBindGroup(0, layGroup(device, draw, targets))
    // Whole pixels as integers: a float handed to a call is boxed.
    const x = rect[0]! | 0,
      y = rect[1]! | 0
    pass.setScissorRect(x, y, (rect[2]! | 0) - x, (rect[3]! | 0) - y)
    pass.draw(3)
  }
  pass.end()
  layPass.colorAttachments[0]!.view = layPass.colorAttachments[1]!.view = NO_VIEW
}
