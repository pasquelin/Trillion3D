// Two views of a session share its lights and its air: an atmosphere added while both are drawn
// shows in neither until its programs landed, then in both in the same turn, the lights seen through
// it from that turn on and never told otherwise by the other view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSceneAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import { programsHeld } from '../../modules/sky/session/kit.fixture.ts'
import { addSide, onGrid, tick } from '../restGrid.fixture.ts'
import { MEMBERS, SUN, gridScene } from '../restGridScenes.fixture.ts'

test('an atmosphere added under two views: the lights they share are seen through it once its programs landed, told once', async () => {
  await onGrid(gridScene([MEMBERS.floor(), MEMBERS.caster()]), { lights: [SUN] }, async (grid) => {
    await addSide(grid)
    const { rt } = grid,
      { store } = rt.lights
    for (let i = 0; i < 4; i++) await tick(grid)
    const { hold, land } = programsHeld(
      { gpu: { device: rt.gpu.device } } as never,
      /^Trillion3D (air |sky$|opaque haze$)/,
    )
    /** The turns whose images moved what lights the whole scene. */
    const moves = async (turns: number) => {
      const moved: number[] = []
      for (let i = 0; i < turns; i++) {
        const before = store.sceneWideEpoch,
          eye = grid.camera.position
        eye.x += 0.01
        grid.camera.updateMatrixWorld()
        const drawn = new Set((await tick(grid)).map(({ role }) => role))
        assert.equal(drawn.size, 2, 'both views drawn')
        if (store.sceneWideEpoch !== before) moved.push(i)
      }
      return moved
    }
    try {
      hold()
      store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
      const waiting = await moves(4)
      assert.ok(!rt.gpu.atmosphere?.ready, 'its programs compile')
      assert.ok(waiting.length <= 1, `the lights told at turns ${waiting}`)
    } finally {
      land()
    }
    const landed = await moves(6)
    assert.equal(rt.gpu.atmosphere?.ready, true)
    assert.equal(landed.length, 1, `the lights told at turns ${landed}`)
  })
})
