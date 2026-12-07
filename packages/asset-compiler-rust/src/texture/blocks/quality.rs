//! The quality gate of a block-compressed chain: every level is read back
//! through the independent decoder and compared with the RGBA8 level it was
//! cut from, on the channels the materials read. A chain passes when its PSNR
//! over every level reaches `GATE_DB`, no texel moves by more than
//! `GATE_MAX_DELTA` on a read channel — a decibel is a mean, a texel is what a
//! pixel shows — and no texel of a masked texture changes side of an alpha
//! cutoff: a flipped texel is a leaf that appears or a hole that closes,
//! whatever the decibels say. A chain that fails is left out of its family — the
//! device decodes the stored BC chain instead, which is kept whatever it measures
//! —, and the report names it with its figures.
//! The blocks alike their neighbours live in `alike`.
use super::super::cut::{keeps, Cut};
use super::{BlockFormat, Layout};
use rayon::prelude::*;
mod alike;
use alike::{encode_alike, sided};

/// Peak signal-to-noise ratio, in decibels over the whole chain, under which a
/// texture is not block-compressed: at 48 dB the root-mean-square error is one
/// level of 255.
pub const GATE_DB: f64 = 48.0;
/// Largest gap a read channel may show on one texel, in levels of 255: three,
/// the bar the maintainer set for a still capture — below what an 8-bit
/// display discriminates — carried to the texel, since filtering only averages
/// texels and a delta the texel does not have, the pixel cannot show. Measured
/// on the captures of the batch, not derived: the light multiplies an albedo.
pub const GATE_MAX_DELTA: u8 = 3;

/// Which channels of a texture its readers sample — the gate measures those.
pub type Channels = [bool; 4];

/// What a chain's read-back measured, level by level, added up.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Measure {
    pub squared: f64,
    pub samples: u64,
    /// Largest channel gap on one texel, in levels of 255.
    pub max_delta: u8,
    /// Texels of a masked texture that changed side of a cutoff.
    pub flips: u64,
}

impl Measure {
    /// Decibels over the samples; infinite when every one came back exact.
    pub fn psnr_db(&self) -> f64 {
        if self.samples == 0 || self.squared == 0.0 {
            return f64::INFINITY;
        }
        10.0 * (255.0f64 * 255.0 * self.samples as f64 / self.squared).log10()
    }
    /// Whether the read-back holds the gate's bars: a chain is kept in its family only then, but
    /// in the stored one, kept whatever it measures.
    pub fn passes(&self) -> bool {
        self.flips == 0 && self.max_delta <= GATE_MAX_DELTA && self.psnr_db() >= GATE_DB
    }
    /// Adds one level: its read-back `decoded` in `layout` against `source`, on `channels` —
    /// `None`, the file's own blocks kept as they read back (`reads_back_exactly`) —; `cutoffs`
    /// are the cuts of the masked materials that read the texture, each keeping a texel at its
    /// alpha times its colour factor's, as the engine does (`keeps`). Runs of texels are measured
    /// in parallel and added up in integers (`Tally`), so the measure is the serial one, bit for
    /// bit.
    pub fn add_level(
        &mut self,
        source: &[u8],
        decoded: Option<&[u8]>,
        (channels, cutoffs): (Channels, &[Cut]),
        layout: Layout,
    ) {
        /// Texels of one parallel run.
        const RUN: usize = 4096;
        debug_assert!(decoded.is_none_or(|decoded| decoded.len() == source.len()));
        let level = source
            .par_chunks(RUN * 4)
            .enumerate()
            .map(|(run, source)| {
                let at = run * RUN * 4;
                let decoded = decoded.map(|decoded| &decoded[at..at + source.len()]);
                Tally::of(source, decoded, (channels, cutoffs), layout)
            })
            .reduce(Tally::default, Tally::merge)
            .measure();
        self.squared += level.squared;
        self.samples += level.samples;
        self.max_delta = self.max_delta.max(level.max_delta);
        self.flips += level.flips;
    }
}

/// What texels `decoded` show against `source`, in integers: the squared gaps on the read
/// channels, their count, the largest one and the texels that changed side of a cutoff. A squared
/// gap is an integer, and so is every sum of them below 2⁵³: tallies merged in any order add up
/// to the serial one.
#[derive(Clone, Copy, Default)]
struct Tally {
    squared: u64,
    samples: u64,
    max_delta: u8,
    flips: u64,
}

impl Tally {
    /// The tally of `decoded` against `source`, RGBA8 texels, on `channels` and across `cutoffs`,
    /// each texel as `layout` shows it (`shown`); `None` reads back the file's own blocks, kept.
    fn of(
        source: &[u8],
        decoded: Option<&[u8]>,
        (channels, cutoffs): (Channels, &[Cut]),
        layout: Layout,
    ) -> Self {
        let mut tally = Self::default();
        let back = decoded.map(|decoded| decoded.as_chunks::<4>().0);
        for (index, source) in source.as_chunks::<4>().0.iter().enumerate() {
            let s = shown(*source, layout);
            let d = back.map_or_else(|| kept(s, layout), |back| back[index]);
            for channel in (0..4).filter(|&c| channels[c]) {
                let gap = s[channel].abs_diff(d[channel]);
                tally.squared += u64::from(gap) * u64::from(gap);
                tally.samples += 1;
                tally.max_delta = tally.max_delta.max(gap);
            }
            if flipped(s[3], d[3], cutoffs) {
                tally.flips += 1;
            }
        }
        tally
    }
    fn merge(self, other: Self) -> Self {
        Self {
            squared: self.squared + other.squared,
            samples: self.samples + other.samples,
            max_delta: self.max_delta.max(other.max_delta),
            flips: self.flips + other.flips,
        }
    }
    fn measure(self) -> Measure {
        Measure {
            squared: self.squared as f64,
            samples: self.samples,
            max_delta: self.max_delta,
            flips: self.flips,
        }
    }
}

/// A source texel as a chain in `layout` can show it at best: a two-channel layout shows X and Y,
/// and the Z the shader rebuilds from them (`decode::rebuilt_z`) — never the Z a file holds, which
/// a BC5 file decodes to 0 —; the other layouts show it as it is.
fn shown(texel: [u8; 4], layout: Layout) -> [u8; 4] {
    match layout {
        Layout::TwoChannel => [
            texel[0],
            texel[1],
            super::decode::rebuilt_z(texel[0], texel[1]),
            texel[3],
        ],
        _ => texel,
    }
}

/// The read-back of a texel the file's own blocks hold exactly (`reads_back_exactly`): the texel
/// shown, opaque in a two-channel layout, whose blocks hold no alpha (`decode::two_channel`).
fn kept(shown: [u8; 4], layout: Layout) -> [u8; 4] {
    match layout {
        Layout::TwoChannel => [shown[0], shown[1], shown[2], 255],
        _ => shown,
    }
}

/// Whether a texel whose source alpha is `source` and whose read-back is `back` changed side of
/// one of `cutoffs`.
fn flipped(source: u8, back: u8, cutoffs: &[Cut]) -> bool {
    cutoffs.iter().any(|&c| keeps(source, c) != keeps(back, c))
}

/// Encodes every level of a chain in `codec` — one family and layout —, a block whose read-back
/// flips a texel across one of `cutoffs` searched again (`sided`), and measures each level's
/// read-back, dropped once measured: the blocks, level by level, and the measure. `sizes` gives
/// each level's dimensions in chain order. `kept` are the blocks a file stores in `codec` for the
/// first levels, `Some` where they read back as the level (`reads_back_exactly`): those are kept,
/// never encoded a second time (#51).
pub fn encode_chain(
    levels: &[impl AsRef<[u8]>],
    sizes: &[(u32, u32)],
    codec: (BlockFormat, Layout),
    (channels, cutoffs): (Channels, &[Cut]),
    kept: &[Option<&[u8]>],
) -> (Vec<Vec<u8>>, Measure) {
    let mut measure = Measure::default();
    let mut blocks = Vec::with_capacity(levels.len());
    for (index, (pixels, &size)) in levels.iter().zip(sizes).enumerate() {
        let pixels = pixels.as_ref();
        if let Some(stored) = kept.get(index).copied().flatten() {
            measure.add_level(pixels, None, (channels, cutoffs), codec.1);
            blocks.push(stored.to_vec());
            continue;
        }
        let (encoded, decoded) = encode_alike(pixels, size, |texels, inside| {
            sided(texels, codec, cutoffs, inside)
        });
        measure.add_level(pixels, Some(&decoded), (channels, cutoffs), codec.1);
        blocks.push(encoded);
    }
    (blocks, measure)
}

/// Whether `stored`, the blocks a file stores for a `width` × `height` level in the stored
/// family's codec of `layout`, read back as `pixels` exactly — not one level of 255 apart — on
/// every channel the layout shows: all four in RGBA, X and Y in two channels (the shader rebuilds
/// Z from them), red in one. The image is then the level's own, which no encode can come closer
/// to. Read block by block, side by side, no level buffer. Only a level of whole blocks is taken:
/// a file pads a partial block as it likes, the encoder by repeating the edge.
pub fn reads_back_exactly(
    stored: &[u8],
    pixels: &[u8],
    (width, height): (u32, u32),
    layout: Layout,
) -> bool {
    #[cfg(test)]
    READ_BACKS.with(|count| count.set(count.get() + 1));
    let whole = width % 4 == 0 && height % 4 == 0;
    let bytes = layout.block_bytes();
    if !whole || stored.len() != super::layout_block_bytes(width, height, layout) {
        return false;
    }
    let compared = match layout {
        Layout::Rgba => 4,
        Layout::TwoChannel => 2,
        _ => 1,
    };
    let (across, width) = ((width / 4) as usize, width as usize);
    stored
        .par_chunks_exact(bytes)
        .enumerate()
        .all(|(index, block)| {
            let back = super::decode::decode_block(block, BlockFormat::STORED, layout);
            let (bx, by) = (index % across * 4, index / across * 4);
            (0..16).all(|texel| {
                let at = ((by + texel / 4) * width + bx + texel % 4) * 4;
                back[texel * 4..texel * 4 + compared] == pixels[at..at + compared]
            })
        })
}

#[cfg(test)]
thread_local! {
    /// Levels `reads_back_exactly` has read on this thread (`read_backs`).
    static READ_BACKS: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
}

/// Levels read back against a file's blocks on this thread so far.
#[cfg(test)]
pub fn read_backs() -> u32 {
    READ_BACKS.with(std::cell::Cell::get)
}
