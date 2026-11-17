/**
 * Within the limits of the memory the compiler's module imports (`memoryLimits`,
 * `../wasm/wasmMemory.ts`), the memory a compilation is given (`jobMemory`), and why a run stopped
 * for want of it (`wantOfMemory`).
 */
import { MAX_WASM_RAM_BUDGET_MB } from '../../../sdk-core/src/contracts/compilerAbi.ts'
import { alignUp } from '../../../math/src/scalar/integers.ts'
import { MIB } from '../../../math/src/constants.ts'
import { PAGE_BYTES, type MemoryPages } from '../wasm/wasmMemory.ts'

/** Pages in a megabyte. */
const MB_PAGES = MIB / PAGE_BYTES

/**
 * The pages the memory made for a compilation starts and ends at: the module's start, and an end
 * that follows the job's budget (`ramBudgetMb`, what the compiler may use) — the module's maximum
 * less what the job leaves unused of the most a job may be given (`MAX_WASM_RAM_BUDGET_MB`), so
 * the room no budget counts, the module's data and its threads' stacks, stays as the module was
 * built with it. An imported memory may end below the maximum the module declares: the limits of
 * an import match when the memory given starts at least at its minimum and ends at most at its
 * maximum. Lowering the end frees none of the address space a browser reserves for a memory; it
 * holds the run to its budget.
 */
export function jobMemory(limits: MemoryPages, ramBudgetMb: number): MemoryPages {
  const unused = Math.floor(Math.max(0, MAX_WASM_RAM_BUDGET_MB - ramBudgetMb) * MB_PAGES)
  return { initial: limits.initial, maximum: Math.max(limits.initial, limits.maximum - unused) }
}

/** The megabytes of `pages`. */
export const megabytesOf = (pages: number) => pages / MB_PAGES

/** The event the compiler's own allocator writes in the page as an allocation is refused, before
 *  its runtime aborts (`packages/asset-compiler-rust/src/cli/refusal.rs`), one fixed JSON line: the
 *  bytes asked (`asked`), the alignment they were asked at (`align`) and the bytes its memory had
 *  reached then (`reached`). */
export const MEMORY_REFUSED_EVENT = 'memoryRefused'

/** The alignment the system allocator of the compiler's C library gives every chunk, and its
 *  least chunk: 16 bytes each, in 32 bits. */
const CHUNK_ALIGN = 16,
  LEAST_CHUNK = 16

/** What that allocator adds at most, by its source (its `malloc`, `sys_alloc`), to an allocation
 *  that grows the memory: the request rounded to a whole chunk — the chunk's size word and the
 *  rounding to `CHUNK_ALIGN`, 4 + 15 — and the room each growth asks past the chunk, 72: the
 *  segment's foot (the offset that aligns its first chunk, 8, its segment record rounded, 32, a
 *  least chunk, 16) and one alignment, 16. */
const ALLOCATOR_OVERHEAD = 4 + 15 + 72

/** What an allocation at `align` adds at most past its bytes: `ALLOCATOR_OVERHEAD`, and past
 *  `CHUNK_ALIGN`, which the allocator's aligned path serves, the alignment and a least chunk more
 *  (its request grows by both less a size word, which its own rounding gives back). */
const overheadAt = (align: number) =>
  ALLOCATOR_OVERHEAD + (align > CHUNK_ALIGN ? align + LEAST_CHUNK : 0)

/**
 * Why a run that trapped stopped, when it was for want of memory (`refusal`, the compiler's
 * `MEMORY_REFUSED_EVENT`): an allocation whose growth — its bytes and the allocator's overhead at
 * its alignment (`overheadAt`), in whole pages, as the allocator grows the memory — did not fit
 * under the job's end from the bytes the memory had reached is its budget spent, `budget`; one
 * that fit is the browser refusing to grow a memory within its end, `browser`; no refusal told,
 * none. The bytes asked go with it. A refusal that says no alignment — a compiler module built
 * before it wrote one — is counted at the allocator's own (`CHUNK_ALIGN`), and still told.
 */
export function wantOfMemory(
  refusal: { asked?: number; align?: number; reached?: number } | undefined,
  maximum: number,
) {
  const { asked, align = CHUNK_ALIGN, reached } = refusal ?? {}
  if (asked === undefined || reached === undefined) return null
  const grown = alignUp(asked + overheadAt(align), PAGE_BYTES)
  return { asked, by: reached + grown > maximum * PAGE_BYTES ? 'budget' : 'browser' } as const
}
