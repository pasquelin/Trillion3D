// The steps a slot module's arrival tests share, over a session of the lit quad or a slot module's
// own (`./passSlot.fixture.ts`): a preparation held by the code, a round refused, a read that waits
// for a code a view came to want.
import assert from 'node:assert/strict'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { stillClock } from './censusHold.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import {
  drawImages,
  turn,
  type Drawing,
  type servedFamily,
  type SlotSession,
} from './passSlot.fixture.ts'

/** The session's preparation begun while its family `served` is behind the gate, asserted held by
 *  the code: its frames wait for the round `code` on the compile ledger (`askPassSlots`), and the
 *  preparation has not ended some turns after, `absent` asserting nothing of the row done
 *  meanwhile; then the gate opened and the preparation awaited. */
export async function preparedOnArrival(
  session: SlotSession,
  served: Pick<ReturnType<typeof servedFamily>, 'open'>,
  code: string,
  absent: () => void = () => {},
) {
  let prepared = false
  const preparing = session.backend.prepare().then(() => void (prepared = true))
  const asked = () => session.waitedFor().includes(code)
  for (let waited = 0; waited < 2000 && !asked(); waited++) await turn()
  assert.ok(asked(), 'the frames wait for the code')
  await turns(50)
  assert.equal(prepared, false, 'the preparation waits for the code')
  absent()
  served.open()
  await preparing
}

/** The session prepared, its row then wanted (`want`, a gate opened or a setting written) and an
 *  image drawn, the family's whole round refused, asserted told once. The images drawn before the
 *  session draws on. */
async function refusedRound(
  session: SlotSession,
  served: ReturnType<typeof servedFamily>,
  want: () => void,
) {
  await session.backend.prepare()
  want()
  session.backend.render(cameraAt(0.1, 5))
  await served.demand.settled()
  assert.equal(served.refusals(), 1)
  return session.drawnImages()
}

/** After its round refused (`refusedRound`, which returned `drawn`), the session drawing on:
 *  three more images drawn (`drawImages`: by its own `draw`, under its own camera, where it has one),
 *  no round asked while the family's pause runs, the refusal told once for its round, no frame
 *  waiting for the round `code`, `absent` asserting nothing of the row drawn, and more images
 *  composed than `drawn`. */
async function drawsOnRefused(
  session: SlotSession & Drawing,
  served: ReturnType<typeof servedFamily>,
  code: string,
  drawn: number,
  absent: () => void,
) {
  await drawImages(session, 3)
  assert.equal(served.demand.arrived, false)
  assert.equal(served.tries(), 1, 'no round asked while its pause runs')
  assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
  assert.equal(session.waitedFor().includes(code), false, 'no frame waits')
  absent()
  assert.ok(session.drawnImages() > drawn, 'the session draws on after the refusal')
}

/** A view that came to want the row after the preparation, its family behind the gate: `images`
 *  images rendered and never flushed — a page's read waits for the code a view wants, a flush would
 *  not return —, `absent` asserting after each that nothing of the row is drawn, and no frame
 *  waiting for the round `code`; then a read begun (a flush, as before a capture of the canvas),
 *  asserted waiting for the code, the gate opened and the read awaited, its image drawn with it. */
export async function readWaitsForCode(
  session: SlotSession,
  served: ReturnType<typeof servedFamily>,
  code: string,
  absent: () => void,
  images = 2,
) {
  for (let image = 0; image < images; image++) {
    session.backend.render(cameraAt(0.1 + image * 0.02, 5))
    absent()
  }
  assert.equal(session.waitedFor().includes(code), false, 'no frame waits')
  let read = false
  const reading = session.backend.flush().then(() => void (read = true))
  await turns(50)
  assert.equal(read, false, 'the read waits for the code')
  served.open()
  await reading
}

/** A round of the row's code refused whole once the session wanted it (`refusedRound`, `want`; its
 *  family served by `refusedFamily`), and the session drawing on after it (`drawsOnRefused`,
 *  `absent`): the clock held within the family's pause (`RETRY_AFTER_CAP_MS`) meanwhile, so the
 *  frames ask no new round and nothing waits for one; `held`, what the session is set to once the
 *  clock is held, before anything is drawn. */
export async function refusedDrawingOn(
  session: SlotSession & Drawing,
  served: ReturnType<typeof servedFamily>,
  code: string,
  want: () => void,
  absent: () => void,
  held: () => void = () => {},
) {
  const before = stillClock(1000)
  try {
    held()
    const drawn = await refusedRound(session, served, want)
    await drawsOnRefused(session, served, code, drawn, absent)
  } finally {
    before()
  }
}

/** A session whose row is not wanted at its opening: prepared and two images drawn
 *  (`drawImages`), its family asserted never asked; the row then wanted (`want`) and a read
 *  waiting for its code (`readWaitsForCode`, `absent`), the gate opened and the read awaited. */
export async function wantedLater(
  session: SlotSession & Drawing,
  served: ReturnType<typeof servedFamily>,
  code: string,
  want: () => void,
  absent: () => void,
) {
  await session.backend.prepare()
  await drawImages(session, 2)
  assert.equal(served.asked(), 0, 'not wanted yet: its code never asked')
  want()
  await readWaitsForCode(session, served, code, absent)
}
