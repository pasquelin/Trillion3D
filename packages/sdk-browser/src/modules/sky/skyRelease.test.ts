// The sky module's stop answers whether the session held anything of the sky (`releaseSky`): a word
// taken away before it gave back what it held, so the stop finds nothing and asks no image again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, SCENE, word } from '../../frame/render/skyFollow.fixture.ts'
import { applySkyToRuntime } from './frame/encodeCloudsSky.ts'
import { releaseSky } from './life.ts'

/** A runtime with its main view and no other, over a device of no resource. */
function session() {
  const rt = runtime({})
  Object.assign(rt, { views: { main: { gpu: {} }, active: undefined, persistent: [] } })
  Object.assign(rt.gpu, { device: {} })
  return rt
}

test('the stop holds nothing where the word was taken away; it held the sky where one is followed', () => {
  const rt = session()
  applySkyToRuntime(rt, word({ skyLight: true, clouds: false }), SCENE)
  applySkyToRuntime(rt, undefined, SCENE)
  assert.equal(releaseSky(rt), false, 'the word taken away gave it all back')
  const other = session()
  applySkyToRuntime(other, word({ skyLight: true, clouds: false }), SCENE)
  assert.equal(releaseSky(other), true, 'a word followed held its sources')
})
