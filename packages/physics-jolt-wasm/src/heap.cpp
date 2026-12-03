// What the module's heap holds: a diagnostic, never read by the engine, for a test to prove that
// what a command makes its undoing frees (`vehicleHeap.test.ts`). Built into the web modules alone:
// the native bench's allocator is its system's.
#include <malloc.h>

#include <cstdint>

extern "C" {

/// The bytes the heap's allocator hands out now, the chunks of every block not yet freed.
uint32_t jolt_heap_bytes() { return uint32_t(mallinfo().uordblks); }

}  // extern "C"
