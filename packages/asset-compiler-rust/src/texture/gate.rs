//! What the quality gate decides for one chain: the sheet its readers hand it,
//! the encode and read-back under `quality.rs`, the verdict kept for the next
//! cook. A gate is per (image, atlas, family): every texture that reads the
//! chain follows its verdict; `report.rs` says what the stage decided. The
//! stored family (`BlockFormat::STORED`) is measured the same way and always
//! kept: a device that samples no other family decodes it.
use super::bake::write::{write_levels, LEVEL_WRITE_FAILED};
use super::blocks::quality::{encode_chain, Channels, Measure};
use super::blocks::{encoding, BlockFormat, Layout};
use super::collect::{absorb, AtlasTexture};
use super::cut::Cut;
use super::reduce::AtlasKind;
use super::{verdict, *};
use std::borrow::Cow;

/// What a chain's readers, together, ask of the gate.
pub(super) struct GateSheet {
    pub layout: Layout,
    pub channels: Channels,
    pub cutoffs: Vec<Cut>,
}

impl GateSheet {
    /// Two channels only when every reader is a normal map, unless the readers' setting names
    /// `layout` (`setting.rs`); the union of the channels read and of the cutoffs otherwise, the
    /// cutoffs in one order so the verdict file has one name.
    pub fn of(readers: &[&AtlasTexture], layout: Option<Layout>) -> Self {
        let mut channels = [false; 4];
        let mut cutoffs = Vec::new();
        for reader in readers {
            absorb(
                &mut channels,
                &mut cutoffs,
                reader.channels,
                &reader.cutoffs,
            );
        }
        cutoffs.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
        let layout = layout.unwrap_or(if readers.iter().all(|r| r.normal_only) {
            Layout::TwoChannel
        } else {
            Layout::Rgba
        });
        Self {
            layout,
            channels,
            cutoffs,
        }
    }
    /// The key a chain's level files and verdicts live under — the `{sha}` of the level template
    /// —: the digest of its source's fingerprint `source`, of this sheet, whose channels and cuts
    /// decide the bytes (the blocks searched again across a cut, `quality::encode_chain`), and of
    /// the encoder's settings (`blocks::encoding`). Two readings of one image under other sheets
    /// never share a file, nor two encodings; the atlas and the layout are in its name.
    pub fn key(&self, source: &str) -> String {
        let channels: String = self
            .channels
            .iter()
            .zip(['r', 'g', 'b', 'a'])
            .filter_map(|(&read, name)| read.then_some(name))
            .collect();
        let cutoffs: String = self
            .cutoffs
            .iter()
            .map(|&(c, f)| format!("-{c}x{f}"))
            .collect();
        let spelled = format!("{source}-{channels}{cutoffs}-{}", encoding());
        crate::hash(spelled.as_bytes())
    }
}

/// What a chain came out of the gate as: kept, with the family's tail bytes;
/// refused, not in the family; or not cooked at all, under a note.
pub(super) enum Cooked {
    Kept(Vec<u8>),
    Refused,
    Failed(&'static str),
}

/// One gate decision, as the report lists it.
pub(crate) struct Gate {
    /// The chain's key (`GateSheet::key`).
    pub sha256: String,
    pub kind: AtlasKind,
    pub format: BlockFormat,
    /// The layout the chain was tried in.
    pub layout: Layout,
    pub measure: Measure,
    /// Whether the chain came out in the family's blocks: false when the gate
    /// refused it, and false too when the cook could not deliver it — a level
    /// file that would not write — since the sidecar then names no layout.
    pub kept: bool,
}

/// Encodes a chain in one family under its sheet, reads it back and decides:
/// the family's tail bytes when the chain passes, its levels above the tail
/// written as files when missing; nothing when it is refused — never in the
/// stored family, kept whatever it measures. A chain is encoded once (`quality::encode_chain`). A
/// verdict a previous cook left for the same chain and sheet is taken as read, only the tail of a
/// kept chain encoded again (`verdict.rs`). A level file that cannot be written leaves the chain
/// out of the family too, under the note.
/// `files` false writes no level above the tail: the stored family kept no
/// file, and the levels are the source image's. `stored` is what the stored family knows of its
/// file's blocks before it cooks (`Stored`): its verdict is then the one read there, never read a
/// second time. The verdict is written once the level files it vouches for are: a cook cut short
/// leaves none to trust.
pub(super) fn cook_chain(
    o: &Options,
    (key, kind): (&str, AtlasKind),
    format: BlockFormat,
    sheet: &GateSheet,
    (levels, stored): (&[Cow<'_, [u8]>], Option<&Stored<'_>>),
    (width, height): (u32, u32),
    files: bool,
) -> (Gate, Cooked) {
    let gate = |measure, cooked: Cooked| {
        let gate = Gate {
            sha256: key.to_string(),
            kind,
            format,
            layout: sheet.layout,
            measure,
            kept: matches!(cooked, Cooked::Kept(_)),
        };
        (gate, cooked)
    };
    let file = format.file_name(sheet.layout);
    let name = verdict_name(file, stored.is_some_and(|stored| stored.keeps));
    let first = preview_first_level(width, height) as usize;
    let written_levels = if files { first as u32 } else { 0 };
    // A chain that fits in its tail is encoded whole either way: no verdict for it.
    // The stored family is kept whatever it measures: a device that samples no other family
    // decodes it, and its measure is reported. Any other family is kept only when it passes.
    let refused = |measure: &Measure| format != BlockFormat::STORED && !measure.passes();
    let known = match stored {
        Some(stored) => stored.verdict,
        None => (first > 0)
            .then(|| verdict::read(o, (key, kind), (file, &name), written_levels, refused))
            .flatten(),
    };
    let kept = stored.map_or(&[][..], |stored| &stored.blocks[..]);
    if let Some(measure) = known.filter(|measure| refused(measure)) {
        return gate(measure, Cooked::Refused);
    }
    let fresh = known.is_none();
    let from = if fresh { 0 } else { first };
    let codec = (format, sheet.layout);
    let sizes: Vec<(u32, u32)> = preview_level_sizes(width, height).skip(from).collect();
    // The encode alone is the bake's: the verdict and the level files are `TextureWrite`'s.
    let (blocks, encoded) = {
        let _t = crate::support::perf::Timer::new(crate::support::perf::Phase::TextureBake);
        encode_chain(
            &levels[from..],
            &sizes,
            codec,
            (sheet.channels, &sheet.cutoffs),
            kept.get(from..).unwrap_or_default(),
        )
    };
    let measure = known.unwrap_or(encoded);
    let remember = || {
        if fresh && first > 0 {
            let _t = crate::support::perf::Timer::new(crate::support::perf::Phase::TextureWrite);
            verdict::write(o, (key, kind), &name, &measure);
        }
    };
    if refused(&measure) {
        remember();
        return gate(measure, Cooked::Refused);
    }
    // A verdict read back has just seen every level file (`verdict::read`): none is looked for
    // again. Otherwise each missing level is written from the chain just encoded; its file holds
    // its tile records.
    let failed = fresh
        && write_levels(
            o,
            key,
            kind,
            (width, height),
            file,
            written_levels,
            |level, (w, h)| Ok(tile_records(&blocks[level], w, h, BLOCK_CELL)),
        )
        .is_err();
    if failed {
        return gate(measure, Cooked::Failed(LEVEL_WRITE_FAILED));
    }
    remember();
    gate(measure, Cooked::Kept(blocks[first - from..].concat()))
}

/// The name a chain's verdict lives under, beside its family's level `file`: `-stored-blocks` after
/// it for a stored family that keeps its file's blocks (`keeps`). A warm cook reads that verdict to
/// check the file's blocks from the tail on (`gated::kept`).
fn verdict_name(file: &str, keeps: bool) -> String {
    if keeps {
        format!("{file}-stored-blocks")
    } else {
        file.to_owned()
    }
}

/// What the stored family of a chain knows of its file's blocks before it cooks (`gated::kept`):
/// the blocks it keeps, level by level, `Some` where they read back as the chain
/// (`Source::kept_blocks`); whether it keeps any, which names its verdict (`verdict_name`); and
/// that verdict, read once, `None` for a fresh chain.
pub(super) struct Stored<'a> {
    pub blocks: Vec<Option<&'a [u8]>>,
    pub keeps: bool,
    pub verdict: Option<Measure>,
}

/// The verdict the stored family's chain of `key` in `layout` left under its name for `keeps`
/// (`verdict_name`), with the level files below `first` it vouches for; `None` for a chain that
/// fits in its tail and for a fresh one.
pub(super) fn stored_verdict(
    o: &Options,
    (key, kind): (&str, AtlasKind),
    layout: Layout,
    (keeps, first): (bool, u32),
) -> Option<Measure> {
    let file = BlockFormat::STORED.file_name(layout);
    let name = verdict_name(file, keeps);
    (first > 0)
        .then(|| verdict::read(o, (key, kind), (file, &name), first, |_| false))
        .flatten()
}
