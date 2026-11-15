// A cell of six meshes merged (`remerge.fixture.ts`, `remergingCell`), one of them moved while the
// camera stands far from it and looks away: the cell is undone at once, its meshes drawing
// themselves, and no merge begins while the camera neither sees it nor its streaming reaches it
// (`ahead.ts`: the camera the default streaming source, 100 m). Brought within that reach, still
// looking away, the cell is merged and its merged mesh drawn before the camera turns to it — the
// next merge begun since the first, none in between —; turned to it, nothing more is merged. Where
// every cell merged once quiet, wherever the view stood, a city's cells behind the camera merged
// again at each change of theirs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { remergingCell } from './remerge.fixture.ts'

/** The frames led while far: past the quiet window, many times what the first merge took. */
const FAR_FRAMES = 60

test('a cell changed out of view and far merges only once the view nears it, before it shows', async (t) => {
  const cell = await remergingCell(t)
  const { camera, meshes } = cell
  assert.deepEqual([cell.mergedKeys(), cell.mergedLive()], [['assembly:1'], [true]], 'merged')
  const joins = cell.counts().joins
  // 400 m away along +z, looking farther away.
  camera.position.set(1.25, 1, 400)
  camera.lookAt(1.25, 1, 800)
  meshes[5].position.x -= 0.01
  for (let k = 0; k < FAR_FRAMES; k++) await cell.frame()
  assert.deepEqual(
    [cell.mergedKeys(), cell.counts().joins],
    [[], joins],
    'undone, its meshes drawing themselves, no merge begun',
  )
  // 60 m away, within the view's reach, looking away still.
  camera.position.set(1.25, 1, 60)
  camera.lookAt(1.25, 1, 800)
  await cell.merged('merged once the view reaches it')
  await cell.until(() => cell.mergedLive().join() === 'true', 'its merged mesh drawn, unseen')
  assert.deepEqual(cell.mergedKeys(), ['assembly:2'], 'the one merge begun since the first')
  // Turned to it: drawn merged already, nothing merged more.
  camera.lookAt(1.25, 0, 0)
  const near = cell.counts().joins
  await cell.settled('turned to the cell')
  assert.deepEqual([cell.mergedLive(), cell.counts().joins], [[true], near], 'drawn as it was')
  assert.deepEqual([cell.world.said.refused, cell.world.said.failed], [[], []], 'nothing refused')
})
