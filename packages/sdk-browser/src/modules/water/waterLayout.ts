import { fieldLayout } from '../../gpu/core/fieldLayout.ts'
import { RIPPLE_FIELDS } from './ripples/layout.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/**
 * THE WATER PASS'S OWN BIND GROUP (after the blend's and the reflection's): the uniform `water`, the
 * copy of the scene without the water (colour, then depth as the linear depth `depth`
 * keeps), the refraction mask (read where a culling is on), and a non-filtering sampler (`point`) the
 * colour, depth and mask are read by gather with; then, for the reflection composite, the water's own
 * surface — its normal and roughness (`normals`), its reflectance and the flag that it is water
 * (`specular`) — and depth (`waterDepth`), and the list of the 8 by 8 tiles that hold water (`tiles`). The
 * shading writes the water's surface and the composite reads it: the two passes bind a texture not
 * theirs to a stand-in (`WaterTargets`).
 */
export const WATER_GROUP = 2
export const WATER_BINDINGS = {
  params: 0,
  color: 1,
  depth: 2,
  mask: 3,
  point: 4,
  normals: 5,
  specular: 6,
  waterDepth: 7,
  tiles: 8,
  sun: 9,
} as const

/** The bindings of group 0 of the water pass's own programs, which the WGSL and the layouts both read:
 *  the scene's copies (`waterPassWgsl.ts`), the refraction mask, and the tiles' kernels
 *  (`waterTileWgsl.ts`), the last with the visibility target they clear (`ids`). */
export const WATER_COPY_BINDINGS = { params: 0, color: 1, depth: 2, sampler: 3, tiles: 4 } as const
export const WATER_MASK_BINDINGS = {
  params: 0,
  waterDepth: 1,
  opaqueDepth: 2,
  sceneLinear: 3,
  tiles: 4,
} as const
export const WATER_TILE_BINDINGS = {
  params: 0,
  waterDepth: 1,
  opaqueDepth: 2,
  mask: 3,
  list: 4,
  args: 5,
  ids: 6,
  dispatch: 7,
  grown: 8,
  draws: 9,
} as const

/** The bindings of group 0 of the sun shadow's draw over the listed tiles (`waterSunShadow.ts`): the uniform, the
 *  suns' mask the projection wrote (`pagedShadow/projection/waterSunProjection.ts`) and the list. */
export const WATER_SHADOW_BINDINGS = { params: 0, mask: 1, tiles: 2 } as const

/** The words of the tiles' counts (`tileArgs`): the indirect draw of the list, six vertices a tile, then the count of the grown
 *  list; and of the draws the passes over either list run by (`tileDraws`), four words each, the grown list's after the list's. */
export const WATER_TILE_ARGS = { count: 1, grownCount: 4, words: 5 } as const
export const WATER_TILE_DRAWS = { listed: 0, grown: 4, words: 8 } as const
/** The first vertex of the draw of the whole view, past the six of a tile (`waterTileVertex`). */
export const WATER_VIEW_VERTEX = 6

/** The share of the view's tiles, in quarters, past which a pass over a list draws one triangle over the whole view in its place.
 *  A listed tile is two triangles: 64 pixels, 16 more shaded beside the four blocks of two by two its diagonal crosses, and 6
 *  vertices, 86 in all. The triangle shades each tile of the view 64 times, listed or not: it costs less from 64 / 86 of them on. */
export const WATER_WHOLE_QUARTERS = 3

/** The pixels across a tile of the lists (`waterTileKernels`) and the water's surface targets' formats:
 *  the normal and the roughness in half floats, the reflectance and the water flag in bytes — an
 *  integer target, the bytes a normalized one would store (`waterSpecularBytes`), which costs a pass
 *  four bytes a sample where that one costs eight: the shading's five targets hold in WebGPU's 32,
 *  and the clouds read the flag from it (`isWaterPixel`). */
export const WATER_TILE_PIXELS = 8
export const WATER_NORMALS_FORMAT: GPUTextureFormat = 'rgba16float'
export const WATER_SPECULAR_FORMAT: GPUTextureFormat = 'rgba8uint'
/** The format the water's normal is kept in for the next image: `x` and `z`, 16 bits each. */
export const WATER_BED_FORMAT: GPUTextureFormat = 'r32uint'

/** The reflection techniques as the fragment reads them (`thinWaterReflection`'s names). */
export const WATER_REFLECTION_CODE = {
  enabled: 0,
  disabled: 1,
  captures: 2,
  screenSpace: 3,
} as const

/**
 * The water pass's view uniform: `inverseViewProjection` takes a pixel and a depth back to the world;
 * `depthRow` gives a point's linear depth, metres along the view, by its dot with the point (`writeDepthRow`), `eye`
 * the camera's place, `w` 1, or, in an orthographic view, the way back toward it, `w` 0 (`EngineCamera.viewPoint`);
 * `scene` the view's size in texels of the copy (`xy`) and the reciprocal of the copy's texture's own, whose
 * corner the view takes (`zw`): a fraction of the view times both is one of the texture; `bounds` the safe
 * range of fractions of the view, its rectangle inset by a guard band of 0.55 texel of the copy so that a
 * gather never reads past it (`min`, `max`); `modes` the reflection technique (`x`), whether the refraction mask is
 * read (`y`), whether the clouds shade the sun on the water (`z`); `distanceRange`, `fresnelRange` and
 * `depthRange` the refraction culling's, each the two ends of its fade (`x`, `y`; `z` 1 where it is on);
 * `tiles` the tiles across and down the view (`xy`) and its size in pixels (`zw`); `marked` those that may hold water, a rectangle: its first tile (`xy`) and
 * the one past its last (`zw`, `waterTileRect`); `filters` whether the
 * water's own shadow of the sun is left to the projection's (`x`, `thinWaterPagedShadowFiltering`, set for an image that
 * projects it; the distance-field mask leaves it as it is), whether the sun is kept apart from the rest of the water's light (`y`, the separated sun) and the
 * layer of the projection's and the distance-field mask the forward sun is (`z`), and whether the scene is read where it was lit, with no copy
 * of it (`w`, `WaterFrame.tiled`): the depth read behind the water is then the scene's own, not yet linear; `refraction` how the bent ray is followed (`waterMet`): the way across the
 * image from one place it reads to the next, a share of the view's height (`x`), and the most places it reads (`y`);
 * the metres a texel of the copy covers a metre from the eye, at any depth in an orthographic view (`z`), what is told of the bed: 1 read at the nearest texel
 * and its place told, 2 that it is shown alone (`w`, `waterPlaced`); `strands` the pixels
 * (`xy` to `zw`, none where the end lies before the start) in which hair strands wrote the scene's depth after its pyramid was built, which bounds nothing there;
 * `fogs` the fog laid on the scene's copy (`waterFogCopyWgsl.ts`): under the sky (`x`: 1 whole, 2 its light left to the fog's own textures, 0 none),
 * over the surfaces (`y`), and the scale and the power of the share of the image those textures scatter (`zw`);
 * `jitter` how far right and down the image is shifted, in its pixels (`xy`).
 */
const FIELDS = [
  ['inverseViewProjection', 'mat4x4f'],
  ['depthRow', 'vec4f'],
  ['eye', 'vec4f'],
  ['scene', 'vec4f'],
  ['bounds', 'vec4f'],
  ['modes', 'vec4u'],
  ['distanceRange', 'vec4f'],
  ['fresnelRange', 'vec4f'],
  ['depthRange', 'vec4f'],
  ['tiles', 'vec4u'],
  ['filters', 'vec4u'],
  ['marked', 'vec4u'],
  ['refraction', 'vec4f'],
  ['strands', 'vec4f'],
  ['fogs', 'vec4f'],
  ['jitter', 'vec4f'],
  ...RIPPLE_FIELDS,
] as const
const WATER_LAYOUT = fieldLayout('WaterParams', FIELDS)
export const WATER_PARAMS_WORDS = WATER_LAYOUT.words
export const WATER_AT = WATER_LAYOUT.at
export const WATER_PARAMS_WGSL = wgslBlock('WATER_PARAMS_WGSL', [], WATER_LAYOUT.wgsl)

/** The copy of the scene's depth, as the device's ledger names it (`waterUnmadeBytes`). */
export const WATER_DEPTH_COPY = 'Trillion3D water scene depth'
/** The format of the copy's linear depth, of the mask of the refraction and of the separated sun. */
export const WATER_DEPTH_FORMAT: GPUTextureFormat = 'r32float'
export const WATER_MASK_FORMAT: GPUTextureFormat = 'r8unorm'
export const WATER_SUN_FORMAT: GPUTextureFormat = 'rgba16float'

/** `GPUShaderStage`, written in the clear: the layouts are also read from Node, without that global. */
export const STAGE = { vertex: 1, fragment: 2, compute: 4 } as const
export const VERTEX_FRAGMENT = STAGE.vertex | STAGE.fragment
