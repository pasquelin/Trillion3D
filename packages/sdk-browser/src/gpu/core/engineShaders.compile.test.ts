// Every WGSL text of the engine (`ENGINE_SHADERS`) is one a browser's compiler takes: Dawn's own, on a device with no GPU behind it
// (`nullDevice.ts`). A member read that a struct lacks, two pointers that alias, a type mistaken: refused here, by the program's name, before
// any page meets it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { openNullDevice } from '../../../../../tests/kit/device/nullDevice.ts'
import { validationScope } from './errorScope.ts'
import { ENGINE_SHADERS } from './engineShaders.fixture.ts'

/** How many programs are compiled between two collections: a module holds its whole parsed program until it is collected, and the list's
 *  together take gigabytes. */
const KEPT = 32

test('the compiler of a browser takes every program of the engine, and refuses a wrong one', async () => {
  const device = await openNullDevice()
  const refused = async (label: string, code: string) => {
    const { error } = await validationScope(device, () =>
      device.createShaderModule({ label, code }),
    )
    return error && `${label}: ${error.message}`
  }
  assert.match(
    (await refused('WRONG', 'struct A{x:f32}\nfn f(a:A)->f32{return a.y;}')) ?? '',
    /WRONG: .*y/s,
  )
  setFlagsFromString('--expose-gc')
  const collect = runInNewContext('gc') as () => void
  const refusals: string[] = []
  let compiled = 0
  for (const [name, code] of Object.entries(ENGINE_SHADERS)) {
    const said = await refused(name, code)
    if (said) refusals.push(said)
    if (++compiled % KEPT === 0) collect()
  }
  assert.deepEqual(refusals, [])
  device.destroy()
})
