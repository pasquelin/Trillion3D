import { FRAME_VERDICTS, HELD_FRAME_VERDICTS } from '../../../../sdk-core/src/contracts/metrics.ts'
import { ranksOf } from '../../../../math/src/sequence/ranks.ts'
import { hasBit } from '../../../../math/src/scalar/bits.ts'

// The names of why an image was drawn or held, one table each, indexed by the integers the frame path
// records (`record.ts`): the frame path stores an index, and a name is read only where one is shown.
// A leaf: the engine's tables (`unsettled.ts`, `everyImage.ts`, `deviceAnswer.ts`), the origins of
// the revisions (`../../frame/gate/gateCore.ts`) and the reader (`window.ts`) all read these, and
// none draws the others in.

/** What became of an image (`FrameMetrics.frameVerdict`), by the index the frame path records. */
export { FRAME_VERDICTS }
/** Each verdict's index in `FRAME_VERDICTS`: what the frame path records. */
export const VERDICT = ranksOf(FRAME_VERDICTS)
/** The indices of the verdicts of a frame that drew no image (`HELD_FRAME_VERDICTS`). */
export const HELD_VERDICTS: ReadonlySet<number> = new Set(
  [...HELD_FRAME_VERDICTS].map((verdict) => VERDICT[verdict]),
)

/** What can still change the frame, one bit each of the unsettled mask (`unsettledMask`). */
export const UNSETTLED_REASONS = [
  'lost',
  'capturing',
  'capturePending',
  'frameEncoder',
  'metricsPending',
  'cutMoving',
  'overBudget',
  'noOccluderHistory',
  'deferredDrops',
  'bootstrap',
  'residencyBusy',
  'clustersOwed',
  'texturesPending',
  'shadowsPending',
  'cutPending',
  'bounceProbes',
  'deforming',
  'reflections',
  'hlodWarming',
  'exposure',
  'fogVolume',
  'translucencyVolume',
  'translucencyGi',
  'screenProbes',
  'occlusion',
  'casterSettling',
  'noisePhase',
] as const
/** One reason of `UNSETTLED_REASONS`. */
export type UnsettledReason = (typeof UNSETTLED_REASONS)[number]

/** The terms that draw a quiet view again all the same (`drawsEveryImage`), in the order it asks them. */
export const EVERY_IMAGE_TERMS = [
  'taaConverging',
  'frameDifference',
  'surfaceCache',
  'pathTracing',
  'guides',
  'hairDebug',
  'effects',
  'postProcessMaterialsAnimated',
  'particles',
  'lightFunctions',
  'fogSunLightFunction',
  'lightProfiles',
  'ambientCubemap',
  'lightShapes',
  'graphsAnimated',
  'blendGraphsAnimated',
  'fogVolumeAnimated',
  'clouds',
  'skyCubemaps',
  'finishAnimated',
] as const
/** One term of `EVERY_IMAGE_TERMS`. */
export type EveryImageTerm = (typeof EVERY_IMAGE_TERMS)[number]

/** The answers the device may owe a frame (`deviceAnswering`), in the order it asks them: its
 *  refusal first, then each answer in flight; last, the targets' size the device refused, which
 *  holds an answered frame until it is asked again (`targetsAwaitedOn`). */
export const DEVICE_ANSWERS = [
  'device refusal',
  'targets in flight',
  'lit program',
  'sorted translucency buffers',
  'translucent object shadow table',
  'pipelines',
  'targets refused',
] as const
/** Each answer's index in `DEVICE_ANSWERS`: what a held frame records (`run.heldOn`). */
export const DEVICE_ANSWER = ranksOf(DEVICE_ANSWERS)

/** The three revisions a frame hold compares (`FrameRevisions`), in the order the hold names the
 *  first that moved (`firstMoved`). */
const REVISIONS = ['scene', 'view', 'resources'] as const

/** Why the hold drew an image, the one name it decided by (`FrameMetrics.drawnBecause`): a term
 *  that draws a quiet view (`EVERY_IMAGE_TERMS`: they open the table, so a term's reason is its
 *  index), else the first work unsettled (`UNSETTLED_REASONS`), else the view's first image
 *  (`firstImage`), the first revision moved since its kept image (`REVISIONS`), the image that
 *  follows a change, kept once, to confirm it (`confirming`), or the last two images' work
 *  differing (`unstable`), else the noise's clock changed (`noiseClock`); a quiet image drawn into
 *  targets swapped in (`swapped`), or one a measurement forces (`forced`). */
export const DRAWN_BECAUSE = [
  ...EVERY_IMAGE_TERMS,
  ...UNSETTLED_REASONS,
  'firstImage',
  ...REVISIONS,
  'confirming',
  'unstable',
  'noiseClock',
  'swapped',
  'forced',
] as const
/** Each name's index in `DRAWN_BECAUSE`; a table's first name starts its run (`BECAUSE.lost`, the
 *  first unsettled reason, `BECAUSE.scene`, the first revision). */
export const BECAUSE = ranksOf(DRAWN_BECAUSE)

/** What moved a revision or asked an image, one name per origin, each stamped where it arises
 *  (`stampCause`): the page's writes to the scene, the engine's own moves of the scene, the
 *  view's origins, the resources the image reads, then the world's own (a clip advanced, a body
 *  stepped, the page's `world.invalidate()`). */
export const WHY_CAUSES = [
  // The scene revision: the page wrote a pose, a visibility or a light (`readScene`), or added,
  // removed or reparented a node; the diagnostic view; a material, the shading models, the
  // lights or the fog volumes the page set; the engine's own moves of poses, vertices and
  // placements.
  'sceneWritten',
  'sceneReshaped',
  'diagnosticView',
  'materialChanged',
  'shadingModels',
  'sceneLights',
  'fogVolumes',
  'posesMoved',
  'verticesRewritten',
  'placementsMoved',
  'placementsGrown',
  'placementsComposed',
  // The view revision: another camera or a cut of its history (`trackViewCamera`); its pose,
  // projection or viewport; its depth range or quality; and what breaks a view's held image —
  // the simple lights, a sky face waiting, the sky meshes or a mirror drawn, a mirror's settings,
  // the custom depth's jitter, the shadow settings or origin, a capture's accumulation, targets
  // made.
  'cameraCut',
  'viewMoved',
  'viewQuality',
  'simpleLights',
  'skyFaceWaiting',
  'skyMeshesDrawn',
  'reflectionDrawn',
  'reflectionChanged',
  'customDepthMoved',
  'shadowSettings',
  'shadowOrigin',
  'captureAccumulation',
  'targetsMade',
  // The resources revision.
  'taaLevel',
  'taaRigged',
  'vertexPoolGrown',
  'inspection',
  'litProgram',
  'feedbackVariant',
  'catalogueCover',
  'worldCover',
  'materialGraphs',
  'targetsResized',
  'textureColor',
  'tilesServed',
  'layersGrown',
  'bounceSwitched',
  'screenProbes',
  'bounceProbes',
  'memoryBudget',
  'texturePoolGrown',
  'cutReleased',
  'residentSynced',
  'clearColor',
  'textureAppended',
  'textureReleased',
  'pageLanded',
  'pageDropped',
  'pageResidence',
  'cutAdopted',
  'cutFrozen',
  'deviceGone',
  'coverPending',
  'renderScale',
  'worldCells',
  'blendPipelines',
  'shadowSetLost',
  'skinTable',
  'volumePrograms',
  'volumeGrid',
  'hairStrands',
  // The world's own.
  'animation',
  'physics',
  'invalidate',
] as const
/** Each cause's index in `WHY_CAUSES`: what its origin passes (`gate.resourcesChanged(CAUSE.pageLanded)`). */
export const CAUSE = ranksOf(WHY_CAUSES)

/** What a view is to the engine: the world's main view, a view the page added (`world.addView`),
 *  the engine's own views drawn beside them — a planar reflection, the custom depth, a face of the
 *  sky meshes' cube —, or a view drawn aside, a capture. */
export const VIEW_ROLES = [
  'main',
  'pageView',
  'planarReflection',
  'customDepth',
  'skyFace',
  'aside',
] as const
/** Each role's index in `VIEW_ROLES`: what a view keeps (`WebgpuView.role`). */
export const VIEW_ROLE = ranksOf(VIEW_ROLES)

/** A view's name among the views drawn beside the main one (`TimeWindow.gpu.views`): its role and
 *  its index among the views of that role, `pageView 0`. */
export const viewName = (role: number, index: number) => `${VIEW_ROLES[role]} ${index}`

/** The name at `at` of `names`, `null` past them (-1 none). */
export const nameAt = <N extends string>(names: readonly N[], at: number) =>
  at >= 0 && at < names.length ? names[at] : null

/** The names whose bit is set in the bit set at word `base` of `words` (`hasBit`), in their order. */
export const bitNames = <N extends string>(
  names: readonly N[],
  words: ArrayLike<number>,
  base = 0,
) => names.filter((_, at) => hasBit(words, at, base))
