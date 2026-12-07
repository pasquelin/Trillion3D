//! The blocks a file stores (#51), kept by the chains whose levels they read back exactly: checked
//! once per image and layout, whatever chains read the image.
use crate::plugins::image::SourceBlocks;
use crate::texture::blocks::quality::reads_back_exactly;
use crate::texture::blocks::{BlockFormat, Layout};
use crate::texture::preview_level_size;
use std::borrow::Cow;
use std::sync::OnceLock;

/// The layouts whose stored family's codec a file may store: BC7, BC5, BC4.
const LAYOUTS: [Layout; 3] = [Layout::Rgba, Layout::TwoChannel, Layout::OneChannel];

/// A file's blocks, borrowed from the bake, and for each layout that may keep them which of its
/// levels read back as the image's.
pub(crate) struct StoredBlocks<'a> {
    blocks: Option<&'a SourceBlocks>,
    exact: [OnceLock<Vec<bool>>; 3],
}

impl<'a> StoredBlocks<'a> {
    pub fn new(blocks: Option<&'a SourceBlocks>) -> Self {
        Self {
            blocks,
            exact: Default::default(),
        }
    }

    /// The file's blocks for each of `own` — the image's own levels, level 0 then the levels its
    /// file stores, which every chain borrows as they are (`reduce::chain`) —, `Some` where they are
    /// in the stored family's codec of `layout` and read back as the level exactly
    /// (`reads_back_exactly`); empty when the file stores none in that codec.
    pub fn kept(
        &self,
        layout: Layout,
        own: &[&[u8]],
        size: (u32, u32),
        _from: usize,
    ) -> Vec<Option<&'a [u8]>> {
        let file = BlockFormat::STORED.file_name(layout);
        let (Some(slot), Some(blocks)) = (
            LAYOUTS.iter().position(|&each| each == layout),
            self.blocks.filter(|blocks| blocks.codec.name() == file),
        ) else {
            return Vec::new();
        };
        let exact = self.exact[slot].get_or_init(|| {
            let sizes = (0u32..).map(|level| preview_level_size(size.0, size.1, level));
            blocks
                .levels
                .iter()
                .zip(own)
                .zip(sizes)
                .map(|((stored, pixels), size)| reads_back_exactly(stored, pixels, size, layout))
                .collect()
        });
        blocks
            .levels
            .iter()
            .zip(exact)
            .map(|(stored, &exact)| exact.then_some(stored.as_slice()))
            .collect()
    }
}

impl super::Source<'_> {
    /// The file's own blocks for each level of the stored family's codec of `layout`, level 0
    /// first, `Some` where they read back as the level (`StoredBlocks::kept`); empty for a file
    /// that stores none, and for an image whose chain reduces from 16-bit samples.
    pub fn kept_blocks(&self, layout: Layout) -> Vec<Option<&[u8]>> {
        if self.wide.is_some() {
            return Vec::new();
        }
        let own: Vec<&[u8]> = std::iter::once(&**self.decoded.as_raw())
            .chain(self.stored.iter().map(Vec::as_slice))
            .collect();
        self.blocks.kept(layout, &own, self.size, 0)
    }

    /// The fingerprint a chain of the stored family alone starts its key from (`single.rs`): the
    /// image's, `-stored-blocks` after it when the chain keeps the file's own blocks, so that it
    /// reads no level file an encode of the same source wrote (#51).
    pub fn chain_seed(&self, kept: bool) -> Cow<'_, str> {
        if kept {
            Cow::Owned(format!("{}-stored-blocks", self.sha256))
        } else {
            Cow::Borrowed(self.sha256)
        }
    }
}
