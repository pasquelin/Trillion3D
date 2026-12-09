import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import { quadBackend } from '../backend/testScenes.fixture.ts'

/** The quad backend on a mock GPU of the features `features`, its diagnostics at `detail` handed
 *  into `events`. */
export function diagnosedQuad(detail: 'trace' | 'summary', features: GPUFeatureName[] = []) {
  installGpuGlobals()
  const events: EngineDiagnostic[] = []
  const { device } = fakeDevice({ ...BACKEND, features })
  const { fixture, backend } = quadBackend(device, {
    diagnosticDetail: detail as never,
    onDiagnostic: (event) => events.push(event),
  })
  return { events, fixture, backend }
}
