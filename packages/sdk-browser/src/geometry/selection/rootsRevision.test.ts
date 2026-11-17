// A reader may skip its walk of the roots behind `rootsRevision` only while every write of what it reads moves that number. Each
// home below is driven and must move it; a write of those fields anywhere but in a home fails the scan.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createShadowMobility } from '../../lighting/shadows/casters/mobility.ts'
import { MOBILITY_OFTEN_MOVING } from '../../lighting/shadows/mobilityBits.ts'
import { followHostVisibility, settleRoot } from '../../placement/hidden.ts'
import { markCasting, SHADOWLESS_ROOT } from '../../visibility/shader/castingMark.ts'
import type { ClusterRoot } from './types.ts'
import { worldMoved } from './rootWorld.ts'
import { rootsRevision, rootWritten } from './rootsRevision.ts'

/** Whether `write` moved the revision. */
function moves(write: () => void) {
  const before = rootsRevision()
  write()
  return rootsRevision() !== before
}

test('the number moves at each call, and reads the same between two', () => {
  assert.equal(rootsRevision(), rootsRevision())
  assert.ok(moves(rootWritten))
})

test('a world that moved moves it', () => {
  assert.ok(moves(() => worldMoved({})))
})

test('a mark moves it when it changes, not when it is written the same', () => {
  const root: { mark?: number } = {}
  assert.ok(!moves(() => markCasting(root, 0)), 'none, and none again')
  assert.ok(moves(() => markCasting(root, SHADOWLESS_ROOT)))
  assert.ok(!moves(() => markCasting(root, SHADOWLESS_ROOT)), 'the same')
  assert.ok(
    moves(() => markCasting(root, 0)),
    'taken away',
  )
})

test('a parked flag moves it where it flips or is settled by a cast', () => {
  const root = { hidden: true } as ClusterRoot<never>
  assert.ok(
    moves(() => settleRoot(root, 0)),
    'hidden: parked',
  )
  assert.equal(root.parked, true)
  assert.ok(!moves(() => settleRoot(root, 0)), 'nothing flips')
  root.hidden = false
  assert.ok(
    moves(() => settleRoot(root, 0)),
    'shown: taken back',
  )
  assert.equal(root.parked, false)
})

test('a root its node hides moves it, and so does the mark its node asks', () => {
  const node = new Object3D()
  const root = { pages: [{ drawSource: { node } }] } as unknown as ClusterRoot<{
    drawSource: { node: Object3D }
  }>
  const follow = () =>
    followHostVisibility([root], { entries: [], sourceOf: () => undefined }, undefined)
  follow()
  assert.ok(!moves(follow), 'nothing changed')
  node.visible = false
  assert.ok(moves(follow))
  assert.equal(root.hidden, true)
  node.visible = true
  assert.ok(moves(follow))
  assert.equal(root.hidden, false)
  assert.equal((root.mark ?? 0) & SHADOWLESS_ROOT, SHADOWLESS_ROOT)
  node.castShadow = true
  assert.ok(moves(follow))
  assert.equal((root.mark ?? 0) & SHADOWLESS_ROOT, 0)
})

test('each change of whether a placement moves moves it', () => {
  const world = new Float64Array(16)
  const mobility = createShadowMobility()
  assert.ok(
    moves(() => mobility.ensure(4, () => world)),
    'sized',
  )
  assert.ok(!moves(() => mobility.ensure(4, () => world)), 'the same size')
  assert.ok(
    moves(() => mobility.move(0, world, true)),
    'its first move',
  )
  assert.equal(mobility.moves(0), true)
  assert.ok(!moves(() => mobility.move(0, world, true)), 'moving already')
  assert.ok(
    moves(() => mobility.park(0)),
    'parked',
  )
  assert.equal(mobility.moves(0), false)
  assert.ok(
    moves(() => mobility.invalidate(1)),
    'updated where it stands',
  )
  assert.equal(mobility.moves(1), true)
  assert.ok(!moves(() => mobility.settle(1)), 'it moved a frame ago')
  assert.ok(
    moves(() => mobility.settle(1)),
    'it turned static',
  )
  assert.equal(mobility.moves(1), false)
  mobility.follow(2, 0)
  assert.ok(
    moves(() => mobility.moveLead(0, [2])),
    'its parent moved',
  )
  assert.equal(mobility.moves(2), true)
  assert.ok(
    moves(() => mobility.rearrive()),
    'every placement arrives anew',
  )
  assert.equal(mobility.moves(2), false)
  assert.ok(
    moves(() =>
      mobility.writeRoots(() => undefined, {
        castFlags: () => MOBILITY_OFTEN_MOVING,
      }),
    ),
    'arrives often moving',
  )
  assert.equal(mobility.moves(3), true)
  assert.ok(
    moves(() => mobility.ensure(2, () => world)),
    'made smaller',
  )
  assert.equal(mobility.moves(3), false)
})

/** The sources of the engine under `dir`, the tests' and fixtures' left out: those write fields of rigs. */
function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* sources(path)
    else if (/\.ts$/.test(entry.name) && !/\.(test|fixture)\.ts$/.test(entry.name)) yield path
  }
}

const PACKAGES = new URL('../../../../', import.meta.url).pathname

/** Every write of a field a root's readers read, by the file and what it writes: the first group
 *  are the homes, which move the revision beside their write (the tests above), the others name
 *  no root: a view, a camera, a DOM element, a placement of the table. A new write of these names
 *  fails here until it says which it is. */
const WRITES = [
  'sdk-browser/src/geometry/selection/rootWorld.ts root.worldAt',
  'sdk-browser/src/placement/hidden.ts root.parked',
  'sdk-browser/src/placement/append/classMoveParked.ts root.retired',
  'sdk-browser/src/placement/append/classMoveParked.ts root.retired',
  'sdk-browser/src/placement/hidden.ts entry.hidden',
  'sdk-browser/src/visibility/shader/castingMark.ts root.mark',
  'sdk-browser/src/lighting/shadows/casters/mobilityMoves.ts s.moving[rank]',
  'sdk-browser/src/lighting/shadows/casters/mobilityState.ts s.moving[rank]',
  'sdk-browser/src/lighting/shadows/casters/mobilityState.ts s.moving[rank]',
  'sdk-browser/src/lighting/shadows/casters/mobilityState.ts s.moving',
  // No root.
  'sdk-browser/src/placement/append/classMoveParked.ts item.retired',
  'sdk-browser/src/placement/append/classMoveParked.ts item.retired',
  'sdk-browser/src/session/host/workerPool.ts pool.retired',
  'sdk-browser/src/modules/deformation/frameRecords.ts r.moving',
  // A record a class move's parked root rests: its own flag down, the root's mobility untouched.
  'sdk-browser/src/modules/deformation/frameRecords.ts r.moving[i]',
  'sdk-browser/src/modules/deformation/frame.ts r.moving[i]',
  'sdk-browser/src/frame/render/encodeMarkedDepth.ts held.hidden',
  'sdk-browser/src/frame/render/encodeMarkedDepth.ts held.view.parked',
  'sdk-browser/src/frame/render/encodeMarkedDepth.ts held.view.parked',
  'sdk-browser/src/modules/planarReflections/encodePlanarReflection.ts camera.hidden',
  'sdk-browser/src/modules/planarReflections/encodePlanarReflection.ts held.view.parked',
  'sdk-browser/src/modules/planarReflections/encodePlanarReflection.ts view.parked',
  'sdk-browser/src/modules/planarReflections/encodePlanarReflection.ts view.parked',
  'sdk-browser/src/frame/render/fogView.ts look.hidden',
  'sdk-browser/src/geometry/dag/pack/packRoots.ts p.mark[w]',
  'sdk-browser/src/geometry/dag/pack/packRoots.ts p.mark[w]',
  'sdk-browser/src/geometry/dag/runtime/runtimeOps.ts packed.mark[w]',
  'sdk-browser/src/modules/bounce/viewProbes/traceWgsl.ts seen.moving',
  'sdk-browser/src/geometry/partition/cells.ts frame.hidden',
  'sdk-browser/src/lighting/distanceField/objectTable.ts entry.mark',
  'sdk-browser/src/lighting/distanceField/objectTable.ts entry.moving',
  'sdk-browser/src/lighting/distanceField/objectTable.ts entry.parked',
  'sdk-browser/src/lighting/distanceField/runtime/buildClock.ts clock.mark',
  'sdk-browser/src/modules/shadows/pagedShadow/froxel/froxelMarking.ts st.mark',
  'sdk-browser/src/modules/stats/panel/details/details.ts button.hidden',
  'sdk-browser/src/modules/stats/panel/details/details.ts pane.hidden',
  'sdk-browser/src/modules/stats/panel/details/details.ts parts.root.hidden',
  'sdk-browser/src/modules/stats/panel/details/window.ts pane.hidden',
  'sdk-browser/src/modules/stats/panel/details/window.ts root.hidden',
  'sdk-browser/src/modules/stats/panel/pick.ts control.hidden',
  'sdk-browser/src/modules/stats/panel/pick.ts dash.hidden',
  'sdk-browser/src/modules/stats/panel/pick.ts dash.hidden',
  // A density volume's record the view writes in place at each image: whether it plays on.
  'sdk-browser/src/modules/volumes/liveShadingState.ts into.moving',
  'sdk-browser/src/physics/session/sessionFrame.ts s.moving',
  'sdk-browser/src/physics/session/sessionFrame.ts s.moving',
  'sdk-browser/src/physics/session/sessionFrame.ts s.moving',
  'sdk-browser/src/physics/tiles/tileSchedule.ts this.moving',
  'sdk-browser/src/placement/compose/gpuComposeFrame.ts state.moving',
  // The coplanar detector's own words by rank — the flush that last looked at a placement, its flags —, no root's casting mark.
  'sdk-browser/src/placement/coplanar/coplanarLayers.ts ranks.mark',
  'sdk-browser/src/placement/coplanar/coplanarLayers.ts ranks.mark[at]',
  'sdk-browser/src/modules/avatar/avatarHands.ts hold.parked',
  'sdk-browser/src/modules/avatar/avatarHands.ts hold.parked',
  'sdk-browser/src/modules/avatar/avatarHands.ts hold.parked',
  // The meshes a wait for the world's image saw moving to another row at its first look.
  'sdk-browser/src/session/world/readiness.ts wait.moving',
  'sdk-core/src/scene/light/shadow/changes.ts readBox.moving',
  'sdk-core/src/scene/light/shadow/changes.ts store.moving[box]',
].sort()

test('every write of a field the roots’ readers read is a home’s, or names no root', () => {
  // An assignment, a compound one or a step, of a field by its name, on anything; `==` and `=>` are no writes.
  const field =
    /([\w$.[\]]*\.(?:worldAt|parked|hidden|mark|moving|retired)(?:\[\w+\])?)\s*(?:=(?![=>])|\+\+|--|[-+*/|&^]=|\|\|=|&&=|\?\?=)/g
  const found: string[] = []
  for (const top of ['sdk-browser/src', 'sdk-core/src', 'math/src'])
    for (const path of sources(join(PACKAGES, top))) {
      const code = readFileSync(path, 'utf8')
      for (const [, target] of code.matchAll(field))
        found.push(`${relative(PACKAGES, path)} ${target}`)
    }
  assert.deepEqual(found.sort(), WRITES)
})

test('a write by a typed array’s own methods is a home’s, or names no root', () => {
  const method =
    /([\w$.]*\.(?:worldAt|parked|hidden|mark|moving|retired))\.(?:fill|set|copyWithin|sort|reverse)\(/g
  const found: string[] = []
  for (const top of ['sdk-browser/src', 'sdk-core/src', 'math/src'])
    for (const path of sources(join(PACKAGES, top)))
      for (const [, target] of readFileSync(path, 'utf8').matchAll(method))
        found.push(`${relative(PACKAGES, path)} ${target}`)
  assert.deepEqual(found.sort(), [
    // No root: the cut delta's epoch marks by packed id, moved to the ids a compaction gives them.
    'sdk-browser/src/geometry/cut/adoption/delta.ts delta.mark',
    'sdk-browser/src/geometry/cut/adoption/heldList.ts held.mark',
    'sdk-browser/src/lighting/shadows/casters/mobilityState.ts s.moving',
    'sdk-browser/src/lighting/shadows/casters/mobilityState.ts s.moving',
    'sdk-browser/src/physics/bodies/bodyNodes.ts of.moving',
  ])
})

test('every home’s write names the rank of the root it wrote, or is one of every rank', () => {
  // The call and all it passes: a rank's place in the cut's list is read at each of these.
  const call = /(?<!function )\b(?:rootWritten|worldMoved|markCasting)\((?:[^()]|\([^()]*\))*\)/g
  const found: string[] = []
  for (const top of ['sdk-browser/src', 'sdk-core/src', 'math/src'])
    for (const path of sources(join(PACKAGES, top)))
      for (const [text] of readFileSync(path, 'utf8').matchAll(call))
        found.push(`${relative(PACKAGES, path)} ${text}`)
  assert.deepEqual(found.sort(), [
    'sdk-browser/src/frame/render/movedRoot.ts worldMoved(root, rank)',
    'sdk-browser/src/frame/render/worldUpload.ts worldMoved(selectionRoots[rank], rank)',
    'sdk-browser/src/geometry/selection/rootWorld.ts rootWritten(rank)',
    'sdk-browser/src/lighting/shadows/casters/mobilityMoves.ts rootWritten(rank)',
    // Every placement at once: whether each moves was written (`rearriveAll`, a table resized).
    'sdk-browser/src/lighting/shadows/casters/mobilityState.ts rootWritten()',
    'sdk-browser/src/lighting/shadows/casters/mobilityState.ts rootWritten()',
    'sdk-browser/src/lighting/shadows/casters/mobilityState.ts rootWritten(rank)',
    'sdk-browser/src/lighting/shadows/casters/mobilityState.ts rootWritten(rank)',
    // A root a class move parks for good, and one the move back draws again (`retire`, `revive`).
    'sdk-browser/src/placement/append/classMoveParked.ts rootWritten(rank)',
    'sdk-browser/src/placement/append/classMoveParked.ts rootWritten(rank)',
    'sdk-browser/src/placement/compose/gpuComposeLinks.ts worldMoved(root, rank)',
    'sdk-browser/src/placement/compose/gpuComposeSlot.ts worldMoved(rt.layout.selectionRoots[rank], rank)',
    'sdk-browser/src/placement/compose/gpuComposeWorld.ts worldMoved(root, rank)',
    'sdk-browser/src/placement/hidden.ts markCasting(root, nodeCasting(node), rank)',
    'sdk-browser/src/placement/hidden.ts rootWritten(rank)',
    'sdk-browser/src/placement/hidden.ts rootWritten(rank)',
    // Every placement at once: a compaction gave each root left its new rank.
    'sdk-browser/src/placement/ranks/compactSession.ts rootWritten()',
    'sdk-browser/src/placement/update.ts markCasting(root, rowCasting(root.placement!), rank)',
    'sdk-browser/src/placement/update.ts worldMoved(root, rank)',
    'sdk-browser/src/visibility/shader/castingMark.ts rootWritten(rank)',
  ])
})

test('no root is written at a rank of the list the readers walk: it only grows, by one writer', () => {
  const list =
    /selectionRoots(?:\[[^\]]*\]\s*=(?![=>])|\.(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)\(|\.length\s*=(?!=))/g
  const found: string[] = []
  for (const path of sources(join(PACKAGES, 'sdk-browser/src')))
    for (const [text] of readFileSync(path, 'utf8').matchAll(list))
      found.push(`${relative(PACKAGES, path)} ${text}`)
  assert.deepEqual(found, ['sdk-browser/src/placement/webgpuGrownCut.ts selectionRoots.push('])
})
