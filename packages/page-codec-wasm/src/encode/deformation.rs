//! What a page carries for the GPU deformation stage: every vertex's joints and
//! weights, and each morph target's position and normal displacement — the streams, records and
//! bounds of the shared codec (`crate::deform`), written from the primitive's
//! `JOINTS_n`, `WEIGHTS_n` and `targets`.
use super::cells::{gather, Cell};
use super::skin::skin_fields;
use super::vertices::first_use;
use super::{EncodeError, Result};
use crate::deform::{Morph, Skin, MAX_MORPH_TARGETS, WEIGHT_BITS};
use crate::writer::BitWriter;
use crate::{FLAG_MORPH, FLAG_SKIN, FLAG_SOFT_SOURCE};
/// One morph target of a primitive: its position displacement per vertex, three floats each, and
/// its normal displacement when it declares one.
pub struct MorphTarget {
    pub position: Vec<f32>,
    pub normal: Option<Vec<f32>>,
}
/// The deformation a primitive declares: its skin — all joints and weights per vertex —
/// and its morph targets, each over every vertex of the primitive.
#[derive(Default)]
pub struct Deformation {
    pub skin: Option<(Vec<u32>, Vec<f32>)>,
    pub influences: usize,
    pub targets: Vec<MorphTarget>,
    /// The soft body kind the node declares (`cloth`, `rope`, `volume`) when the index stream
    /// names its welded simulation vertices instead of bone joints.
    pub soft_source: Option<&'static str>,
}
/// A page's deformation: its records, and per local vertex the fields its streams hold — all
/// joint offsets and float32 weights, then six displacement cells per target.
pub struct PageDeformation {
    pub skin: Option<Skin>,
    pub morphs: Vec<Morph>,
    pub fields: Vec<Vec<u32>>,
    pub soft_source: bool,
}

impl Deformation {
    /// Vertices its arrays cover: the source's, zero when it deforms nothing.
    pub fn vertices(&self) -> usize {
        match (&self.skin, self.targets.first()) {
            (Some((joints, _)), _) => joints.len() / self.influences,
            (None, Some(target)) => target.position.len() / 3,
            (None, None) => 0,
        }
    }

    /// Every weight of its skin on a joint at or past `joints` — one the skin does not have — left
    /// out, as a load at best leaves out what it cannot read: its weight zero and its joint 0, so
    /// the GPU's blend weighs the vertex by the joints it does have (`deformSkin`, over their
    /// total). The one rule of the compiler (`unknown_joints`) and of the run-time cut
    /// (`runtime_cut`). What went, none where every joint is the skin's, for no skin, or for a soft
    /// body's, whose joints are its simulation's vertices.
    pub fn leave_unknown_joints(&mut self, joints: usize) -> Option<UnknownJoints> {
        let (Some((ids, weights)), None) = (self.skin.as_mut(), self.soft_source) else {
            return None;
        };
        let mut unknown: Option<UnknownJoints> = None;
        for (id, weight) in ids.iter_mut().zip(weights.iter_mut()) {
            if (*id as usize) < joints {
                continue;
            }
            let told = unknown.get_or_insert_default();
            told.highest = told.highest.max(*id);
            told.weights += usize::from(*weight != 0.0);
            (*id, *weight) = (0, 0.0);
        }
        unknown
    }
}

/// What `Deformation::leave_unknown_joints` left out: the highest joint named past the skin's, and
/// how many weights went that were not zero.
#[derive(Debug, Default, PartialEq)]
pub struct UnknownJoints {
    pub highest: u32,
    pub weights: usize,
}

impl PageDeformation {
    /// The presence bits it adds to the page's flags.
    pub fn flags(&self) -> u32 {
        let skin = if self.skin.is_some() { FLAG_SKIN } else { 0 };
        let morph = if self.morphs.is_empty() {
            0
        } else {
            FLAG_MORPH
        };
        let source = if self.soft_source {
            FLAG_SOFT_SOURCE
        } else {
            0
        };
        source | skin | morph
    }
}

/// Each vertex's cells with the rank of its deformation fields among the distinct rows, and
/// those rows by rank: two vertices then merge only when they also deform alike.
pub fn join(cells: Vec<Cell>, fields: &[Vec<u32>]) -> (Vec<Cell>, Vec<&[u32]>) {
    let rows = fields.iter().take(cells.len()).map(Vec::as_slice);
    let (table, ranks) = first_use(rows);
    let cells = (cells.into_iter().zip(ranks))
        .map(|(cell, extra)| Cell { extra, ..cell })
        .collect();
    (cells, table)
}

/// The source vertex whose joints, weights and displacements primitive vertex `v` takes, over a
/// deformation of `source` vertices: itself, or, for a rank past the source's — a vertex the build
/// laid again or a solved reduction placed —, its `origin`. The one rule a page is written by
/// (`page_deformation`) and a joint's ball is measured by (`cut::reach::drawn_balls`).
pub fn deformed_as(v: u32, source: usize, origin: &[u32]) -> u32 {
    match (v as usize).checked_sub(source) {
        Some(placed) if source > 0 => origin[placed],
        _ => v,
    }
}

/// The page's deformation over its vertices `original` (primitive ranks, in local order):
/// joints on the page's own base and width, weights and displacements as exact float32. A
/// rank past the source's deforms as its `origin` (`deformed_as`).
pub fn page_deformation(
    deformation: &Deformation,
    original: &[u32],
    origin: &[u32],
) -> Result<PageDeformation> {
    let source = deformation.vertices();
    let original: Vec<u32> = (original.iter())
        .map(|&v| deformed_as(v, source, origin))
        .collect();
    let original = original.as_slice();
    let mut fields = vec![Vec::new(); original.len()];
    let skin = match &deformation.skin {
        None => None,
        Some((joints, weights)) => Some(skin_fields(
            joints,
            weights,
            deformation.influences,
            original,
            &mut fields,
        )?),
    };
    if deformation.targets.len() > MAX_MORPH_TARGETS {
        return Err(EncodeError::new(
            "PAGE_MORPH_TARGETS",
            "A primitive has more morph targets than a page carries",
        ));
    }
    let mut morphs = Vec::with_capacity(deformation.targets.len());
    for target in &deformation.targets {
        let moved = gather(&target.position, 3, 3, original)?;
        let bent = (target.normal.as_ref())
            .map(|values| gather(values, 3, 3, original))
            .transpose()?;
        for (v, vertex) in fields.iter_mut().enumerate() {
            vertex.extend(moved[v * 3..v * 3 + 3].iter().map(|x| x.to_bits()));
            vertex.extend((0..3).map(|c| bent.as_ref().map_or(0, |b| b[v * 3 + c].to_bits())));
        }
        morphs.push(Morph { start: 0 });
    }
    Ok(PageDeformation {
        skin,
        morphs,
        fields,
        soft_source: deformation.soft_source.is_some(),
    })
}

/// Writes the streams of the page's vertices (their field rows, one for each vertex a strip lays,
/// one twice laid twice), skin first, then each target, and records the word each target's streams
/// start at among the page's streams.
pub fn write(page: &mut PageDeformation, rows: &[&[u32]], out: &mut BitWriter) {
    let mut column = 0;
    let mut stream = |bits: u32, out: &mut BitWriter| {
        out.stream(rows.iter().map(|row| row[column]), bits);
        column += 1;
    };
    if let Some(skin) = page.skin {
        (0..skin.influences).for_each(|_| stream(skin.bits, out));
        (0..skin.influences).for_each(|_| stream(WEIGHT_BITS, out));
    }
    for morph in &mut page.morphs {
        morph.start = out.words().len();
        for bits in morph.bits() {
            stream(bits, out);
        }
    }
}
