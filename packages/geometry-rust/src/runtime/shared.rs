//! A static surface's cut shared by several threads, each its own `SharedCut` of the same source:
//! every one reads the source and cuts level 0 itself (`begin`), then, level by level, plans the
//! level's groups (`plan`), reduces those it is given (`reduce`, its reductions written as bytes),
//! and takes every group's reduction in the groups' order (`take`), whoever reduced it. A group's
//! reduction reads only the state the levels below it left, which every thread holds the same: the
//! cut one of them finishes (`finish`) is the one `cut` makes on one thread, to the bit.
//!
//! The browser's kernels run on one thread a worker (`wasm.rs`, `cut_share_*`): a mesh's cut then
//! spreads the reductions — nearly all of its time — over the page workers.
use super::{level_settings, paged, Cut};
use crate::dag::{begin_levels, finish, Begun, DagAttributes};
use crate::{invalid, Result};
use trillion3d_page_codec::encode::deformation::Deformation;
use trillion3d_page_codec::encode::Attribute;

/// One thread's share of a static surface's cut: its source, owned, and its build — finished
/// below the levels, or climbing.
pub struct SharedCut {
    positions: Vec<f32>,
    attributes: Vec<Attribute>,
    begun: Begun,
}

impl SharedCut {
    /// The source `indices` over `positions` carrying `attributes` read and its level 0 cut, as
    /// `cut` cuts a static surface with its levels.
    pub fn begin(indices: &[u32], positions: Vec<f32>, attributes: Vec<Attribute>) -> Result<Self> {
        let carried: Vec<&Attribute> = attributes.iter().collect();
        let begun = begin_levels(
            &positions,
            DagAttributes { carried: &carried },
            indices,
            level_settings(),
            &|| Ok(()),
        )?;
        Ok(Self {
            positions,
            attributes,
            begun,
        })
    }

    /// The groups of the next level, planned: their count, 0 once every level is built.
    pub fn plan(&mut self) -> Result<usize> {
        let Begun::Climbing(climbing) = &mut self.begun else {
            return Ok(0);
        };
        let carried: Vec<&Attribute> = self.attributes.iter().collect();
        let source = (&self.positions[..], DagAttributes { carried: &carried });
        Ok(climbing.climber.plan(source, &|| Ok(()))?.unwrap_or(0))
    }

    /// The reductions of the planned level's groups `groups` names, written one after the other.
    pub fn reduce(&self, groups: &[usize]) -> Result<Vec<u8>> {
        let Begun::Climbing(climbing) = &self.begun else {
            return Err(invalid("no level is planned"));
        };
        let carried: Vec<&Attribute> = self.attributes.iter().collect();
        let source = (&self.positions[..], DagAttributes { carried: &carried });
        climbing.climber.reduce_written(source, groups)
    }

    /// Takes the reductions of every group of the planned level, written in the groups' order —
    /// the bytes of `reduce` over each group, one after the other, whatever thread wrote them.
    pub fn take(&mut self, written: &[u8]) -> Result<()> {
        let Begun::Climbing(climbing) = &mut self.begun else {
            return Err(invalid("no level is planned"));
        };
        let carried: Vec<&Attribute> = self.attributes.iter().collect();
        let source = (&self.positions[..], DagAttributes { carried: &carried });
        climbing.climber.take_written(source, written)
    }

    /// The cut, once `plan` said every level is built: paged as `cut` pages it.
    pub fn finish(self) -> Result<Cut> {
        let Self {
            positions,
            attributes,
            begun,
        } = self;
        let mut built = match begun {
            Begun::Built(built) => built,
            Begun::Climbing(climbing) if climbing.climber.ended() => {
                (climbing.climber).built(climbing.indices, climbing.triangle_source)
            }
            Begun::Climbing(_) => return Err(invalid("a cut is finished once it climbed")),
        };
        finish(&mut built, &positions);
        let carried: Vec<&Attribute> = attributes.iter().collect();
        let source = (&positions[..], DagAttributes { carried: &carried });
        paged(built, source, &Deformation::default(), true)
    }
}
