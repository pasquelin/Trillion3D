// Shared program sets and the pass maker of the mask hold tests.
import type { SceneMaskPrograms } from './sceneMaskPrograms.ts'

/** Whether a kernel (or a stage) that compiles off the frame has finished: the tests' hold reads its kernels so. */
export const isReady = <K extends { readonly ready: boolean }>(kernel: K) => kernel.ready

export const old = [{ key: 'old' }] as unknown as SceneMaskPrograms
export const next = [{ key: 'next' }] as unknown as SceneMaskPrograms

const makers = new WeakMap<
  object,
  (programs: SceneMaskPrograms) => { ready: boolean; programs: SceneMaskPrograms }
>()

/** A pass whose kernels over `next` are ready once `done.next` is set: one maker for a `done`, as a pass has one maker (a maker that changes is a replaced device, which forgets the kernels of the old one). */
export const pass = (done: { next: boolean }) => {
  const maker = (programs: SceneMaskPrograms) => ({
    get ready() {
      return programs !== next || done.next
    },
    programs,
  })
  return makers.get(done) ?? (makers.set(done, maker), maker)
}

export const newest = [{ key: 'newest' }] as unknown as SceneMaskPrograms
