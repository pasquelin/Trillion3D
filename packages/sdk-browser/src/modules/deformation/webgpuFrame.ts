import { worldStretch } from '../../geometry/selection/rootWorld.ts'
import { noteDeformed } from '../../frame/render/movedGeometry.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { readAnimationSetting } from '../../../../sdk-core/src/contracts/animationOptions.ts'
import { noteKeyRecords } from '../../blend/keyRecords.ts'
import { holdReach } from '../../geometry/dag/placement/rootReach.ts'
import { updateWavePages } from './wavePages.ts'
import { followRootBlocks } from './outputs.ts'
import type { SessionDeformation } from './session.ts'
import { votesFor, type BankVoter } from './bankTracks.ts'
import type { SelectionUniforms } from '../../gpu/core/selection.ts'
import { castersFilter } from '../../frame/render/cutViewSet.ts'
import type { ViewOverrides } from '../../frame/backend/state/viewOverrides.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The animation's setting `field` the session holds (`animationOptions.ts`), by its one
 *  resolver, read at each frame. */

/** Root `rank` reaches `reach` this frame, `moved` saying whether what it draws moved: its reach
 *  set for the CPU cut (`ClusterRoot.reach`) and in its mark for the GPU cut, and, when it moved
 *  or its reach changed, the root declared to the shadow scheduler with its rest box grown by the
 *  most it reached. Whether its reach changed. */
function followReach(rt: WebgpuPagesRuntime, rank: number, reach: number, moved: boolean) {
  const root = rt.layout.selectionRoots[rank],
    before = root.reach ?? 0
  const grew = holdReach(rt, rank, reach)
  if (moved || grew) noteDeformed(rt, rank, Math.max(before, reach) * worldStretch(root))
  return grew
}

/** The views a banked root's state is decided for (`createBankTracks().play`), rewritten each image
 *  — a view votes for the roots it draws, and only for those (`votesFor`) —: the drawn view, through
 *  `cam` (a capture's too, for its own image), and the last of every view kept on screen, the main
 *  one and each persistent one that draws (not `parked`). Each vote holds the view's eye, its screen
 *  multiple squared, the roots its cut leaves out by its lists (`castersFilter`: the marked depth's
 *  view keeps the objects that ask for it, a face of the sky meshes' capture the sky's nodes where
 *  each sky surface has one), read where the view keeps its cut (`selectionUniforms`: the gate's
 *  while it is drawn), and whether its image is sky surfaces alone (`skyMeshCapture`, the one
 *  override its draw reads to draw them alone, `encodeVis.ts`). */
const voters: BankVoter[] = frameRecord([])
let votes = 0

/** The next vote: the view through `cam`, whose cut's uniforms are `uniforms` and whose passes
 *  `overrides` turns off or forces. */
function vote(
  cam: EngineCamera,
  uniforms: SelectionUniforms | undefined,
  overrides: ViewOverrides,
) {
  const voter = (voters[votes++] ??= {
    eye: cam.eye,
    multiple2: 0,
    leftOut: undefined,
    skyAlone: false,
  })
  const p = cam.projection,
    multiple = Math.max(p[0], p[5])
  voter.eye = cam.eye
  voter.multiple2 = multiple * multiple
  voter.leftOut = uniforms && castersFilter(uniforms)
  voter.skyAlone = !!overrides.skyMeshCapture
}

function votersOf(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  const { main, persistent, active } = rt.views
  votes = 0
  vote(cam, rt.run.selectionUniforms, active.overrides)
  if (main.cam !== cam) vote(main.cam, main.run.selectionUniforms, main.overrides)
  for (let k = 0; k < persistent.length; k++) {
    const view = persistent[k]
    if (!view.parked && view.cam !== cam) vote(view.cam, view.run.selectionUniforms, view.overrides)
  }
  voters.length = votes
  return voters
}

/** Whether the view of the vote `drawn` draws none of the banked `roots` (`votesFor`): a face of
 *  the sky meshes' capture, a view kept to other objects. */
function drawsNone(
  drawn: BankVoter,
  roots: readonly { rank: number; root: ClusterRoot<PageRec> }[],
) {
  for (let k = 0; k < roots.length; k++)
    if (votesFor(drawn, roots[k].root, roots[k].rank)) return false
  return true
}

/** The tracks of the animation banks this frame (`bankTracks.ts`): their table written from the
 *  clocks under the run-time settings, each banked root's state taken for the views on screen that
 *  draw it (`votersOf`) — the finest any asks, so that two views on either side of a root's screen
 *  size do not switch it at each image —, the rows of a root whose state changed pointed at what it
 *  reads now, and every banked root's reach followed — those a class move parked left out
 *  (`BankedRoot.resting`, `playing`). An image whose view draws no banked root it plays plays
 *  nothing: the next image that draws one takes what changed since. With every banked root parked,
 *  the table is written with no track used: the bank pass poses none. */
function playTracks(rt: WebgpuPagesRuntime, deformation: SessionDeformation, cam: EngineCamera) {
  const { tracks } = deformation
  if (!tracks.count) return
  const { playing } = tracks,
    views = votersOf(rt, cam)
  if (playing.length > 0 && drawsNone(views[0], playing)) return
  tracks.write(
    readAnimationSetting(rt, 'animationBankTimeScale'),
    readAnimationSetting(rt, 'animationBankInterpolation'),
  )
  tracks.play(views, readAnimationSetting(rt, 'animationMinScreenSize'))
  for (let k = 0; k < playing.length; k++) {
    const { rank, root, flipped, reach, moved } = playing[k]
    if (flipped) {
      followRootBlocks(rt, root, rank)
      // Whether it deforms is what it reads: its shadow word is written again.
      rt.lights.mobility.touch(rank)
    }
    followReach(rt, rank, reach, moved)
  }
}

/**
 * Brings the session's GPU deformation to this image, once its poses are uploaded: each
 * deformed root's record rewritten — this frame's palette, weights and wave phases beside the last
 * frame's — and the block sent to the float pool when one moved; each root's reach followed
 * (`followReach`); each page the waves alone carry bounded where they carry it (`wavePages.ts`).
 * Every record deforms, whatever its root's size on screen. The roots that can play a track of
 * the animation banks follow theirs (`playTracks`): the GPU poses the tracks' records
 * (`bankWgsl.ts`), and such a root rests while it is under its screen size for every view on
 * screen. Returns whether a record moved.
 */
export function updateWebgpuDeformation(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  const deformation = rt.vis.deformation,
    device = rt.gpu.device,
    pool = rt.vis.concatPos
  if (!deformation?.any || !device || !pool) return false
  const roots = rt.layout.selectionRoots,
    frame = deformation.frame
  const moved = deformation.update(rt.run.frame)
  const ranks = deformation.recordRanks
  // A session's records may run ahead of the roots its cut has drawn yet; one a class move parked
  // rests (`ClusterRoot.retired`): its reach is followed by no frame.
  for (let k = 0; k < ranks.length && ranks[k] < roots.length; k++) {
    const i = ranks[k],
      entry = deformation.entryOf(i)
    if (deformation.tracks.plays(i) || roots[i].retired) continue
    // The transparents' records hold the reach of waves alone, which moves as the water is set, not with their clock
    // (`readWavedBox`), and whether more may carry a water past its box (`outgrowsBox`): a soft body's source, which joins a
    // session already drawn, is told as it first moves its placement.
    const rested = !roots[i].reach && frame.softens(entry)
    if (
      followReach(rt, i, frame.reach[entry], frame.dirty[entry] === 1) &&
      (rested || frame.wavesAlone(entry) !== undefined)
    )
      noteKeyRecords(rt.blendState)
    // A record written anew may lie elsewhere: the root's shadow words weigh its box again
    // (`posedBoxOf`), this image, before its casters are bounded by it.
    if (frame.dirty[entry] === 1) rt.lights.mobility.touch(i)
    // A record that moved invalidates the root's shadows as a move does: cached as dynamic, static
    // again once it has not moved for the frames a move settles in.
    if (frame.moving[entry] === 1) rt.lights.mobility.invalidate(i)
  }
  playTracks(rt, deformation, cam)
  updateWavePages(rt, deformation, moved)
  if (moved) device.queue.writeBuffer(pool, deformation.base * 4, frame.block)
  return moved
}
