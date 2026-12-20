//! A level's reductions as bytes, so a climber reduces some groups of a level and another climber
//! of the same source takes them (`Climber::take_written`): every value written as its bits,
//! little-endian, read back the same — a float to its last bit, the welds' columns whole.
//!
//! A reduction is its error and ball, its earliest source triangle, its clusters, their external
//! edges and identities, the vertices it placed — positions, each carried attribute, origins and
//! the welds' three columns — and its stall, a tag byte then, for one, its cause and counts.
use super::super::grown::Placed;
use super::super::welds::Columns;
use super::super::{GroupOutcome, GroupReduction, StallCause};
use crate::{invalid, Result};

/// Appends `reduction` to `out`.
pub(super) fn write(reduction: &GroupReduction, out: &mut Vec<u8>) {
    out.extend(reduction.error.to_le_bytes());
    for value in reduction.sphere {
        out.extend(value.to_le_bytes());
    }
    out.extend(reduction.source_rank.to_le_bytes());
    count(out, reduction.clusters.len());
    for cluster in &reduction.clusters {
        words(out, cluster);
    }
    count(out, reduction.outer.len());
    for edges in &reduction.outer {
        count(out, edges.len());
        out.extend_from_slice(edges);
    }
    count(out, reduction.identities.len());
    for identity in &reduction.identities {
        out.extend(identity.to_le_bytes());
    }
    let placed = &reduction.placed;
    floats(out, &placed.positions);
    count(out, placed.carried.len());
    for values in &placed.carried {
        floats(out, values);
    }
    words(out, &placed.origins);
    for column in [
        &placed.columns.weld,
        &placed.columns.weld_seam,
        &placed.columns.exact,
    ] {
        words(out, column);
    }
    match reduction.stall {
        None => out.push(0),
        Some(stall) => {
            out.push(1);
            out.push(stall.cause as u8);
            for value in [stall.triangles, stall.seam, stall.locked, stall.islands] {
                out.extend((value as u64).to_le_bytes());
            }
        }
    }
}

/// The reductions `bytes` holds one after the other, every byte read; `Err` for bytes `write`
/// did not write.
pub(super) fn read_all(mut bytes: &[u8]) -> Result<Vec<GroupReduction>> {
    let mut reductions = Vec::new();
    while !bytes.is_empty() {
        reductions.push(read(&mut bytes)?);
    }
    Ok(reductions)
}

/// The reduction `bytes` starts with, read past.
fn read(bytes: &mut &[u8]) -> Result<GroupReduction> {
    let error = f64::from_le_bytes(take(bytes)?);
    let mut sphere = [0.0; 4];
    for value in &mut sphere {
        *value = f64::from_le_bytes(take(bytes)?);
    }
    let source_rank = u32::from_le_bytes(take(bytes)?);
    let clusters = (0..read_count(bytes)?)
        .map(|_| read_words(bytes))
        .collect::<Result<_>>()?;
    let outer = (0..read_count(bytes)?)
        .map(|_| {
            let length = read_count(bytes)?;
            Ok(split(bytes, length)?.to_vec())
        })
        .collect::<Result<_>>()?;
    let identities = (0..read_count(bytes)?)
        .map(|_| Ok(u64::from_le_bytes(take(bytes)?)))
        .collect::<Result<_>>()?;
    let positions = read_floats(bytes)?;
    let carried = (0..read_count(bytes)?)
        .map(|_| read_floats(bytes))
        .collect::<Result<_>>()?;
    let origins = read_words(bytes)?;
    let columns = Columns {
        weld: read_words(bytes)?,
        weld_seam: read_words(bytes)?,
        exact: read_words(bytes)?,
    };
    let stall = match take::<1>(bytes)?[0] {
        0 => None,
        _ => {
            let cause = take::<1>(bytes)?[0] as usize;
            let cause = *StallCause::ALL.get(cause).ok_or_else(corrupt)?;
            let mut counts = [0usize; 4];
            for value in &mut counts {
                *value = u64::from_le_bytes(take(bytes)?) as usize;
            }
            let [triangles, seam, locked, islands] = counts;
            Some(GroupOutcome {
                cause,
                triangles,
                seam,
                locked,
                islands,
            })
        }
    };
    Ok(GroupReduction {
        error,
        sphere,
        clusters,
        outer,
        identities,
        source_rank,
        placed: Placed {
            positions,
            carried,
            origins,
            columns,
        },
        stall,
    })
}

fn corrupt() -> crate::CompilerError {
    invalid("a level's reductions were not written by a climber")
}

fn count(out: &mut Vec<u8>, length: usize) {
    out.extend((length as u32).to_le_bytes());
}

/// `values` after their count, each word its little-endian bytes: what `read_words` reads.
pub(crate) fn words(out: &mut Vec<u8>, values: &[u32]) {
    count(out, values.len());
    for value in values {
        out.extend(value.to_le_bytes());
    }
}

fn floats(out: &mut Vec<u8>, values: &[f32]) {
    count(out, values.len());
    for value in values {
        out.extend(value.to_bits().to_le_bytes());
    }
}

fn split<'a>(bytes: &mut &'a [u8], length: usize) -> Result<&'a [u8]> {
    if bytes.len() < length {
        return Err(corrupt());
    }
    let (head, rest) = bytes.split_at(length);
    *bytes = rest;
    Ok(head)
}

fn take<const N: usize>(bytes: &mut &[u8]) -> Result<[u8; N]> {
    Ok(split(bytes, N)?.try_into().expect("N bytes"))
}

fn read_count(bytes: &mut &[u8]) -> Result<usize> {
    Ok(u32::from_le_bytes(take(bytes)?) as usize)
}

/// The words `words` wrote at the start of `bytes`, read past.
pub(crate) fn read_words(bytes: &mut &[u8]) -> Result<Vec<u32>> {
    let length = read_count(bytes)?;
    let raw = split(bytes, length.checked_mul(4).ok_or_else(corrupt)?)?;
    Ok(raw
        .as_chunks::<4>()
        .0
        .iter()
        .map(|w| u32::from_le_bytes(*w))
        .collect())
}

fn read_floats(bytes: &mut &[u8]) -> Result<Vec<f32>> {
    Ok(read_words(bytes)?.into_iter().map(f32::from_bits).collect())
}
