//! Level 0 of a KTX 2.0 whose `vkFormat` names the codec: its supercompression undone, then
//! its reconstruction to RGBA8 by the shared `image::blocks` base.
//!
//! Nothing is allocated before it has been bounded: the final image against the received
//! ceiling, the decompression buffer against that ceiling and against the length the index
//! announces. A supercompression that would return something other than that length is a
//! refusal, not a half-filled buffer.
use super::format;
use super::header::{self, Surface};
use super::{DATA_TRUNCATED, FORMAT_UNSUPPORTED, TOO_LARGE};
use crate::plugins::image::{surface_budget, RGBA8_PIXEL_BYTES};
use crate::plugins::image::{DecodedImage, SourceBlocks};
use std::borrow::Cow;
use std::io::Read;

/// Level 0's pixels, and when `with_blocks` asks for them its blocks as stored, from one undoing
/// of its supercompression.
pub(super) fn decode(
    surface: &Surface,
    bytes: &[u8],
    max_alloc: u64,
    with_blocks: bool,
) -> std::result::Result<(DecodedImage, Option<SourceBlocks>), &'static str> {
    let layout = format::layout(surface.format).ok_or(FORMAT_UNSUPPORTED)?;
    let (width, height) = (surface.width, surface.height);
    surface_budget(width, height, RGBA8_PIXEL_BYTES, max_alloc, TOO_LARGE)?;
    let needed = layout.level_bytes(width, height);
    let level = plain(surface, bytes, needed, max_alloc)?;
    let image = layout.decode(&level, width, height, DATA_TRUNCATED)?;
    let blocks = with_blocks
        .then(|| blocks(surface, level, needed))
        .flatten();
    Ok((image, blocks))
}

/// Level 0's blocks as stored, `level` its bytes once plain, when its codec is one a pool samples
/// as is (`format::sampled_as_is`); `None` otherwise or where the level does not read whole. A
/// supercompressed level is already owned: it is handed over, not copied, cut to its blocks; a plain one copies its
/// level's bytes alone, and only once they read whole.
fn blocks(surface: &Surface, level: Cow<'_, [u8]>, needed: u64) -> Option<SourceBlocks> {
    let codec = format::sampled_as_is(surface.format)?;
    let needed = usize::try_from(needed).ok()?;
    let level = match level {
        Cow::Borrowed(level) => level.get(..needed)?.to_vec(),
        Cow::Owned(mut level) => {
            // An inflated level longer than its blocks gives back what it held past them.
            level.truncate(needed);
            level.shrink_to_fit();
            (level.len() == needed).then_some(level)?
        }
    };
    Some(SourceBlocks {
        codec,
        levels: vec![level],
    })
}

#[cfg(test)]
thread_local! {
    /// Levels inflated from Zstandard on this thread (`inflations`).
    static INFLATIONS: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
}

/// Levels inflated from Zstandard on this thread so far.
#[cfg(test)]
pub(crate) fn inflations() -> u32 {
    INFLATIONS.with(std::cell::Cell::get)
}

/// The level's bytes once its supercompression is undone. Without supercompression, they are
/// the file's, borrowed as-is; in Zstandard, the index announces the expected length, which
/// bounds both the allocation and the read — a longer stream is truncated at that bound, hence
/// returned too short, hence refused just after.
fn plain<'a>(
    surface: &Surface,
    bytes: &'a [u8],
    needed: u64,
    max_alloc: u64,
) -> std::result::Result<Cow<'a, [u8]>, &'static str> {
    let level = &bytes[surface.level.clone()];
    if surface.supercompression != header::ZSTD {
        return Ok(Cow::Borrowed(level));
    }
    let announced = surface.plain as u64;
    if announced > max_alloc {
        return Err(TOO_LARGE);
    }
    if announced < needed {
        return Err(DATA_TRUNCATED);
    }
    #[cfg(test)]
    INFLATIONS.with(|count| count.set(count.get() + 1));
    let mut decoder = ruzstd::decoding::StreamingDecoder::new(level).map_err(|_| DATA_TRUNCATED)?;
    let mut out = Vec::with_capacity(surface.plain);
    decoder
        .by_ref()
        .take(announced)
        .read_to_end(&mut out)
        .map_err(|_| DATA_TRUNCATED)?;
    if out.len() != surface.plain {
        return Err(DATA_TRUNCATED);
    }
    Ok(Cow::Owned(out))
}

#[cfg(test)]
mod tests {
    // Behaviour: every Zstandard decoder built into the compiler is `ruzstd` 0.9.1 or later —
    // `basisu`'s through `vendor/ruzstd-0.7` —, the first that bounds what one block decodes to.
    #[test]
    fn every_zstandard_decoder_is_the_bounded_one() {
        let lock = include_str!("../../../../Cargo.lock");
        let registry: Vec<(u32, u32, u32)> = lock
            .split("[[package]]")
            .filter(|package| package.contains("name = \"ruzstd\"") && package.contains("source ="))
            .filter_map(|package| package.split("version = \"").nth(1)?.split('"').next())
            .map(|version| {
                let parts: Vec<u32> = version
                    .split('.')
                    .map(|n| n.parse().expect("a ruzstd version's number"))
                    .collect();
                let [major, minor, patch] = parts[..] else {
                    panic!("a ruzstd version of three numbers: {version}")
                };
                (major, minor, patch)
            })
            .collect();
        assert!(!registry.is_empty(), "ruzstd is in the lock");
        assert!(
            registry.iter().all(|&version| version >= (0, 9, 1)),
            "a ruzstd before 0.9.1 is built in: {registry:?}"
        );
    }
}
