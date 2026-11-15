//! The compiler's allocator in the page (WebAssembly): the system's, which on an allocation it
//! cannot give writes the compiler's own event before the runtime aborts, one fixed JSON line of
//! its error stream the host reads (`packages/sdk-browser/src/compiler/wasmLimits.ts`,
//! `MEMORY_REFUSED_EVENT`):
//!
//! `{"event":"memoryRefused","job":"","asked":<bytes>,"align":<bytes>,"reached":<bytes>}`
//!
//! the bytes the allocation asked, the alignment it asked them at — past 16 the system's
//! allocator takes another path, which asks more — and the bytes the memory had reached when it
//! was refused, read here where they are known, so the host tells a budget spent from a browser
//! that refused to grow the memory within its end. The line is made on the stack: an allocation
//! refused allocates nothing.
use std::alloc::{GlobalAlloc, Layout, System};
use std::io::Write;

/// The system's allocator, a refusal told on the error stream (`refused`).
pub(crate) struct Reporting;

unsafe impl GlobalAlloc for Reporting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        told(System.alloc(layout), layout.size(), layout.align())
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        told(System.alloc_zeroed(layout), layout.size(), layout.align())
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        System.dealloc(ptr, layout)
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        told(
            System.realloc(ptr, layout, new_size),
            new_size,
            layout.align(),
        )
    }
}

/// `made` as it is, its refusal told first where it is null: the bytes asked, at `align`.
fn told(made: *mut u8, asked: usize, align: usize) -> *mut u8 {
    if made.is_null() {
        // In 64 bits: a memory grown to its whole 4 GiB holds 2^32 bytes, past a 32-bit word.
        let reached = core::arch::wasm32::memory_size::<0>() as u64 * 65536;
        refused(asked as u64, align as u64, reached)
    }
    made
}

/// Writes the refusal's line (`asked`, `align`, `reached`) to the error stream, from a buffer on
/// the stack: 94 bytes at most, each number of ten digits at most.
fn refused(asked: u64, align: u64, reached: u64) {
    let mut line = [0u8; 96];
    let mut at = 0;
    let parts = [
        (
            "{\"event\":\"memoryRefused\",\"job\":\"\",\"asked\":",
            asked,
        ),
        (",\"align\":", align),
        (",\"reached\":", reached),
    ];
    for (word, number) in parts {
        for &byte in word.as_bytes() {
            line[at] = byte;
            at += 1;
        }
        at = digits(&mut line, at, number);
    }
    for &byte in b"}\n" {
        line[at] = byte;
        at += 1;
    }
    let _ = std::io::stderr().write_all(&line[..at]);
}

/// Writes `number` in decimal into `line` from `at`; where its digits end.
fn digits(line: &mut [u8], at: usize, number: u64) -> usize {
    let mut reversed = [0u8; 20];
    let (mut count, mut left) = (0, number);
    loop {
        reversed[count] = b'0' + (left % 10) as u8;
        count += 1;
        left /= 10;
        if left == 0 {
            break;
        }
    }
    for k in 0..count {
        line[at + k] = reversed[count - 1 - k];
    }
    at + count
}
