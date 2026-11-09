import test from 'node:test'
import assert from 'node:assert/strict'
// A camera cut track lending its view the shot under the head, as Unreal's Camera Cut track: the
// view's own camera between shots and back at the stop where it restores; the last shot kept where
// it keeps.
import { camera } from '../camera/index.ts'
import { sequenceOf } from './sequence.fixture.ts'
import type { CameraCutTrack, SequenceView } from './sequenceTypes.ts'

const shots = () => ({ wide: camera.perspective(), close: camera.perspective() })
const cuts = (
  view: SequenceView,
  s: ReturnType<typeof shots>,
  rest: Partial<CameraCutTrack> = {},
) => ({
  kind: 'cameraCut' as const,
  view,
  sections: [
    { start: 2, end: 4, camera: s.close },
    { start: 0, end: 2, camera: s.wide },
  ],
  ...rest,
})

test('the view looks through the shot under the head, its own camera after the shots', () => {
  const own = camera.perspective(),
    view = { camera: own },
    s = shots()
  const sequence = sequenceOf(6, [cuts(view, s)])
  sequence.seek(1)
  assert.equal(view.camera, s.wide)
  sequence.seek(2)
  assert.equal(view.camera, s.close, 'a shot ends where the next starts')
  sequence.seek(5)
  assert.equal(view.camera, own, 'between shots, the view own camera')
  sequence.seek(3)
  assert.equal(view.camera, s.close)
  sequence.stop()
  assert.equal(view.camera, own, 'given back at the stop')
})

test('a view that changed camera meanwhile keeps it; a kept track leaves the last shot on', () => {
  const own = camera.perspective(),
    view = { camera: own },
    s = shots()
  const sequence = sequenceOf(6, [cuts(view, s)])
  sequence.seek(1)
  const page = camera.perspective()
  view.camera = page
  sequence.seek(5)
  assert.equal(view.camera, page, 'a camera the page set is not taken over by the give back')
  const kept = { camera: own }
  const keeping = sequenceOf(4, [cuts(kept, s, { completion: 'keep' })])
  keeping.play()
  keeping.update(5)
  assert.equal(kept.camera, s.close, 'the last frame of the sequence keeps its shot on')
  assert.throws(
    () => sequenceOf(4, [cuts(view, s, { sections: [{ start: 0, end: 1 } as never] })]),
    {
      code: 'INVALID_SEQUENCE',
    },
  )
})
