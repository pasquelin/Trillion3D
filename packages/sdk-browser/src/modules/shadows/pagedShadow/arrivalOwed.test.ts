// An arrival of finer clusters still owed to the maps (`FinerList.owed`) holds a still view awake. Once
// nothing casts, no plan tells it: it is owed no more, or the view would be drawn again for ever.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../../frame/backend/twoPlaces.fixture.ts'
import { shadowsUnsettled } from '../../../frame/backend/state/lights.ts'
import { turn } from '../../../frame/slots/passSlot.fixture.ts'
import { SUN } from '../../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { SceneLightStore } from '../../../../../sdk-core/src/scene/light/store.ts'
import { markCasting, SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import { shadowed, type Session } from '../shadowedWorld.fixture.ts'
import { levelThree } from '../shadowsSetMove.fixture.ts'

const ENDS: Record<string, (session: Session) => void> = {
  'its light casts no more': ({ rt }) => {
    const lights = rt.context.sceneLights as SceneLightStore
    lights.add({ ...SUN, id: 'moon', castsShadow: false })
    lights.remove('sun')
  },
  'the shadows are off': ({ rt }) => void Object.assign(rt.context, { shadowQuality: 0 }),
  'its objects cast no more': ({ rt }) =>
    rt.layout.selectionRoots.forEach((root, rank) => markCasting(root, SHADOWLESS_ROOT, rank)),
}

for (const [name, end] of Object.entries(ENDS))
  test(`an arrival owed as ${name} is owed no more`, async (t) => {
    const { session } = await levelThree(t),
      { lights } = session.rt
    lights.finer.owed = true
    end(session)
    session.backend.render(cameraAt(0.2, 5))
    await turn()
    assert.equal(shadowed(session), false, 'nothing casts')
    assert.equal(lights.finer.owed, false)
    assert.equal(shadowsUnsettled(lights), false, 'a still view rests')
  })
