// A root that can play a bank's track and a class move parked (`bankedRoots.ts`) is played by no
// frame — it marks no track used, declares no move, no frame walks it —; drawn again, its next play
// reads its state anew, its rows pointed at what it reads and its shadows drawn again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeformationFrame } from './frame.ts'
import { createBankTracks } from './bankTracks.ts'
import { createSessionDeformation } from './session.ts'
import type { BankVoter } from './bankTracks.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'

/** A root playing no track, its own record none: it reads nothing. */
const banked = () =>
  ({ pages: [], localBox: [-1, -1, -1, 1, 1, 1] }) as unknown as ClusterRoot<PageRec>
/** One view at the origin that keeps every root (`BankVoter`). */
const views: BankVoter[] = [{ eye: [0, 0, 0], multiple2: 0, leftOut: undefined, skyAlone: false }]

test('a banked root a class move parked is played by no frame, and drawn again reads its state anew', () => {
  const tracks = createBankTracks(createDeformationFrame())
  tracks.add(0, banked(), {}, 0)
  tracks.play(views, 0)
  const [root] = tracks.playing
  assert.equal(root.flipped, false, 'it reads what it read')
  tracks.rest(0, true)
  assert.deepEqual(tracks.playing, [], 'parked: no frame walks it')
  tracks.play(views, 0)
  tracks.rest(0, false)
  assert.deepEqual(
    tracks.playing.map(({ rank }) => rank),
    [0],
    'drawn again: played',
  )
  tracks.play(views, 0)
  assert.equal(root.flipped, true, 'drawn again: its state read anew, its rows pointed again')
  assert.equal(root.moved, true, 'its shadows drawn again')
})

test('the session parks a root’s play of its track with its record, and draws both again', () => {
  const session = createSessionDeformation()
  session.tracks.add(0, banked(), {}, 0)
  session.retire(0, true)
  assert.deepEqual(session.tracks.playing, [], 'parked')
  session.retire(0, false)
  assert.equal(session.tracks.playing.length, 1, 'drawn again')
})
