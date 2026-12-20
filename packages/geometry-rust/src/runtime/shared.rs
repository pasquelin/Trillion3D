//! A static surface's cut shared by several threads, each its own `SharedCut` of the same source.
//!
//! With its levels, every one reads the source and cuts level 0 itself (`begin`), then, level by
//! level, plans the level's groups (`plan`), reduces those it is given (`reduce`, its reductions
//! written as bytes), and takes every group's reduction in the groups' order (`take`), whoever
//! reduced it. A group's reduction reads only the state the levels below it left, which every
//! thread holds the same: the cut one of them finishes (`finish`) is the one `cut` makes on one
//! thread, to the bit.
//!
//! Without levels, its one level is the climb: its groups are the spatial parts of its triangles
//! (`spread_parts`), each clustered alone where it is reduced; taken, they are the clusters `cut`
//! makes on one thread (`cluster_spread`), and the cut finished is its cut, to the bit.
//!
//! The browser's kernels run on one thread a worker (`wasm.rs`, `cut_share_*`): a mesh's cut then
//! spreads the reductions — nearly all of its time — over the page workers.
use super::{flat_pages, level_settings, paged, Cut, CAPS};
use crate::dag::{begin_levels, finish, Begun, DagAttributes};
use crate::{invalid, Result};
use trillion3d_page_codec::clusters::spread::{joined, spread_count, spread_parts};
use trillion3d_page_codec::clusters::{cluster, Clustered};
use trillion3d_page_codec::encode::deformation::Deformation;
use trillion3d_page_codec::encode::Attribute;

/// One thread's share of a static surface's cut: its source, owned, and its climb.
pub struct SharedCut {
    positions: Vec<f32>,
    attributes: Vec<Attribute>,
    climb: Climb,
}

/// A shared cut's climb: its levels' build — finished below the levels, or climbing —, or its one
/// level's spatial parts.
enum Climb {
    Levels(Begun),
    Flat(Flat),
}

/// A cut of one level shared: its triangles' spatial parts, each its corners (`spread_parts`),
/// whether the level is planned, and its clusters once taken.
struct Flat {
    parts: Vec<Vec<u32>>,
    planned: bool,
    taken: Option<Clustered>,
}

/// The words of `values`, each in its little-endian bytes, after `out`.
fn put_words(out: &mut Vec<u8>, values: impl IntoIterator<Item = u32>) {
    for value in values {
        out.extend_from_slice(&value.to_le_bytes());
    }
}

/// One part's clusters as bytes: their ends' count and their corners' count, then the ends and the
/// corners, one word each.
fn write_part(out: &mut Vec<u8>, Clustered { indices, ends }: &Clustered) {
    put_words(out, [ends.len() as u32, indices.len() as u32]);
    put_words(out, ends.iter().map(|&end| end as u32));
    put_words(out, indices.iter().copied());
}

/// The clusters of `parts` parts written one after the other (`write_part`), every byte read.
fn read_parts(written: &[u8], parts: usize) -> Result<Clustered> {
    if !written.len().is_multiple_of(4) {
        return Err(invalid("a part's clusters cut short"));
    }
    let words: Vec<u32> = (written.as_chunks::<4>().0.iter())
        .map(|&word| u32::from_le_bytes(word))
        .collect();
    let mut at = 0;
    let mut read = Vec::with_capacity(parts);
    for _ in 0..parts {
        let [ends, corners] = match words.get(at..at + 2) {
            Some(&[ends, corners]) => [ends as usize, corners as usize],
            _ => return Err(invalid("a part's clusters cut short")),
        };
        let body = (words.get(at + 2..at + 2 + ends + corners))
            .ok_or_else(|| invalid("a part's clusters cut short"))?;
        read.push(Clustered {
            ends: body[..ends].iter().map(|&end| end as usize).collect(),
            indices: body[ends..].to_vec(),
        });
        at += 2 + ends + corners;
    }
    if at != words.len() {
        return Err(invalid("more than the level's parts"));
    }
    Ok(joined(read))
}

impl SharedCut {
    /// The source `indices` over `positions` carrying `attributes` read: with its `levels`, its
    /// level 0 cut, as `cut` cuts a static surface with its levels; without, its triangles split
    /// in the spatial parts `cut` clusters one by one (`spread_parts`).
    pub fn begin(
        indices: &[u32],
        positions: Vec<f32>,
        attributes: Vec<Attribute>,
        levels: bool,
    ) -> Result<Self> {
        let climb = if levels {
            let carried: Vec<&Attribute> = attributes.iter().collect();
            Climb::Levels(begin_levels(
                &positions,
                DagAttributes { carried: &carried },
                indices,
                level_settings(),
                &|| Ok(()),
            )?)
        } else {
            let parts = spread_count(indices.len() / 3);
            Climb::Flat(Flat {
                parts: spread_parts(&positions, indices, parts),
                planned: false,
                taken: None,
            })
        };
        Ok(Self {
            positions,
            attributes,
            climb,
        })
    }

    /// The groups of the next level, planned: their count, 0 once every level is built.
    pub fn plan(&mut self) -> Result<usize> {
        match &mut self.climb {
            Climb::Levels(Begun::Climbing(climbing)) => {
                let carried: Vec<&Attribute> = self.attributes.iter().collect();
                let source = (&self.positions[..], DagAttributes { carried: &carried });
                Ok(climbing.climber.plan(source, &|| Ok(()))?.unwrap_or(0))
            }
            Climb::Levels(Begun::Built(_)) => Ok(0),
            Climb::Flat(flat) if flat.taken.is_some() => Ok(0),
            Climb::Flat(flat) => {
                flat.planned = true;
                Ok(flat.parts.len())
            }
        }
    }

    /// The reductions of the planned level's groups `groups` names, written one after the other:
    /// without levels, each part's clusters (`write_part`).
    pub fn reduce(&self, groups: &[usize]) -> Result<Vec<u8>> {
        match &self.climb {
            Climb::Levels(Begun::Climbing(climbing)) => {
                let carried: Vec<&Attribute> = self.attributes.iter().collect();
                let source = (&self.positions[..], DagAttributes { carried: &carried });
                climbing.climber.reduce_written(source, groups)
            }
            Climb::Flat(flat) if flat.planned && flat.taken.is_none() => {
                let mut out = Vec::new();
                for &group in groups {
                    let part = (flat.parts.get(group)).ok_or_else(|| invalid("no such part"))?;
                    write_part(&mut out, &cluster(&self.positions, part, CAPS, false));
                }
                Ok(out)
            }
            _ => Err(invalid("no level is planned")),
        }
    }

    /// Takes the reductions of every group of the planned level, written in the groups' order —
    /// the bytes of `reduce` over each group, one after the other, whatever thread wrote them.
    pub fn take(&mut self, written: &[u8]) -> Result<()> {
        match &mut self.climb {
            Climb::Levels(Begun::Climbing(climbing)) => {
                let carried: Vec<&Attribute> = self.attributes.iter().collect();
                let source = (&self.positions[..], DagAttributes { carried: &carried });
                climbing.climber.take_written(source, written)
            }
            Climb::Flat(flat) if flat.planned && flat.taken.is_none() => {
                flat.taken = Some(read_parts(written, flat.parts.len())?);
                Ok(())
            }
            _ => Err(invalid("no level is planned")),
        }
    }

    /// The cut, once `plan` said every level is built: paged as `cut` pages it.
    pub fn finish(self) -> Result<Cut> {
        let Self {
            positions,
            attributes,
            climb,
        } = self;
        let carried: Vec<&Attribute> = attributes.iter().collect();
        let mut built = match climb {
            Climb::Flat(Flat {
                taken: Some(clustered),
                ..
            }) => {
                let deformed = (&Deformation::default(), &[][..]);
                return flat_pages((&positions, &carried), deformed, clustered);
            }
            Climb::Flat(_) => return Err(invalid("a cut is finished once it climbed")),
            Climb::Levels(Begun::Built(built)) => *built,
            Climb::Levels(Begun::Climbing(climbing)) if climbing.climber.ended() => {
                (climbing.climber).built(climbing.indices, climbing.triangle_source)
            }
            Climb::Levels(Begun::Climbing(_)) => {
                return Err(invalid("a cut is finished once it climbed"))
            }
        };
        finish(&mut built, &positions);
        let source = (&positions[..], DagAttributes { carried: &carried });
        paged(built, source, &Deformation::default(), true)
    }
}
