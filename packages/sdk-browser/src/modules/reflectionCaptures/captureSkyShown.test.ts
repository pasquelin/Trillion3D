// The reflection captures hold no sky of a sky not shown yet (`skyShown`): the distance past which
// a capture holds the sky is the sky light's only once it landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { heldReflectionCaptures } from '../../frame/render/reflectionCaptureState.ts'
import { readyLight } from '../../frame/render/skyFollow.fixture.ts'
import { landSky } from '../sky/kit.fixture.ts'
import { reflectionCapturesSubmitted } from './encodeReflectionCapture.ts'

test("a capture holds the sky past the sky light's distance only once the sky is shown", () => {
  const { rt } = readyLight()
  const device = {} as GPUDevice
  noteFirstImage(device)
  Object.assign(rt.gpu, { device })
  const store = { count: 1, revision: 0, recaptures: 0, values: [] }
  Object.assign(rt.context, { sceneReflectionCapture: store })
  const told: (number | undefined)[] = []
  const captures = {
    due: ({ skyDistance }: { skyDistance?: number }) => void told.push(skyDistance),
  }
  heldReflectionCaptures.set(rt, captures as never)
  reflectionCapturesSubmitted(rt)
  landSky(rt)
  reflectionCapturesSubmitted(rt)
  assert.equal(told.length, 2)
  assert.equal(told[0], undefined, 'no sky while hidden')
  assert.equal(typeof told[1], 'number', "the sky light's distance once shown")
})
