// THE GPU ERRORS A TEST DID NOT ASK FOR. Every validation or out-of-memory error a test's device
// raises is filed here: the kit's device refusing a call by WebGPU's rules (`fakeDevice/validation.ts`,
// `fakeDevice/scopeRules.ts`), and a proof's real device raising one nothing captured or one an error
// scope of the engine popped (`device/onDawn.ts`). Each fails the test it was raised in, by name,
// once that test ends. The engine catching an error in a scope and saying it on its warning channel
// (`visibility-render-failed`) so no longer hides it behind what it breaks. A test that provokes a
// refusal on purpose says so: `assertRefused` around the call, `expectGpuErrors` for one the engine
// takes in. The kit's injected failures are asked by the test itself (`FakeDeviceOptions.refuse`,
// `raise`) and are not filed.
import assert from 'node:assert/strict'
import { afterEach } from 'node:test'
import { underNodeTest } from '../../bench/core/entryPoint.ts'

/** Whether this process runs tests: only then is an error filed, and a test failed for it. */
const watching = underNodeTest()
/** The errors raised since the running test began, and the refusals it said it provokes. */
const raised: string[] = []
const expected: { pattern: RegExp; met: boolean }[] = []

const messageOf = (error: unknown) =>
  error instanceof Error
    ? error.message
    : String((error as { message?: unknown })?.message ?? error)

/** Files a validation or out-of-memory error a test's device raised. */
export function gpuErrorRaised(error: unknown) {
  if (watching) raised.push(messageOf(error))
}

/** `check`'s answer; what it throws, a refusal of the device's rules, is filed, then thrown as it was. */
export function refusedBy<T>(check: () => T): T {
  try {
    return check()
  } catch (error) {
    gpuErrorRaised(error)
    throw error
  }
}

/** `owner` with each of its methods refusing through `refusedBy`: a scope of rules a pass checks. */
export function filingRefusals<T extends object>(owner: T): T {
  const methods = owner as Record<string, unknown>
  for (const [name, method] of Object.entries(methods))
    if (typeof method === 'function')
      methods[name] = (...args: unknown[]) => refusedBy(() => method(...args))
  return owner
}

/** Files every validation or out-of-memory error `device` raises from now on: one nothing captured, and
 *  one an error scope caught, as the scope is popped (`popErrorScope` answers it unchanged). */
export function fileDeviceErrors(device: GPUDevice) {
  device.addEventListener('uncapturederror', (event) => gpuErrorRaised(event.error))
  const pop = device.popErrorScope.bind(device)
  device.popErrorScope = async () => {
    const error = await pop()
    if (error) gpuErrorRaised(error)
    return error
  }
}

/** The running test provokes, on purpose, refusals that `patterns` match, which the engine takes in:
 *  each must be raised before the test ends, and no other may. */
export function expectGpuErrors(...patterns: RegExp[]) {
  for (const pattern of patterns) expected.push({ pattern, met: false })
}

/** `provoke` refused by the device's rules as `pattern` says, on purpose: it throws the refusal, which
 *  is the test's own and not filed against it. */
export function assertRefused(provoke: () => unknown, pattern: RegExp, message?: string) {
  const from = raised.length
  assert.throws(provoke, pattern, message)
  assert.ok(raised.length > from, `${message ?? String(pattern)}: no rule of the device refused it`)
  raised.length = from
}

/** What the test that ended raised and did not say it provokes, and what it said and did not raise;
 *  both emptied for the next test. */
function unasked() {
  const left = raised.filter((message) => {
    const said = expected.find(({ pattern }) => pattern.test(message))
    if (said) said.met = true
    return !said
  })
  const unmet = expected.filter(({ met }) => !met).map(({ pattern }) => String(pattern))
  raised.length = 0
  expected.length = 0
  return { left, unmet }
}

if (watching)
  afterEach((t) => {
    const { left, unmet } = unasked()
    if (left.length)
      throw new Error(
        `${t.name}: its device refused what it did not ask for:\n  ${left.join('\n  ')}`,
      )
    if (unmet.length)
      throw new Error(
        `${t.name}: a refusal it says it provokes was not raised: ${unmet.join(', ')}`,
      )
  })
