import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { heard } from './passSlotRun.fixture.ts'

/** A runtime that keeps the causes it was drawn again for. */
export function heardRuntime() {
  const causes: number[] = []
  return { causes, rt: heard(causes) as unknown as WebgpuPagesRuntime }
}
