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
//! that refused to grow the memory within its end. The line is made apart from the allocator
//! (`line`), on any target, so a test reads it where the allocator does not run.

#[cfg(target_arch = "wasm32")]
pub(crate) use page::Reporting;

/// The longest line, in bytes: its words, 64, and three numbers of ten digits at most — a 32-bit
/// allocation, its alignment, and the 2^32 bytes of a memory grown to its whole 4 GiB —, 94.
const LINE_BYTES: usize = 96;

/// The allocator itself, which only the compiler built for WebAssembly runs.
#[cfg(target_arch = "wasm32")]
mod page {
    use std::alloc::{GlobalAlloc, Layout, System};
    use std::io::Write;

    /// The system's allocator, a refusal told on the error stream (`told`).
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

    /// `made` as it is, its refusal's line (`super::line`) written first to the error stream where
    /// it is null: the bytes asked, at `align`, in the pages the memory holds — 32-bit words all,
    /// as this module's are.
    fn told(made: *mut u8, asked: usize, align: usize) -> *mut u8 {
        if made.is_null() {
            let pages = core::arch::wasm32::memory_size::<0>();
            let (line, length) = super::line(asked as u32, align as u32, pages as u32);
            let _ = std::io::stderr().write_all(&line[..length]);
        }
        made
    }
}

/// The refusal's line of an allocation of `asked` bytes at `align`, refused in a memory of `pages`
/// pages of 64 KiB, and its length: made on the stack, as an allocation refused allocates nothing.
/// The bytes the memory reached are counted in 64 bits: a memory grown to its whole 4 GiB holds
/// 2^32, past a 32-bit word.
fn line(asked: u32, align: u32, pages: u32) -> ([u8; LINE_BYTES], usize) {
    let (asked, align) = (u64::from(asked), u64::from(align));
    let reached = u64::from(pages) * 65536;
    let mut line = [0u8; LINE_BYTES];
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
    (line, at)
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

#[cfg(test)]
mod tests {
    use super::*;

    /// The text of the line an allocation of `asked` bytes at `align` refused in `pages` makes.
    fn text(asked: u32, align: u32, pages: u32) -> String {
        let (bytes, length) = line(asked, align, pages);
        String::from_utf8_lossy(&bytes[..length]).into_owned()
    }

    #[test]
    fn a_memory_grown_to_its_whole_4_gib_reached_2_pow_32_bytes() {
        let said = text(4096, 8, 65536);
        assert!(said.ends_with(",\"reached\":4294967296}\n"), "{said}");
    }

    #[test]
    fn three_numbers_of_ten_digits_fit_the_line() {
        let longest = text(u32::MAX, 1 << 31, 65536);
        assert_eq!(longest.len(), 94);
        let event: serde_json::Value = serde_json::from_str(&longest).expect("one JSON line");
        assert_eq!(event["event"], "memoryRefused");
        let keys = ["asked", "align", "reached"];
        let numbers = keys.map(|key| event[key].as_u64());
        let expected = [Some(4294967295), Some(2147483648), Some(4294967296)];
        assert_eq!(numbers, expected);
    }
}
