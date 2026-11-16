// The cube captures hold no sky of a sky not shown yet (`skyShown`): the distance past which
// a capture holds the sky is the sky light's only once it landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { heldCubeCaptures } from '../../frame/render/cubeCaptureState.ts'
import { readyLight } from '../../frame/render/skyFollow.fixture.ts'
import { landSky } from '../sky/kit.fixture.ts'
import { cubeCapturesSubmitted } from './encodeCubeCapture.ts'

test("a capture holds the sky past the sky light's distance only once the sky is shown", () => {
  // The sky given after the session's first image: not shown until it lands.
  const { rt } = readyLight({} as GPUDevice)
  const store = { count: 1, revision: 0, recaptures: 0, values: [] }
  Object.assign(rt.context, { sceneCubeCapture: store })
  const told: (number | undefined)[] = []
  const captures = {
    due: ({ skyDistance }: { skyDistance?: number }) => void told.push(skyDistance),
  }
  heldCubeCaptures.set(rt, captures as never)
  cubeCapturesSubmitted(rt)
  landSky(rt)
  cubeCapturesSubmitted(rt)
  assert.equal(told.length, 2)
  assert.equal(told[0], undefined, 'no sky while hidden')
  assert.equal(typeof told[1], 'number', "the sky light's distance once shown")
})
