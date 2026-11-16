import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../session/host/families.ts'
import { prepareDeformationGeometry } from './prepare.ts'
import { preparationState } from './deformationSession.fixture.ts'

/** A WebGPU session's prepare state, over `pages` and `roots`, with no copy, opened by no world:
 *  it deforms. */
const session = (pages: object[], roots: object[] = []) => preparationState({}, pages, roots)

test('a session that deforms nothing loads no deformation code; one whose page deforms does', async () => {
  const { device } = fakeDevice()
  const still = session([{ attributes: G.triangleAttributes() }])
  await prepareDeformationGeometry(still as never, device)
  await families.deformation.settled()
  assert.deepEqual([still.vis.deformationCode, families.deformation.arrived], [undefined, false])
  assert.ok(still.vis.concatPos, 'its vertices are pooled all the same')
  const page = {
    attributes: G.triangleAttributes(),
    drawSource: { node: { morphTargetInfluences: [0] }, dynamic: false },
  }
  const skinned = session([page], [{ pages: [page], world: {} }])
  await prepareDeformationGeometry(skinned as never, device)
  assert.equal(skinned.vis.deformationCode, families.deformation.get(), 'awaited at prepare')
})
