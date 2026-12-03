//! THE RUN-TIME ASSEMBLY: placements of static surfaces a page made, merged into the levels above
//! them, as the compiler merges an assembly's instances (`dag::assembly`, `build_with_instances`):
//! each placement enters at its part's roots (`RootCover`, kept by the part's cut), carried by its
//! matrix, and the levels above them all are built and paged as any run-time hierarchy (`paged`).
//! Each placement gets back the group that replaces its root, in its part's space (`part_space`):
//! the error and ball the cut hides it by once the merged clusters are fine enough.
use super::{level_settings, paged, Cut};
use crate::dag::assembly::{
    build_with_instances, part_space, Climbed, Instance, PartParent, RootCover,
};
use crate::dag::DagAttributes;
use crate::{CompilerError, Mat4, Result};
use std::ops::Range;
use trillion3d_page_codec::encode::deformation::Deformation;
use trillion3d_page_codec::encode::Attribute;

/// One part of an assembly: the corners and the vertices of its roots among the request's — its
/// corners numbering its own vertices from zero —, the error its roots were made at and the ball
/// around them.
pub struct Part {
    pub corners: Range<usize>,
    pub vertices: Range<usize>,
    pub error: f64,
    pub sphere: [f64; 4],
}

/// An assembly: the cut of the levels above its placements, and for each placement the group that
/// replaces its root in its part's space (`PartParent`), none when nothing does.
pub struct Assembled {
    pub cut: Cut,
    pub parents: Vec<Option<PartParent>>,
}

/// The refusal of a request that does not hold what it names.
fn invalid(reason: &str) -> CompilerError {
    CompilerError::new("INVALID_ASSEMBLY", reason)
}

/// The roots of `part` over the request's `positions`, `indices` and `attributes`: its corners,
/// numbering its own vertices from zero, and its vertices' rows of every column. Refused when the
/// request does not hold them, or a corner names a vertex past the part's.
fn cover_of(part: &Part, (positions, indices, attributes): Request) -> Result<RootCover> {
    let (start, end) = (part.vertices.start, part.vertices.end);
    let rows = |values: &[f32], width: usize| {
        (values.get(start * width..end * width))
            .map(<[f32]>::to_vec)
            .ok_or_else(|| invalid("A part names vertices the request does not hold"))
    };
    let corners = (indices.get(part.corners.clone()))
        .ok_or_else(|| invalid("A part names corners the request does not hold"))?;
    if corners
        .iter()
        .any(|&corner| corner as usize >= end.saturating_sub(start))
    {
        return Err(invalid("A corner names a vertex past its part's"));
    }
    Ok(RootCover {
        positions: rows(positions, 3)?,
        carried: (attributes.iter())
            .map(|a| {
                Ok(Attribute {
                    flag: a.flag,
                    width: a.width,
                    values: rows(&a.values, a.width)?,
                })
            })
            .collect::<Result<_>>()?,
        indices: corners.to_vec(),
        lod_error: part.error,
        sphere: part.sphere,
    })
}

/// The parts' roots as a request carries them: positions, corners and attribute columns.
type Request<'a> = (&'a [f32], &'a [u32], &'a [Attribute]);

/// The assembly of the placements `instances` — each a part's rank and the matrix it stands at, in
/// world space — over the parts' roots: the request's `positions`, `indices` and `attributes`,
/// `parts` naming each one's. A placement whose matrix has no inverse stays out, with no group;
/// fewer than two placements make no assembly.
pub fn assemble(
    request: Request,
    parts: &[Part],
    instances: &[(usize, Mat4)],
) -> Result<Assembled> {
    // A placement whose matrix has no inverse could not be given its group: it stays out.
    let kept: Vec<usize> = (0..instances.len())
        .filter(|&k| part_space(&instances[k].1, 1.0, [0.0; 4]).is_some())
        .collect();
    if kept.len() < 2 {
        return Err(invalid("Fewer than two placements make no assembly"));
    }
    let covers = (parts.iter())
        .map(|part| cover_of(part, request))
        .collect::<Result<Vec<_>>>()?;
    let attributes = request.2;
    let placed = (kept.iter())
        .map(|&k| {
            let (part, matrix) = instances[k];
            let cover = covers
                .get(part)
                .ok_or_else(|| invalid("A placement names no part"))?;
            Ok(Instance { cover, matrix })
        })
        .collect::<Result<Vec<_>>>()?;
    let carried: Vec<&Attribute> = attributes.iter().collect();
    let attributes = DagAttributes { carried: &carried };
    let Climbed { build, parents } = build_with_instances(
        (&[], attributes, &[]),
        &placed,
        level_settings(),
        &|| Ok(()),
    )?;
    let cut = paged(build, (&[], attributes), &Deformation::default(), false)?;
    let mut placed = vec![None; instances.len()];
    for (parent, &k) in parents.iter().zip(&kept) {
        placed[k] =
            parent.and_then(|parent| part_space(&instances[k].1, parent.error, parent.sphere));
    }
    Ok(Assembled {
        cut,
        parents: placed,
    })
}
