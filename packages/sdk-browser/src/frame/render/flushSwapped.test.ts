// A flush ends on the scene's full image: what an image of the flush swapped in — the clouds' passes,
// started after the session's first image once the images before made their volumes — is waited for
// by the barrier (`swapsSettled`, `askedPipelines`' compiles in the ledger), after the pose's settle
// as well (`settlePose`), and drawn where it landed during the settle's own waits on the device,
// before the barrier read the ledger (`swapsLanded`): the image the flush ends on, which a page
// reads back, draws them; and the sky light's capture, begun again once its clouds' tracing landed,
// owes a cube with them, which the flush draws before it ends (`skyCubeOwed`). The session is the
// census's lit quad under a sky word with its sky light and clouds (`censusScene`), run twice as the
// census runs it, so that the code families it fetches have arrived.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HDR_COMPOSITION_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { SCENE_SHAPES } from '../slots/censusShapes.fixture.ts'
import { censusScene } from '../slots/censusScene.fixture.ts'

const CLOUDS = 'S7 the lit view under a sky word with its sky light and clouds'

/** The commands of the last image a frame's window drew: those after the composition of the image
 *  before, up to its own. */
function lastImage(commands: readonly string[]) {
  const composed = (command: string) => command.includes(HDR_COMPOSITION_PASS)
  const last = commands.findLastIndex(composed)
  const before = commands.slice(0, last).findLastIndex(composed)
  return commands.slice(before + 1, last + 1)
}

test("the image the session's first flush ends on draws the clouds its sky declares, its sky light's cube traced with them", async () => {
  const shape = SCENE_SHAPES[CLOUDS]!
  await censusScene(shape)
  const census = await censusScene(shape)
  const first = census.frames.find((frame) => frame.name === 'drawn 1')!
  const image = lastImage(first.commands)
  assert.ok(image.length > 0, 'the flush drew an image')
  for (const pass of ['cloud trace', 'cloud reconstruction', 'cloud composition'])
    assert.ok(
      image.some((command) => command.includes(`Trillion3D ${pass}`)),
      `the image the first flush ends on draws the ${pass}: ${image.join(' ; ')}`,
    )
  // The sky light captures in real time with the clouds in its cube (`inSkyCapture`): the flush
  // steps the capture through its clouds before it ends (`skyCubeOwed`).
  assert.ok(
    first.commands.some((command) => command.includes('Trillion3D sky light clouds')),
    `the first flush traces the clouds into the sky light's cube: ${first.commands.join(' ; ')}`,
  )
})
