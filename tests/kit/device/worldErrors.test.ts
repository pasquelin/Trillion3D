// The world devices' listener hooks the page's WebGPU once a process: a family proof draws every case
// in one process, and each case asks for it again (`runtimeFamilyPage.ts`); what each case's devices make
// fills that case's lists alone, a device the engine kept from the case before (`DEVICE_REST_MS`) too.
// Mutant, red: the sink taken at the grant (`const sink = current!`): the kept device fills the first case's lists.
// An error a case's work raises after its world closed, on a device the engine keeps, is that case's: the next case listens once the
// kept devices finished the work submitted to them and the errors that work raised, each dispatched in a task of its own, came (#1606).
// Mutants, each red: the sink changed at once, or as the work is done before its error's task (the error the next case's); a device
// whose wait refuses left uncaught (the case never listens).
import test from 'node:test'
import assert from 'node:assert/strict'
import { lateErrorsIn, listenToWorldDevices } from './worldErrors.ts'

test('every case listens through one hook, what each device makes and raises filling the case listening then', async () => {
  // An error the device raises in a task of its own as it finishes the work submitted to it; a wait it refuses.
  const late: string[] = []
  let refuse = false
  const device = () => ({
    addEventListener(_: string, raise: (event: { error: { message: string } }) => void) {
      this.queue.onSubmittedWorkDone = async () => {
        for (const message of late.splice(0)) setTimeout(() => raise({ error: { message } }), 0)
        if (refuse) throw new Error('refused')
      }
    },
    queue: { onSubmittedWorkDone: async () => {} },
    lost: new Promise(() => {}),
    createBuffer: (descriptor: GPUBufferDescriptor) => ({ label: descriptor.label }),
    createTexture: (descriptor: GPUTextureDescriptor) => ({ label: descriptor.label }),
  })
  const gpu = {
    requestAdapter: async () => ({ requestDevice: async () => device() }),
  }
  Object.defineProperty(globalThis.navigator, 'gpu', { value: gpu, configurable: true })
  try {
    const cases = []
    let made: GPUDevice | undefined
    for (let caseIndex = 0; caseIndex < 3; caseIndex++) {
      const listened = await listenToWorldDevices()
      made = await (await navigator.gpu.requestAdapter())!.requestDevice()
      made.createBuffer({ label: `buffer ${caseIndex}`, size: 4, usage: 0 })
      cases.push(listened)
    }
    // The engine's device rests past its world and the next case's world draws on it: no grant.
    const kept = await listenToWorldDevices()
    made!.createTexture({ label: 'kept', size: [1], format: 'rgba8unorm', usage: 0 })
    cases.forEach(({ made }, caseIndex) =>
      assert.deepEqual([...made.keys()], [`buffer ${caseIndex}`]),
    )
    assert.deepEqual([...cases[2].textures.keys()], [], 'nothing of the case after it')
    assert.deepEqual([...kept.textures.keys()], ['kept'], 'the kept device fills the case now')
    const answers = made!.queue.onSubmittedWorkDone
    // The kept case's world closed, its work raises an error as the device finishes it: the case after it listens then.
    late.push('late')
    const after = await listenToWorldDevices()
    assert.deepEqual(
      [kept.errors, after.errors],
      [['late'], []],
      'the late error is the kept case’s',
    )
    // A device that answers neither its work nor its loss: the run's own failure still comes out.
    made!.queue.onSubmittedWorkDone = () => new Promise(() => {})
    assert.equal(
      await Promise.race([
        lateErrorsIn(20).then(() => 'out'),
        new Promise((late) => setTimeout(late, 2000, 'held')),
      ]),
      'out',
    )
    made!.queue.onSubmittedWorkDone = answers
    // Raised as its own run ends (`runOnDawn`), the error is there for its checks.
    late.push('own')
    await lateErrorsIn()
    assert.deepEqual(after.errors, ['own'])
    refuse = true
    const refused = await listenToWorldDevices()
    assert.deepEqual(refused.errors, [], 'a device whose wait refuses holds no case')
  } finally {
    Reflect.deleteProperty(globalThis.navigator, 'gpu')
  }
})
