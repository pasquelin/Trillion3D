import { HALF_MAX, HALF_PI } from '../../../../math/src/constants.ts'
import { CENTIMETRES_PER_METRE } from '../../../../sdk-core/src/page/format.ts'

/**
 * The constants of the reflection's shaders, by the name they read, one table: the WGSL block is
 * printed from it (`REFLECTION_CONSTANTS_WGSL`, each the `f32` nearest its value) and the tests
 * that state a rule in their terms read it here.
 */
export const REFLECTION_CONSTANTS = {
  /** The thickness of a surface the march assumes, in pixels of its footprint: a ray behind a
   *  pixel's surface by more passes behind it and goes on (a pole, a fence), by less is inside it
   *  and hits. The same thickness at every depth and under every projection (`screenBack`). The
   *  planes' march (`hizTrace` `'planes'`) reads it; the walk over the closest depth takes
   *  a share of the surface's depth instead (`reflectionRelativeDepthThickness`). */
  REFLECTION_THICKNESS: 4,
  /** The roughness of the top layer under which a lobe is a mirror: the resolve reconstructs it from no neighbour's ray, and
   *  the history of a pixel traced at full resolution is lerped down to two images (`reflectionMaxFrames`, the short law), but for
   *  a near mirror's history read at rest from a hit whose motion is known, a still view's one texel (`temporalMostImages`), and down
   *  to one where its light is a mover's; from it up, the history has all the images the setting gives it. Under it, a history
   *  settled at rest holds more, up to the setting's for
   *  each turn of the view's noise at a roughness of zero (`temporalRestImages`). */
  REFLECTION_MIRROR_ROUGHNESS: 0.05,
  /** The least value of a divisor of radiance and of a weight that scales it (the denoiser's tonemap, the history's clamp): 2⁻¹¹, under half
   *  a step of an 8-bit channel of a radiance of one. */
  REFLECTION_EPSILON: 2 ** -11,
  /** The coverage from which a blended fragment is a surface of the depth a ray meets
   *  (`fsFront`, `../../blend/frontStageWgsl.ts`): one that hides more than half of what lies behind it. A fainter one
   *  tints its backdrop and is no wall to a ray. */
  REFLECTION_FRONT_COVERAGE: 0.5,
  /** The distance past which a ray is taken as infinite: 2²³ world units, where a float32 no
   *  longer holds a unit step. */
  REFLECTION_FAR: 2 ** 23,
  /** The greatest distance a texel holds, in metres: the greatest half in centimetres, 65504 cm; a ray that met nothing is told at the longest ray, held to it. */
  REFLECTION_DISTANCE_MAX: HALF_MAX / CENTIMETRES_PER_METRE,
  /** The least extent of that window the clamp's move is measured against (`temporalPixel`), in
   *  the display's white (the image's pre-exposure applied): the window's extent, held at 0.1 at least,
   *  a tenth of the display's white. A window of near-equal texels — a smooth glass reflecting a
   *  smooth sky — has a width near zero, against which any history moved across the whole window and
   *  counted for a quarter of its images, image after image. */
  REFLECTION_CLAMP_FLOOR: 0.1,
  /** How near a texel's centre, in pixels of the last image, a history is read at to take that texel alone (`temporalHistory`):
   *  1/256, past the rounding of a still view's reprojection, the change of jitter taken out, and under any motion a history's
   *  image shows. A still view reads one texel of each history, not four. */
  REFLECTION_STILL_READ: 1 / 256,
  /** The floor of the reflections' normalised lengths, of a sum of upsample weights and of a hit's slab: under it, the value is none. Under math's
   *  `DIVISOR_FLOOR` (1e-20) on purpose: these values can fall between the two — an axis a hair
   *  off the reflection, a neighbour's faint weight, a slab at a far depth —, where 1e-20 would
   *  shorten the normalised vector or scale the weighted mean down instead of normalising it. */
  REFLECTION_FLOOR: 1e-30,
  /** The unit of the global distance field in the engine's metre: a ray marched through the field is
   *  carried to centimetres, and what it finds back. */
  REFLECTION_CENTIMETRES: CENTIMETRES_PER_METRE,
  /** The half voxels of the clipmap that holds the point the screen stopped knowing a ray at, by which the march
   *  through the field begins before it: the surface expansion needs a start outside the surface. */
  REFLECTION_PULLBACK: 4,
  /** The trace distances of the meshes' fields (`msdf.distances.y`) a ray is traced through them for a hit at most while it stands in the
   *  field's blind band over its surface (`reflectionFieldBand`): twice the reach within which a mesh is listed near the ray's pixel. */
  REFLECTION_MESH_BAND_MOST: 2,
  /** The metres (2 cm) by which the screen stage lengthens the distance of a ray it traced and missed: the distance a screen march
   *  reports is not reliable, so a ray that reached the longest ray stays past it and is not traced again by the scene stage, one that did
   *  not is corrected by the pull back of the march that follows (`reflectionScreenEnd`). */
  REFLECTION_MISS_OFFSET: 0.02,
  /** The factor of a march's step, drawn about 1 near a mirror between this and its reciprocal, and the cone angle
   *  (π/256) from which it is no longer drawn. */
  REFLECTION_STEP_DITHER: 0.95,
  REFLECTION_STEP_DITHER_CONE: HALF_PI / 128,
  /** The least angle of the cone of a ray, whatever its lobe's sampling density says. */
  REFLECTION_MIN_CONE: 0.00001,
  /** The share of their distance apart by which two neighbouring hits through the scene's triangles may stand off each other's plane and
   *  still show one surface (`reflectionOneSurface`, `../../modules/reflections/trace/ownRaysWgsl.ts`): the sine of about 14.5°. Two hits on a
   *  surface whose normal turns by α between them stand off by sin(α / 2) of their distance apart where they lie alike about the turn — a
   *  curve's, or a crease's —, by up to sin α where one lies at a crease's edge: one surface under a turn of 14.5° to 29°, two past it. */
  REFLECTION_ONE_SURFACE: 0.25,
} as const

/** The images the view's noise turns over before it repeats: the frame index modulo it (`ReflectionView.temporal.y`, `viewWrite.ts`),
 *  which every draw of a ray's way from image to image reads — a hit's chance at the screen's border, the depth it is held to, the
 *  march's step, the resolve's discs, the history's threshold. A mirror's history settled at rest holds the setting's images for each of
 *  them (`temporalRestImages`, `temporalWgsl.ts`, the one program that reads it): its rays' answers, which those draws turn between,
 *  averaged over every turn as often as the setting asks. */
export const REFLECTION_NOISE_TURNS = 8

/** The storage buffers the field's scene stage holds where it counts its rays (`reflectionStatistics`): WebGPU's guarantee, the rays sent whole
 *  to the scene's triangles being listed by the ray generation, not by it. */
export const REFLECTION_COUNTED_STORAGE = 8

/**
 * The integer constants of the reflection's shaders, one table, printed as `u32` (`REFLECTION_COUNTS_WGSL`).
 * What a ray may spend — the screen march's iterations, the steps of its march through the global distance
 * field (`GLOBAL_DISTANCE_FIELD_TRACE_MAX_STEPS`) — is not here: the first is a setting,
 * read from the view (`ReflectionView.scene`), the second the field's block's.
 */
export const REFLECTION_COUNTS = {
  /** The bits of the view's flags (`ReflectionView.scene.z`, `reflectionOptions.ts`): the scene is traced, the screen
   *  looked at again past the field, the screen traced, the history accumulated, the neighbours' rays read, the
   *  last filter run, a scene hit taking the lit image, the lighting fogged along its ray, a scene hit read on the finest
   *  page of the cache; and the view of the stages drawn (`'reflection-stages'`, `stageViewWgsl.ts`): each stage writes its colour
   *  in place of its ray's light; and this image's triangles stage runs (the opaque layer's flags alone): a ray whose lobe they show sharp
   *  goes to them whole (`reflectionTrianglesWhole`, `../../modules/reflections/trace/trace.ts`), and the pixels of a block on an outline of
   *  what it shows cast their own (`../../modules/reflections/trace/ownRaysWgsl.ts`). */
  REFLECTION_SCENE_TRACES: 1,
  REFLECTION_DISTANT_TRACES: 2,
  REFLECTION_SCREEN_TRACES: 4,
  REFLECTION_TEMPORAL: 8,
  REFLECTION_RECONSTRUCTION: 16,
  REFLECTION_BILATERAL: 32,
  REFLECTION_SCENE_COLOR: 64,
  REFLECTION_HEIGHT_FOG: 128,
  REFLECTION_HI_RES_SURFACE: 256,
  REFLECTION_STAGE_VIEW: 512,
  REFLECTION_SCENE_TRIANGLES: 1024,
} as const

/** Threads per side of a reflection workgroup: one pixel or one texel each. */
export const REFLECTION_SIDE = 8
