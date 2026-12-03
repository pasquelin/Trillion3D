import assert from 'node:assert/strict'
import {
  ABOVE,
  LEGS,
  drawers,
  miscovered,
  settled,
  type followed,
} from './hlodPromotedCell.fixture.ts'

/**
 * The promoted tile `run` follows (`followed`), its pages `lag` frames late, settled above the
 * city, then walked away along every leg of the move (`LEGS`): every point of it drawn by one actor
 * exactly at every frame (`miscovered`), by its HLOD 2 cell's actor alone in the end. `aboveRead`
 * reads the run once it settled above the city, before its first image is shown; `what` names the
 * run in each message.
 */
export async function walkedAway(
  run: ReturnType<typeof followed>,
  lag: number,
  what: string,
  aboveRead: () => void = () => {},
) {
  const { frame, covers, follower } = run
  for (let k = 0; k < settled(lag); k++) await frame(ABOVE)
  assert.deepEqual(miscovered(covers()), [], `${what}: above the city`)
  aboveRead()
  follower.firstImageShown()
  for (const [name, eye] of LEGS)
    for (let k = 0; k < settled(lag); k++) {
      await frame(eye(k))
      assert.deepEqual(miscovered(covers()), [], `${what}: ${name}, frame ${k}`)
    }
  assert.deepEqual(drawers(covers()), ['HLOD 2 actor'], what)
}
