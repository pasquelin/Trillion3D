import {
  DEVICE_ANSWERS,
  FRAME_VERDICTS,
  HELD_FRAME_VERDICTS,
  NOT_DRAWN_REASONS,
} from '../../../../sdk-core/src/contracts/metrics.ts'
import { ranksOf } from '../../../../math/src/sequence/ranks.ts'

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

/** Why a frame the hold asked drew no image (`notDrawn`, `recordNotDrawn`). */
export { NOT_DRAWN_REASONS }
/** Each reason's index in `NOT_DRAWN_REASONS`: what the frame path records. */
export const NOT_DRAWN = ranksOf(NOT_DRAWN_REASONS)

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
  'coplanarPending',
  'bounceProbes',
  'deforming',
  'reflections',
  'hlodWarming',
  'exposure',
  'finishing',
  'fogVolume',
  'translucentLightVolume',
  'translucentBounce',
  'viewProbes',
  'screenIndirect',
  'occlusion',
  'casterSettling',
  'noisePhase',
  'fieldsBuilding',
  'notDrawn',
] as const
/** One reason of `UNSETTLED_REASONS`. */
export type UnsettledReason = (typeof UNSETTLED_REASONS)[number]

/** The terms that draw a quiet view again all the same (`drawsEveryImage`), in the order it asks them. */
export const EVERY_IMAGE_TERMS = [
  'taaConverging',
  'frameDifference',
  'surfaceAtlas',
  'pathTracing',
  'guides',
  'hairDebug',
  'effects',
  'postProcessMaterialsAnimated',
  'particles',
  'lightPatterns',
  'fogSunLightPattern',
  'waterRipples',
  'lightProfiles',
  'ambientCubemap',
  'lightShapes',
  'graphsAnimated',
  'blendGraphsAnimated',
  'fogVolumeAnimated',
  'densityVolumesPlaying',
  'decals',
  'tyreMarks',
  'clouds',
  'skyCubemaps',
  'skyCaptureOwed',
  'finishAnimated',
  'grassBlades',
  'arrivalDither',
] as const
/** One term of `EVERY_IMAGE_TERMS`. */
export type EveryImageTerm = (typeof EVERY_IMAGE_TERMS)[number]

/** The answers the device may owe a frame (`deviceAnswering`), in the order it asks them
 *  (`DEVICE_ANSWERS`); the last, the targets' size refused, `targetsAwaitedOn`'s. */
export { DEVICE_ANSWERS }
/** Each answer's index in `DEVICE_ANSWERS`: what a held frame records (`run.heldOn`). */
export const DEVICE_ANSWER = ranksOf(DEVICE_ANSWERS)

/** The three revisions a frame hold compares (`FrameRevisions`), in the order the hold names the
 *  first that moved (`firstMoved`). */
const REVISIONS = ['scene', 'view', 'resources'] as const

/** Why the hold drew an image, the one name it decided by (`FrameMetrics.drawnBecause`): a term
 *  that draws a quiet view (`EVERY_IMAGE_TERMS`: they open the table, so a term's reason is its
 *  index), else the camera moved since the view's last image drawn — its pose, projection or
 *  viewport, or a cut its host asked — with nothing unsettled but the work its move owes itself (`view`,
 *  named before `cutMoving`, `metricsPending`, `cutPending`, `residencyBusy`), else the first work
 *  unsettled (`UNSETTLED_REASONS`), else the view's first image (`firstImage`), the first revision
 *  moved since its kept image (`REVISIONS`: `view` there a view setting, such as the depth range or
 *  the quality threshold alone, a held image the engine broke itself (a mirror drawn, targets
 *  made, a sky face waiting, the simple lights, the view placed, its own cut), or a camera's move
 *  its last image already drew), the image that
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
/** The reason of an image a measurement forces (`run.drawnBecause`): one its hold would have held. */
export const DRAWN_FORCED = DRAWN_BECAUSE[BECAUSE.forced]
/** One name of `DRAWN_BECAUSE`. */
export type DrawnBecause = (typeof DRAWN_BECAUSE)[number]

/**
 * Whether each reason the hold draws an image by (`DRAWN_BECAUSE`) is owed to a clock alone: true for
 * a term that draws a still view again only because time passes — a graph that reads the time (a
 * surface's, a translucent one's, a fog volume's, a post material's), the grain, living particles, a
 * light shape fading —, for the exposure
 * adapting on the world's seconds (`exposure`) and for the draws a measurement forces (`forced`: a
 * reader that draws a still view, `drawStill`); false for the
 * work that ends — a history, a load, a compile, a settle, a revision —, for a term of such work
 * that also draws for a clock, whose clock leaves it while the world's stands (a decal's, a light
 * pattern's, the fog sun's, the clouds': `clockStands`), and for a diagnostic view that draws every
 * image whatever the clock. While a reference capture stands both clocks, the world's and the
 * image's, nothing of the first kind changes the image: its hold asks only the second
 * (`STANDING_ASKS`, `../../frame/reference/referenceStand.ts`). A paused world stands its time alone:
 * each term that moves by it asks no image while it did not move since the view's last one
 * (`clockMoves`, `worldTimeMoved`), one on the real time — a light shape fading, the grain, a graph
 * with `ignorePause` — draws on. Typed by every name: a new reason is classified where it is added.
 */
export const CLOCK_ONLY: { readonly [Name in DrawnBecause]: boolean } = {
  taaConverging: false,
  frameDifference: false,
  surfaceAtlas: false,
  pathTracing: false,
  guides: false,
  hairDebug: false,
  effects: false,
  postProcessMaterialsAnimated: true,
  particles: true,
  lightPatterns: false,
  fogSunLightPattern: false,
  waterRipples: true,
  lightProfiles: false,
  ambientCubemap: false,
  lightShapes: true,
  graphsAnimated: true,
  blendGraphsAnimated: true,
  fogVolumeAnimated: true,
  densityVolumesPlaying: true,
  decals: false,
  tyreMarks: true,
  grassBlades: true,
  arrivalDither: true,
  clouds: false,
  skyCubemaps: false,
  skyCaptureOwed: false,
  finishAnimated: true,
  lost: false,
  capturing: false,
  capturePending: false,
  frameEncoder: false,
  metricsPending: false,
  cutMoving: false,
  overBudget: false,
  noOccluderHistory: false,
  deferredDrops: false,
  bootstrap: false,
  residencyBusy: false,
  clustersOwed: false,
  texturesPending: false,
  shadowsPending: false,
  cutPending: false,
  coplanarPending: false,
  bounceProbes: false,
  deforming: false,
  reflections: false,
  hlodWarming: false,
  exposure: true,
  finishing: false,
  fogVolume: false,
  translucentLightVolume: false,
  translucentBounce: false,
  viewProbes: false,
  screenIndirect: false,
  occlusion: false,
  casterSettling: false,
  noisePhase: false,
  fieldsBuilding: false,
  notDrawn: false,
  firstImage: false,
  scene: false,
  view: false,
  resources: false,
  confirming: false,
  unstable: false,
  noiseClock: false,
  swapped: false,
  forced: true,
}

/** What the hold asks (`drawsEveryImage`, `holdWebgpuFrame`): the every-image terms by their index
 *  (`EVERY_IMAGE_TERMS`) and the unsettled reasons by their bit (`UNSETTLED_REASONS`). */
export interface HoldAsks {
  readonly terms: readonly number[]
  readonly reasons: number
}

/** The hold's asks where the clock stands (`standing`): only what is not owed to a clock alone
 *  (`CLOCK_ONLY`); else all of them. */
const asksOf = (standing: boolean): HoldAsks => ({
  terms: EVERY_IMAGE_TERMS.flatMap((term, at) => (standing && CLOCK_ONLY[term] ? [] : [at])),
  reasons: UNSETTLED_REASONS.reduce(
    (bits, reason, at) => (standing && CLOCK_ONLY[reason] ? bits : bits | (1 << at)),
    0,
  ),
})

/** Whether the world's clock stands for a reference capture (`STANDING_ASKS`): a term of work that
 *  also draws for a clock — a decal's, a light pattern's or the fog sun's graph that reads the time,
 *  clouds drifting or flashing — leaves that clock out of it then, read only where the term animates,
 *  so the hold waits for its work alone and a play reads nothing more. */
export const clockStands = (rt: { run: { gate?: { hold?: { asks: HoldAsks } } } }) =>
  rt.run.gate?.hold?.asks === STANDING_ASKS

/** Everything the hold asks, and what it asks while the world's clock stands (a reference
 *  capture's, `../../frame/reference/referenceStand.ts`). */
export const ALL_ASKS = asksOf(false)
export const STANDING_ASKS = asksOf(true)

/** What moved a revision or asked an image, one name per origin, each stamped where it arises
 *  (`stampCause`): the page's writes to the scene, the engine's own moves of the scene, the
 *  view's origins, the resources the image reads, then the world's own (a clip advanced, a body
 *  stepped, the page's `world.invalidate()`). */
export const WHY_CAUSES = [
  // The scene revision: the page wrote a pose, a visibility or a light (`readScene`), or added,
  // removed or reparented a node; the diagnostic view; a material, the shading models, the
  // lights, a rect light's picture or the fog volumes the page set; the engine's own moves of poses, vertices and
  // placements.
  'sceneWritten',
  'sceneReshaped',
  'diagnosticView',
  'materialChanged',
  'shadingModels',
  'sceneLights',
  'lightPictures',
  'fogVolumes',
  'posesMoved',
  'verticesRewritten',
  'placementsMoved',
  'placementsGrown',
  'placementsComposed',
  // The view revision: another camera or a cut of its history (`trackViewCamera`); its pose,
  // projection or viewport; its depth range or quality; the main view placed elsewhere on its
  // canvas (`placeMainView`); and what breaks a view's held image —
  // the simple lights, a sky face waiting, a mirror drawn, a mirror's settings, the jitter a mirror
  // follows, the marked depth's jitter, the shadow settings or origin, a capture's accumulation,
  // targets made, the camera's post-process, the cube captures the page asked again.
  'cameraCut',
  'viewMoved',
  'viewQuality',
  'viewPlaced',
  'simpleLights',
  'skyFaceWaiting',
  'reflectionDrawn',
  'reflectionChanged',
  'markedDepthMoved',
  'referenceReleased',
  'shadowOrigin',
  'captureAccumulation',
  'targetsMade',
  'cameraPost',
  'reflectionRecapture',
  // The resources revision.
  'skyQuality',
  'skyModule',
  'skyCubeLanded',
  'blueNoiseLanded',
  'taaLevel',
  'taaRigged',
  'vertexPoolGrown',
  'inspection',
  'litProgram',
  'reflectionPrograms',
  'cubeCaptured',
  'captureDue',
  'cloudPrograms',
  'feedbackVariant',
  'catalogueCover',
  'worldCover',
  'materialGraphs',
  'targetsResized',
  'textureColor',
  'tilesServed',
  'layersGrown',
  // Coplanar layers the device refused, asked again once the refusal's wait is out (`askLiftedSlots`).
  'layersRetried',
  'bounceSwitched',
  'viewProbes',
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
  'sortedBuffers',
  'settingsWritten',
  'shadowSetLost',
  'shadowNodes',
  'skinTable',
  'volumePrograms',
  'volumeGrid',
  'hairStrands',
  'rayTracing',
  'distanceFieldBuilt',
  // The baked light's lightmap read again once its module started: the image is drawn with it.
  'bakedLightVolume',
  // A program an image was drawn without while it compiled landed: the image is drawn with it.
  'programLanded',
  // The world's own.
  'animation',
  'physics',
  'invalidate',
] as const
/** Each cause's index in `WHY_CAUSES`: what its origin passes (`gate.resourcesChanged(CAUSE.pageLanded)`). */
export const CAUSE = ranksOf(WHY_CAUSES)

/** What a view is to the engine: the world's main view, a view the page added (`world.addView`),
 *  the engine's own views drawn beside them — a planar reflection, the marked depth, a face of the
 *  sky meshes' cube —, or a view drawn aside, a capture. */
export const VIEW_ROLES = [
  'main',
  'pageView',
  'planarReflection',
  'markedDepth',
  'skyFace',
  'aside',
] as const
/** Each role's index in `VIEW_ROLES`: what a view keeps (`WebgpuView.role`). */
export const VIEW_ROLE = ranksOf(VIEW_ROLES)
