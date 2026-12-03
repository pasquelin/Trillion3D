//! A cell's job as the compile cache keeps it under the cell's key (`keys.rs`, `store.rs`): its
//! actors whole — their build, what they wear and their cooked images, a voxel actor's pages, the
//! distance field and the imprints of the cell — or why none could be made, and what its making
//! measured but its times. Every number is held as it was made, so a job read back is the job
//! built, to the bit; the cell it is read for names its actors and their field again, whatever
//! rank the chain gave it when it was built.
use super::{Actor, Job, Spent, Wears};
use crate::distance_field::{Owner, Placed};
use crate::imprint_representation::PlacedImprints;
use crate::support::derived::record::{Fields, Record};
use std::borrow::Cow;

mod geometry;
mod images;
pub(super) use images::levels_present;

/// The first word of a stored job, and its layout's version: bytes of another layout are built
/// again, never read.
const MAGIC: u32 = 0x4c45_4331;

fn write_actor(record: &mut Record, actor: &Actor) {
    geometry::write_built(record, &actor.built);
    match &actor.wears {
        Wears::Flattened {
            images,
            double_sided,
            sky,
        } => {
            record.u8(0);
            images::write_images(record, images);
            record.flag(*double_sided);
            record.flag(*sky);
        }
        Wears::Merged(material) => {
            record.u8(1);
            record.option(*material, Record::u64);
        }
    }
    record.size(actor.triangles);
    geometry::write_voxels(record, &actor.voxels);
    record.option(actor.field.as_ref().map(Placed::stored), |r, b| r.bytes(&b));
    record.option(
        actor.imprints.as_ref().map(PlacedImprints::stored),
        |r, b| r.bytes(&b),
    );
}

fn read_actor(fields: &mut Fields, cell: usize) -> Option<Actor> {
    let built = geometry::read_built(fields)?;
    let wears = match fields.u8()? {
        0 => Wears::Flattened {
            images: images::read_images(fields)?,
            double_sided: fields.flag()?,
            sky: fields.flag()?,
        },
        1 => Wears::Merged(fields.option(Fields::u64)?),
        _ => return None,
    };
    let triangles = fields.size()?;
    let voxels = geometry::read_voxels(fields)?;
    let owner = Owner::HlodCell(u32::try_from(cell).ok()?);
    let field = fields.option(|f| Placed::from_stored(owner, &f.bytes()?))?;
    let imprints = fields.option(|f| PlacedImprints::from_stored(owner, &f.bytes()?))?;
    Some(Actor {
        cell,
        built,
        wears,
        triangles,
        voxels,
        field,
        imprints,
    })
}

/// The bytes of `actor` as a stored job holds them, its cell left out: what two builds of one cell
/// agree on to the bit.
#[cfg(test)]
pub(crate) fn actor_bytes(actor: &Actor) -> Vec<u8> {
    let mut record = Record::default();
    write_actor(&mut record, actor);
    record.into_bytes()
}

/// The bytes of `job`: its actors or its failure, then what its making measured but its times.
pub(super) fn encode(job: &Job) -> Vec<u8> {
    let mut record = Record::default();
    record.u32(MAGIC);
    match &job.made {
        Ok(actors) => {
            record.u8(1);
            record.size(actors.len());
            actors
                .iter()
                .for_each(|actor| write_actor(&mut record, actor));
        }
        Err(reason) => {
            record.u8(0);
            record.text(reason);
        }
    }
    let spent = &job.spent;
    spent.stages.iter().for_each(|&s| record.size(s));
    record.option(spent.tone_gap, |r, gap| gap.iter().for_each(|&v| r.f64(v)));
    record.option(spent.lowered, |r, sides| {
        sides.iter().for_each(|&s| r.size(s))
    });
    record.into_bytes()
}

/// The job `bytes` hold (`encode`), its actors standing in cell `cell`; none when they are not a
/// whole stored job.
pub(super) fn decode(bytes: &[u8], cell: usize) -> Option<Job> {
    let mut fields = Fields::new(bytes);
    if fields.u32()? != MAGIC {
        return None;
    }
    let made = match fields.u8()? {
        1 => Ok(fields.list(1, |fields| read_actor(fields, cell))?),
        0 => Err(Cow::Owned(fields.text()?)),
        _ => return None,
    };
    let spent = Spent {
        stages: fields.array(Fields::size)?,
        tone_gap: fields.option(|f| f.array(Fields::f64))?,
        lowered: fields.option(|f| f.array(Fields::size))?,
        ..Spent::default()
    };
    fields.done().then_some(Job { made, spent })
}
