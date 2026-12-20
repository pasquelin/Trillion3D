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
use crate::dag::{begin_levels, finish, read_words, words, Begun, DagAttributes};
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
/// whether the level is planned, and its clusters once taken, which free the parts.
struct Flat {
    parts: Vec<Vec<u32>>,
    planned: bool,
    taken: Option<Clustered>,
}

/// One part's clusters as bytes: their ends, then their corners, each list after its count
/// (`dag::words`).
fn write_part(out: &mut Vec<u8>, Clustered { indices, ends }: &Clustered) {
    let ends: Vec<u32> = ends.iter().map(|&end| end as u32).collect();
    words(out, &ends);
    words(out, indices);
}

/// One part's clusters read from `written` (`write_part`), past them.
fn read_part(written: &mut &[u8]) -> Result<Clustered> {
    let ends = read_words(written)?;
    Ok(Clustered {
        ends: ends.into_iter().map(|end| end as usize).collect(),
        indices: read_words(written)?,
    })
}

/// The clusters of `parts` parts written one after the other (`write_part`), every byte read:
/// each part joined as it is read, so no part is held twice.
fn read_parts(mut written: &[u8], parts: usize) -> Result<Clustered> {
    let mut failed = None;
    let clustered = joined((0..parts).map_while(|_| {
        read_part(&mut written)
            .map_err(|error| failed = Some(error))
            .ok()
    }));
    if let Some(error) = failed {
        return Err(error);
    }
    if !written.is_empty() {
        return Err(invalid("more than the level's parts"));
    }
    Ok(clustered)
}

/// `positions` carrying `attributes`, as a build reads its source, handed to `read`.
fn with_source<R>(
    positions: &[f32],
    attributes: &[Attribute],
    read: impl FnOnce((&[f32], DagAttributes)) -> R,
) -> R {
    let carried: Vec<&Attribute> = attributes.iter().collect();
    read((positions, DagAttributes { carried: &carried }))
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
            Climb::Levels(with_source(
                &positions,
                &attributes,
                |(positions, read)| {
                    begin_levels(positions, read, indices, level_settings(), &|| Ok(()))
                },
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
    pub fn plan(&mut self) -> usize {
        match &mut self.climb {
            Climb::Levels(Begun::Climbing(climbing)) => {
                with_source(&self.positions, &self.attributes, |source| {
                    climbing.climber.plan_next(source)
                })
                .unwrap_or(0)
            }
            Climb::Levels(Begun::Built(_)) => 0,
            Climb::Flat(flat) if flat.taken.is_some() => 0,
            Climb::Flat(flat) => {
                flat.planned = true;
                flat.parts.len()
            }
        }
    }

    /// The reductions of the planned level's groups `groups` names, written one after the other:
    /// without levels, each part's clusters (`write_part`).
    pub fn reduce(&self, groups: &[usize]) -> Result<Vec<u8>> {
        match &self.climb {
            Climb::Levels(Begun::Climbing(climbing)) => {
                with_source(&self.positions, &self.attributes, |source| {
                    climbing.climber.reduce_written(source, groups)
                })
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
                with_source(&self.positions, &self.attributes, |source| {
                    climbing.climber.take_written(source, written)
                })
            }
            Climb::Flat(flat) if flat.planned && flat.taken.is_none() => {
                flat.taken = Some(read_parts(written, flat.parts.len())?);
                // The parts, a copy of the source's corners, are read no more.
                flat.parts = Vec::new();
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
