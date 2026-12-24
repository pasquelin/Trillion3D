import { createSelectionUniforms } from '../../../gpu/core/selection.ts'
import { createRankList } from '../../../geometry/cut/adoption/copyRanks.ts'
import { arenaInts } from '../../../wasm/arenaInts.ts'
import { createFrameGateCore } from '../../gate/gateCore.ts'
import type { WhyRecord } from '../../../diagnostic/why/record.ts'
import { HOLD_SIGNATURE_VALUES } from '../../loop/signature.ts'
import { createWebgpuBudgetState } from '../../../geometry/residency/budgetState.ts'
import { RASTER_BACKGROUND } from '../../../geometry/pages/raster.ts'
import { newGraphClocks } from '../../../materials/graph/clocks.ts'
import { SHADING } from '../../../materials/surface/pixelModel.ts'
import type { WebgpuRunState } from './run.ts'
import { newHeldCensus } from '../../../diagnostic/why/heldCensus.ts'
import { createChangedRuns } from '../../../geometry/residency/ranges.ts'
import { createImageDelay } from '../../loop/imageDelay.ts'

/** The frame's counters: what it drew, what it set aside and the images it counted. */
function runCounters(
  clearColor: number,
): Pick<
  WebgpuRunState,
  | 'clearColor'
  | 'lost'
  | 'overBudget'
  | 'visible'
  | 'selectedTriangles'
  | 'submittedTriangles'
  | 'frustumRejected'
  | 'lodLevel'
  | 'occluded'
  | 'postHidden'
  | 'cutOcclusion'
  | 'frame'
  | 'images'
  | 'viewFrames'
  | 'viewImages'
  | 'imageRevision'
  | 'timedSamples'
  | 'imagesCut'
  | 'imageCutParts'
> {
  return {
    clearColor,
    lost: false,
    overBudget: false,
    visible: 0,
    selectedTriangles: 0,
    submittedTriangles: 0,
    frustumRejected: 0,
    lodLevel: 0,
    occluded: 0,
    postHidden: 0,
    cutOcclusion: 0,
    frame: 0,
    images: 0,
    viewFrames: 0,
    viewImages: 0,
    imageRevision: 0,
    timedSamples: 0,
    imagesCut: 0,
    imageCutParts: 0,
  }
}

/** What the last image showed: its diagnostic view, its camera and the passes it left fresh. */
function runShown(): Pick<
  WebgpuRunState,
  | 'diagnostic'
  | 'shownDiagnostic'
  | 'meshEdges'
  | 'diagnosticPixelError'
  | 'lastCamera'
  | 'gpuSelection'
  | 'hizPyramidFresh'
  | 'hizTraceOwed'
  | 'depthDrawn'
  | 'gpuMetricsReady'
> {
  return {
    diagnostic: 'beauty',
    shownDiagnostic: 'beauty',
    meshEdges: null,
    diagnosticPixelError: 0,
    lastCamera: undefined,
    gpuSelection: undefined,
    hizPyramidFresh: false,
    hizTraceOwed: false,
    depthDrawn: false,
    gpuMetricsReady: false,
  }
}

/** The draw counts of the image and the flags of what it logged. */
function runDraws(): Pick<
  WebgpuRunState,
  | 'deferredDrops'
  | 'blendPagedTriangles'
  | 'blendSubmittedTriangles'
  | 'blendDrawCalls'
  | 'blendFrustumRejected'
  | 'gpuDrawCalls'
  | 'postDrawCalls'
  | 'gpuComputeDispatches'
  | 'lastProgressMs'
  | 'renderPathLogged'
  | 'outputDiagnosticLogged'
  | 'noOccluderHistory'
  | 'clustersSyncedFrame'
  | 'selectionUniforms'
  | 'asideCut'
> {
  return {
    deferredDrops: new Set(),
    blendPagedTriangles: 0,
    blendSubmittedTriangles: 0,
    blendDrawCalls: 0,
    blendFrustumRejected: 0,
    gpuDrawCalls: 0,
    postDrawCalls: 0,
    gpuComputeDispatches: 0,
    lastProgressMs: 0,
    renderPathLogged: false,
    outputDiagnosticLogged: false,
    noOccluderHistory: true,
    clustersSyncedFrame: -1,
    selectionUniforms: createSelectionUniforms(),
    asideCut: undefined,
  }
}

/** The pages the cut shows and wants, and the scratch lists beside them. The shown pages' packed
 *  ranks are copied into the arena, where the retained ranks' kernel reads them; the desired ones
 *  name the asked difference's own list, in the arena too
 *  (`../../../geometry/cut/adoption/publication.ts`). */
function runPages(): Pick<WebgpuRunState, 'shown' | 'shownPacked' | 'desired' | 'desiredPacked'> {
  return {
    shown: [],
    shownPacked: createRankList(arenaInts()),
    desired: [],
    desiredPacked: createRankList(),
  }
}

/** The pages entering and leaving the cut, its scratch lists and the epochs it holds. */
function runCut(): Pick<
  WebgpuRunState,
  | 'pagesEntered'
  | 'pagesExited'
  | 'pendingScratch'
  | 'awaitedScratch'
  | 'hostPendingScratch'
  | 'cutHeld'
  | 'cutPosesHeld'
  | 'cutEpoch'
  | 'pageArrayEpoch'
  | 'pendingHeld'
> {
  return {
    pagesEntered: null,
    pagesExited: null,
    pendingScratch: [],
    awaitedScratch: [],
    hostPendingScratch: [],
    cutHeld: false,
    cutPosesHeld: false,
    cutEpoch: 0,
    pageArrayEpoch: 0,
    pendingHeld: { epoch: -1, cut: -1, limited: false, ready: false, accepted: -1 },
  }
}

/** The frame gate and the first image's hold. */
function runGate(
  why: WhyRecord | undefined,
): Pick<
  WebgpuRunState,
  | 'ranksHeld'
  | 'gate'
  | 'graphClocks'
  | 'drawnTime'
  | 'shading'
  | 'frameHeld'
  | 'besideAwaited'
  | 'heldEmpty'
  | 'stillImage'
  | 'heldOn'
  | 'frameVerdict'
  | 'drawnBecause'
  | 'imageAsked'
  | 'imageWithheld'
  | 'initialLoad'
  | 'streamingBlocks'
> &
  ReturnType<typeof newHeldCensus> {
  return {
    ranksHeld: { epoch: -1, cut: -1, limited: false },
    gate: createFrameGateCore(HOLD_SIGNATURE_VALUES, why),
    graphClocks: newGraphClocks(),
    drawnTime: NaN,
    shading: new Float64Array(SHADING.length),
    frameHeld: false,
    besideAwaited: false,
    heldEmpty: false,
    ...newHeldCensus(),
    stillImage: false,
    heldOn: -1,
    // No image yet: the first one is drawn, for no reason recorded.
    frameVerdict: 'drawn',
    drawnBecause: null,
    imageAsked: { verdict: -1, because: -1, unsettled: 0, forSlot: false },
    // No image is shown before the view has loaded (`../../loop/firstImage.ts`).
    imageWithheld: true,
    initialLoad: true,
    streamingBlocks: false,
  }
}

/** The GPU frames in flight, the image waiting for its slot and the world upload. */
function runFlight(): Pick<
  WebgpuRunState,
  | 'presentFrom'
  | 'presentDue'
  | 'slotPut'
  | 'delay'
  | 'gpuFramesInFlight'
  | 'submittedDone'
  | 'submittedAt'
  | 'textureConverging'
  | 'feedbackWritten'
  | 'worldUploadRevision'
  | 'movedWorlds'
  | 'rowsEpoch'
  | 'funding'
> {
  return {
    // No image waits for its slot: the pace is at every refresh (`../../loop/slot.ts` `presentAtSlot`).
    presentFrom: NaN,
    presentDue: NaN,
    slotPut: false,
    delay: createImageDelay(),
    gpuFramesInFlight: 0,
    submittedDone: undefined,
    submittedAt: undefined,
    textureConverging: false,
    feedbackWritten: false,
    worldUploadRevision: 0,
    // No frame before the first image: it uploads, whatever happens.
    movedWorlds: createChangedRuns(),
    rowsEpoch: 0,
    funding: {
      ledgerBytes: undefined,
      refreshing: undefined,
      cutAsked: 0,
      pending: Promise.resolve(),
    },
  }
}

export function createWebgpuRunState(
  clearColor = RASTER_BACKGROUND,
  why?: WhyRecord,
): WebgpuRunState {
  return {
    ...runCounters(clearColor),
    ...runShown(),
    ...createWebgpuBudgetState(),
    ...runDraws(),
    ...runPages(),
    ...runCut(),
    ...runGate(why),
    ...runFlight(),
  }
}
