// What reads the blended items beside the transparent pass skips those a class move retired
// (`classMoveParked.ts`), and reads them again once the move back draws them: the translucency
// lighting volume's readers.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import {
  census,
  imagesUntil,
  movingSession,
  rowSource,
  still,
  writeMode,
} from './classMove.fixture.ts'
import { readsVolume } from '../../materials/surface/blendLightSource.ts'

/** A lit glass: a blended surface of the default lit model, which the volume lights. */
const litGlass = () =>
  G.standardSurface({
    color: 0x00ff00,
    side: G.DOUBLE_SIDE,
    transparent: true,
    opacity: 0.5,
    blending: 'normal',
  })

test('a lit glass moved out of the blend pass is no reader of the translucency volume any more, and one again once moved back', async () => {
  const surface = litGlass()
  const { rt } = await movingSession([rowSource(surface)])
  const [item] = rt.blendState.blendGpu
  assert.ok(readsVolume(item), 'a lit glass reads the volume')
  const table = rt.blendState.table!
  assert.equal(table.volumeReaders, 1)
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'taken')
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 0)
  // The frame asks the volume while a reader is counted: it was made again each other image.
  assert.equal(table.volumeReaders, 0, 'its retired item read by no frame')
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken')
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 1)
  assert.equal(table.volumeReaders, 1, 'drawn again: read again')
})
