import type { CullView } from '../../render/cutFreeze.ts'
import type { OwedImage } from '../../loop/slot.ts'
import type { SlotImages } from '../../loop/slotShown.ts'
import type { ImageDelay } from '../../loop/imageDelay.ts'
import type { ViewCamera } from '../../../camera/world.ts'
import type { MeshEdges } from '../../../../../sdk-core/src/diagnostic/meshEdges.ts'
import type { DiagnosticMode } from '../../../../../sdk-core/src/diagnostic/views.ts'
import type { PageRec } from '../../../geometry/selection/types.ts'
import type { RankList } from '../../../geometry/cut/adoption/copyRanks.ts'
import type { GpuSelection, SelectionUniforms } from '../../../gpu/core/selection.ts'
import type { AsideCut } from '../../../gpu/core/aside.ts'
import type { FrameGateCore } from '../../gate/gateCore.ts'
import type { WebgpuBudgetState } from '../../../geometry/residency/budgetState.ts'
import type { MovedWorlds } from '../../render/movedWorlds.ts'
import type { DeviceGrant } from '../../../gpu/core/errorScope.ts'
import type { GraphClocks } from '../../../materials/graph/clocks.ts'
import type { DeviceAnswer, FrameVerdict } from '../../../../../sdk-core/src/contracts/metrics.ts'

/** What the current image decided and counted: the cut, the coverage budget, the metrics the host
 *  reads, and the occlusion history the next image inherits. */
export interface WebgpuRunState extends WebgpuBudgetState {
  /** The clear colour every pass reads, `0xrrggbb`; set in place by `io/clearColor.ts`. */
  clearColor: number
  lost: boolean
  /** Why the device was lost, `reason: message`, the device's own cause added when it came after
   *  (`io/lost.ts`); absent while it holds and after a dispose, which gives no cause. */
  lostCause?: string
  overBudget: boolean
  visible: number
  selectedTriangles: number
  submittedTriangles: number
  frustumRejected: number
  lodLevel: number
  /** The adopted cut's occlusion counts: the items the previous image's pyramid hid, held for the
   *  post pass, and those the post pass's pyramid hid for good (`SelectionResult.occluded`). */
  occluded: number
  postHidden: number
  /** The occlusion the adopted cut was made under (`SelectionUniforms.occlusion`): the counts above say nothing of one it did not test. */
  cutOcclusion: number
  frame: number
  /** The session's images, drawn or held still (`advanceImageNumber`), every view's together:
   *  `frame` less the frames asked and not drawn (`notDrawn`). A view's noise's clock, its settling
   *  (`imagesSinceChange`) and the histories it carries from one image to the next count its own
   *  (`viewImages`, `viewFrames`, `../../render/noiseFrame.ts`), never these. `frame`, which every
   *  frame that encoded moves, keys what one frame's work memoizes. */
  images: number
  /** The drawn view's own `frame` and `images`, each view keeping its own (`VIEW_RUN_KEYS`) and
   *  advancing them as it is drawn (`advanceImageNumber`): what its noise's clock, its settling and
   *  the histories it carries from one of its images to the next count, a frame another view drew
   *  between two of its own being none of them. One view alone counts the session's. */
  viewFrames: number
  viewImages: number
  imageRevision: number
  /** The timing samples closed so far: each closed image, abandoned or waiting ones included, takes the next number, whatever `imageRevision` is. */
  timedSamples: number
  /** The mode the drawn view is drawn in: the world's (`shownDiagnostic`), but the beauty where the
   *  drawn view asks it (`ViewOverrides.beauty`); written as a view is switched in
   *  (`./viewOverrides.ts` `followDrawnDiagnostic`) and as the world sets its own
   *  (`showDiagnostic`). */
  diagnostic: DiagnosticMode
  /** The diagnostic view the world shows (`world.diagnostic.mode`, `Engine.setDiagnostic`). */
  shownDiagnostic: DiagnosticMode
  /** The edges laid over the view (`../../../visibility/passes/meshEdges.ts`), none by default. */
  meshEdges: MeshEdges | null
  diagnosticPixelError: number
  lastCamera: ViewCamera | undefined
  gpuSelection: GpuSelection | undefined
  /** Hi-Z pyramid built this submission: the transparent test never strips another image's. */
  hizPyramidFresh: boolean
  /** The image's trace layers left to the seal of the depth after the surfaces are written
   *  (`PassSlotCode.sealsPyramid`), not built yet: built by the seal, else after its point
   *  (`../../../visibility/passes/passes.ts`). */
  hizTraceOwed: boolean
  /** Level 0 of the Hi-Z holds this image's whole opaque depth: the pyramid's nearest layer,
   *  which the reflections march, can be built from it (`../../../lighting/reflections/frame.ts`). */
  depthDrawn: boolean
  gpuMetricsReady: boolean
  deferredDrops: Set<string>
  /** Triangles of the transparent clusters the cut holds, counted once whatever the pass count. */
  blendPagedTriangles: number
  blendSubmittedTriangles: number
  blendDrawCalls: number
  blendFrustumRejected: number
  gpuDrawCalls: number
  /** Of `gpuDrawCalls`, the draws of the cut's post pass (`raster.rest`, `drawVis`): the slots a cut in two passes draws again, which a cut
   *  in one pass draws in its first; and those of the layers' shadow page marks, drawn one image in several (`encodeLayerMarks`) — what the
   *  frame's signature leaves out (`sampleWebgpuFrame`). */
  postDrawCalls: number
  /** Compute dispatches of the image: the opaque raster is not a draw call. */
  gpuComputeDispatches: number
  lastProgressMs: number
  renderPathLogged: boolean
  outputDiagnosticLogged: boolean
  noOccluderHistory: boolean
  clustersSyncedFrame: number
  /** The drawn view's cut uniforms: each view writes its own (`./view.ts`). */
  selectionUniforms: SelectionUniforms
  /** The main view's cull view while its cut is frozen, none while it follows the camera
   *  (`../../render/cutFreeze.ts`). */
  cullView?: CullView
  /** A freeze asked before the first image, put on it (`../../render/cutFreeze.ts`). */
  cullPending?: boolean
  /** A frame inspection asked (`../../../diagnostic/inspection/read.ts`): run once, right after the main
   *  view's next image is submitted. */
  inspect?: () => void
  /** A view drawn beside the main one cuts there (`../../../geometry/dag/aside.ts`), from its first
   *  image; the main view has none. */
  asideCut: AsideCut | undefined
  shown: PageRec[]
  /** The packed rank of each shown page, rank by rank: one record serves many placements. The main
   *  view's is a copy, made with its `shown` into the arena; a view aside's is its drawn
   *  difference's own, in the arena too: the retained ranks' kernel reads it in place. */
  shownPacked: RankList
  desired: PageRec[]
  /** The packed rank of each desired page, rank by rank: the difference that writes `desired`
   *  names its own ranks there (`createCutDelta`), read in the image, never kept or written. */
  desiredPacked: RankList
  /** Pages the residency path had to touch this image; null before a GPU cut reported one. */
  pagesEntered: number | null
  pagesExited: number | null
  // Reused every image; the cut changes, the arrays behind it do not.
  pendingScratch: string[]
  /** Records whose bytes are still awaited, refilled before each pending-address walk. */
  awaitedScratch: PageRec[]
  /** Array of the list returned to the host, for it alone: render tracking writes into the other, and
   *  a list held from one image to the next would not survive that sharing. */
  hostPendingScratch: string[]
  /** True when adoption reread the sample already held: `desired` and `shown` have not moved. */
  cutHeld: boolean
  /** True when the cut adopted was taken under the poses and the camera in place, its lists moved or
   *  not: what a still view waits for (`cutMoving`), the occlusion verdicts wandering under the jitter. */
  cutPosesHeld: boolean
  /** Age of the cut's lists: rises as soon as an adoption rewrites them, rendered or not. What a
   *  keeper of a list from one image to the next reads. */
  cutEpoch: number
  /** Rises every time a page receives or loses its bytes: what the waited-for list reads. */
  pageArrayEpoch: number
  /** What each list returned to the host describes: the state that produced it, or `-1` if it is to
   *  be remade. A list is kept only if everything it depends on is still that one. */
  pendingHeld: {
    epoch: number
    cut: number
    limited: boolean
    ready: boolean
    /** What the pool had accepted of the cut (`CutPending.accepted`). */
    accepted: number
  }
  ranksHeld: { epoch: number; cut: number; limited: boolean }
  /** Image entry: revisions, view origin, reread of the source graph, walk of world matrices and
   *  held-image witness. See `../../gate/gateCore.ts`. */
  gate: FrameGateCore
  /** The clocks a material graph reads, in seconds — the world's, which a pause holds, and the wall
   *  clock —, taken once at the start of each image (`resetFrameCounters`, `takeGraphClocks`): the
   *  opaque resolve, the transparent pass, the fog's voxelisation, the light patterns' atlas and
   *  the exposure of one image read one value. */
  graphClocks: GraphClocks
  /** The world's time the view's last image was drawn at (`graphClocks.time`), NaN before it drew
   *  one, stamped once that image is submitted (`../../render/gpuCut.ts`), never by a frame that
   *  drew none: what a term that moves by the world's time — in the hold, or in a pass of the next
   *  image — compares the time with (`worldTimeMoved`). */
  drawnTime: number
  /** The shading settings this image reads, once (`readShading`, `SHADING`,
   *  `../../../materials/surface/pixelModel.ts`): the normal curvature's curve and the models' switches
   *  (`eyeNormal`, `coatLayerNormal`). Read at the image's start (`followModelSwitches`,
   *  `../../prepare/lobesTarget.ts`); every uniform that carries them copies these words. */
  shading: Float64Array
  /** The shading words the last drawn image wrote in its uniform: a setting that turned since moves the
   *  scene as a material written in place does (`followModelSwitches`). Unset before the first image. */
  shadingDrawn?: Float64Array
  /** True when the current image was held and nothing more will be drawn unasked: no CPU step
   *  was executed, and no device answer in flight asks another — targets refused included. */
  frameHeld: boolean
  /** Whether a view beside the main one is awaited for its light (`../../loop/flightsLeft.ts`), as the last image asked of the main view
   *  found it: held or not, that image may be drawn once more when it comes. */
  besideAwaited: boolean
  /** The answer the last frame asked was held on, its index in `DEVICE_ANSWERS`, -1 none
   *  (`deviceAnswering`, `../../loop/deviceAnswer.ts`); a frame held on targets not granted, the
   *  grant it waits for (`targetsAwaitedOn`). */
  heldOn: number
  /** What became of the drawn view's last image, and why it was drawn, `null` held: two constant
   *  names (`recordDrawn`, `../../../diagnostic/why/image.ts`), each view's own
   *  (`VIEW_RUN_KEYS`); `FrameMetrics.frameVerdict` and `drawnBecause` are the main view's. */
  frameVerdict: FrameVerdict
  drawnBecause: string | null
  /** The image the hold asked of the drawn view, not settled yet (`drawImage`,
   *  `../../loop/hold.ts`): its verdict (`VERDICT`, -1 none asked), the reason it is drawn by
   *  (`BECAUSE`) and its unsettled bits — published once it is submitted (`imageDrawn`), or as not
   *  drawn (`imageNotDrawn`), never before; and whether it waits for its slot on the canvas
   *  (`forSlot`, `../../render/encoder.ts` `waitsForSlot`), said `drawnOwed` then. One record a run,
   *  written in place. */
  readonly imageAsked: { verdict: number; because: number; unsettled: number; forSlot: boolean }
  /** True when the image being drawn is drawn only for what settles over images — the view stands and nothing is unsettled
   *  (`holdWebgpuFrame`), a term of `drawsEveryImage` alone drawing it: the lighting runs more of its updates in it. */
  stillImage: boolean
  /** True when the frame held drew no image — a device answer in flight, targets not granted (`holdWebgpuFrame`): it is no image of the view's number (`../../loop/imageNumber.ts`), whatever it says of `frameHeld`. */
  heldEmpty: boolean
  /** The main view's images held empty since the session opened (`FrameMetrics.imagesHeldEmpty`),
   *  the same by answer, a new table at each (`heldEmptyByAnswer`), and the answer of the last
   *  (`heldEmptyOn`, its index in `DEVICE_ANSWERS`, -1 none): moved by a held image alone
   *  (`noteHeldEmpty`, `../../../diagnostic/why/heldCensus.ts`). */
  imagesHeldEmpty: number
  heldEmptyByAnswer: Readonly<Partial<Record<DeviceAnswer, number>>>
  heldEmptyOn: number
  /** The compiles the session's device had been asked when its first image was shown
   *  (`programsAsked`, `../../loop/firstImage.ts`): those asked since are late
   *  (`FrameMetrics.programsAskedLate`). */
  programsAskedBefore: number
  /** The images, every view's, submitted in parts since the session opened, cut at their fills
   *  (`FrameMetrics.imagesCut`, `../../render/imageCut.ts`), and the parts the queue took of them
   *  (`imageCutParts`): moved by a cut image alone (`takeImage`, `../../render/encoder.ts`). */
  imagesCut: number
  imageCutParts: number
  /** True while every image is drawn and none is presented (`../../loop/firstImage.ts`), every
   *  view's: until the main view has loaded once (`initialLoad`), and while a partition's load
   *  blocks on slow streaming (`streamingBlocks`). */
  imageWithheld: boolean
  /** True until the main view has loaded once: the session's initial load (`Engine.initialLoad`). */
  initialLoad: boolean
  /** Whether a partition's load blocks on slow streaming (`Engine.streamingBlocks`). */
  streamingBlocks: boolean
  /** The tick the interactive loop drew its last main frame at, ms on the frames' clock, which its
   *  image's slot dates from, till the image leaves; NaN once it left, or under a view placed over
   *  the main canvas (`../../loop/slot.ts` `presentAtSlot`). */
  presentFrom: number
  /** When the main image waiting for its slot goes on the canvas: `presentsAfter` ticks after it
   *  was drawn, half a refresh early, where the frame pace spaces the frames
   *  (`../../render/encoder.ts` `waitsForSlot`); NaN where none waits. */
  presentDue: number
  /** Whether the loop's last tick put a paced image on the canvas (`../../loop/slot.ts`
   *  `presentAtSlot`): the frame it draws then goes in a task of its own
   *  (`../../loop/interactiveFrame.ts` `drawsApartWebgpuFrame`). */
  slotPut: boolean
  /** The main image owed at its slot while a frame drawn before it went on, and that frame's submit
   *  held for it (`../../loop/slot.ts`): made at the first image owed so, where the pace puts its
   *  images a refresh later; none on a page that never does, one compare a frame. */
  owed?: OwedImage
  /** The main images drawn for their slot, due, owed and put on since the loop's last tick that
   *  drew (`../../loop/slotShown.ts`): made at the first one. */
  slotImages?: SlotImages
  /** The steps of the main images and the time each took from its step to the canvas and to the
   *  device's answer (`../../loop/imageDelay.ts`). */
  delay: ImageDelay
  /** Images submitted whose GPU work the device has not finished: the loop draws no further one
   *  past `DAG_READBACK_SLOTS` of them (`../../loop/interactiveFrame.ts`, `skipsWebgpuFrame`). */
  gpuFramesInFlight: number
  /** The device's answer for the main view's last submit, until the loop's feedback wait takes it. */
  submittedDone: Promise<void> | undefined
  /** The queue's submit count when `submittedDone` was asked: a later submit (a view drawn beside,
   *  a capture, a readback) outruns it and the loop asks the device again. */
  submittedAt: number | undefined
  /** A barrier converges the textures: every pixel publishes its image feedback. */
  textureConverging: boolean
  /** A pass of the image — opaque or blend — wrote the feedback target: something to reduce. */
  feedbackWritten: boolean
  /** Revision whose matrices are carried to the GPU and to transparent items. */
  worldUploadRevision: number
  /** The placements whose world a call wrote since the last upload (`../../render/movedWorlds.ts`). */
  movedWorlds: MovedWorlds
  /** Raised by every row write — a world named (`noteWorldMoved`), a root's words written
   *  (`flipWorld`) —: the epoch the running cut is stamped at once it holds what they wrote
   *  (`GpuSelection.epoch`), at its adoption (`../../prepare/cut.ts`, `adoptCut`) and at each upload
   *  of the worlds (`../../render/worldUpload.ts`). */
  rowsEpoch: number
  /** The session's memory funding (`../../prepare/targetFunding.ts`, `../../io/memory.ts`). */
  funding: WebgpuFunding
}

/** What the session's memory funding holds between two asks. */
interface WebgpuFunding {
  /** The device ledger's bytes the targets were last funded at: a refusal is said once a ledger
   *  state, not every frame. */
  ledgerBytes: number | undefined
  /** The pools funded again beside targets already in place, one at a time. */
  refreshing: DeviceGrant | undefined
  /** Bytes of the cut's table about to be made, funded with what the tables hold, 0 between two
   *  admissions (`admitCutTables`). */
  cutAsked: number
  /** The geometry pool's renewals, one after the other, each drawn from the catalogue as it
   *  stands (`growWebgpuPagePool`). */
  pending: Promise<unknown>
}
