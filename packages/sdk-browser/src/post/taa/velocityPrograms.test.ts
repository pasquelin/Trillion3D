// The velocity stage's program of a list of offsets (`askVelocityProgram`) is held by that list:
// asked image after image while the session names the list, it is made once, whatever the
// collector ran between — a program made again holds the image on its compile —; a list the session
// was given since makes its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { gcOf } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { NO_WPO, type WpoSet } from '../../materials/graph/wpoProgram.ts'
import { askVelocityProgram } from './velocity.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('the velocity program of the offsets a session names is made once across collections; another list makes its own', async () => {
  const { device } = fakeDevice()
  let modules = 0
  const make = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) => (modules++, make(descriptor))
  const named: WpoSet = { ...NO_WPO, programs: [] }
  void askVelocityProgram(device, false, named)
  assert.equal(modules, 1)
  const gc = gcOf()
  for (let turn = 0; turn < 3; turn++) {
    await turns(1)
    gc()
  }
  void askVelocityProgram(device, false, named)
  assert.equal(modules, 1, 'the list the session names holds its program')
  void askVelocityProgram(device, false, { ...NO_WPO, programs: [] })
  assert.equal(modules, 2, 'another list, another program')
})
