//! The fixed-size little-endian records the world roots are written in (docs/FORMAT.md, World
//! HLOD): a reader views each record at its rank on the bytes, as it views a page in its bundle —
//! never one string of the whole world, which a JavaScript engine refuses past 512 MiB. The cook
//! writes them straight from its world, never through a document of it: a cell's
//! (`cell_records.rs`), the index's and the table's (`cell_index.rs`).
//!
//! Every variable list (a bundle's dependencies, a group's children and outputs, a cell's objects, a
//! world actor's id) lies in a `u32` pool after the records, a record naming its first word and its
//! length.
use super::*;
use crate::manifest_binary::format::Column;
use trillion3d_page_codec::facts::PageFacts;

pub(crate) const TABLE_MAGIC: &[u8; 4] = b"WRTB";

pub(crate) fn invalid(what: &str) -> CompilerError {
    CompilerError::new("INVALID_WORLD_ROOTS", format!("world roots: {what}"))
}

/// `n` as one `u32` word: `u32::MAX` is none's, so `n` stays under it.
pub(crate) fn index(n: usize) -> Result<u32> {
    u32::try_from(n)
        .ok()
        .filter(|&w| w != u32::MAX)
        .ok_or_else(|| invalid(&format!("{n} is not a 32-bit index")))
}

/// `n` as one `u32` word, `u32::MAX` for none.
pub(super) fn nullable(n: Option<usize>) -> Result<u32> {
    n.map_or(Ok(u32::MAX), index)
}

/// A float as the records hold it: a value that is not finite is NaN, as an absent one.
fn finite(value: f64) -> f64 {
    if value.is_finite() {
        value
    } else {
        f64::NAN
    }
}

/// A record file being written: its words, in the one little-endian column writer, then its pool.
#[derive(Default)]
pub(super) struct Records {
    pub(crate) out: Column,
    pub(super) pool: Vec<u32>,
}
impl Records {
    pub(super) fn word(&mut self, value: u32) {
        self.out.u32(value);
    }
    /// `value`, NaN when it is not finite.
    pub(super) fn float(&mut self, value: f64) {
        self.out.f64(finite(value));
    }
    /// `values`, or as many NaN for none.
    pub(crate) fn floats<const N: usize>(&mut self, values: Option<&[f64; N]>) {
        for at in 0..N {
            self.float(values.map_or(f64::NAN, |v| v[at]));
        }
    }
    /// `values` in the pool: its first word and its length.
    pub(super) fn pooled<'a>(
        &mut self,
        values: impl ExactSizeIterator<Item = &'a usize>,
    ) -> Result<()> {
        let (first, count) = (self.pool.len() as u32, values.len() as u32);
        for &value in values {
            self.pool.push(index(value)?);
        }
        self.word(first);
        self.word(count);
        Ok(())
    }
    /// `value`'s UTF-8 bytes in the pool, four a word in their order, the last word's unused bytes
    /// zeros: its first word and its length in bytes.
    pub(super) fn text(&mut self, value: &str) -> Result<()> {
        let first = self.pool.len() as u32;
        for chunk in value.as_bytes().chunks(4) {
            let mut word = [0u8; 4];
            word[..chunk.len()].copy_from_slice(chunk);
            self.pool.push(u32::from_le_bytes(word));
        }
        self.word(first);
        self.word(index(value.len())?);
        Ok(())
    }
    /// The pool's length written at byte `at`, then the pool after the records.
    pub(crate) fn end(mut self, at: usize) -> Vec<u8> {
        let words = (self.pool.len() as u32).to_le_bytes();
        self.out.bytes[at..at + 4].copy_from_slice(&words);
        for value in std::mem::take(&mut self.pool) {
            self.word(value);
        }
        self.out.bytes
    }
}

/// What a page's geometry descriptor says of it, as a primitive page's `geometry` does
/// (`compiler/pages/record.rs`, `geometry_record`), without its address — the cell names it by its
/// bundle and offset on disk —: seven words, the first its length on disk (`bytes`), the last two
/// the bytes it takes in the pool once installed and where it lies in its streaming page's place
/// there (`resident`).
pub(super) fn page_facts(
    r: &mut Records,
    page: &PageFacts,
    (bytes, resident): (usize, usize),
) -> Result<()> {
    for value in [
        bytes,
        page.vertex_count,
        page.index_count,
        page.flags as usize,
        page.decoded_bytes,
        page.resident_bytes,
        resident,
    ] {
        r.word(index(value)?);
    }
    Ok(())
}
