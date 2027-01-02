//! The distance field and the imprints of a cell's actors: the field where their layer allows a distance
//! field (`allowDistanceField`), the imprints whenever the job asks for any, with a field or not, as
//! every mesh's are: from the actors' own level-0 triangles — the mesh the
//! layer built, before its DAG simplifies it — in the world's space, at the settings an HLOD mesh
//! is given (`MeshBuildOptions::hlod_distance_field`: the job's switch, density, finest resolution
//! and two-sidedness, the default resolution scale; `MeshBuildOptions::hlod_imprints`), as one mesh
//! whatever its sections. They ride the cell's first actor to the distance field and the mesh
//! imprints stages (`Actor::field`, `Actor::imprints`, `stage_world_roots`), and their time is the
//! step `distanceField`'s.
use super::*;
use super::{Builder, Spent, DISTANCE_FIELD};
use crate::distance_field::{
    actors_field, field_bytes, scene_bytes, ActorTriangles, DistanceFieldSettings, Placed,
};
use crate::hlod::flatten::merge::Section;
use crate::hlod::flatten::timed;
use crate::imprint_representation::{actors_imprints, PlacedImprints};
use crate::plugins::scene::cancel;
use crate::{HlodBuilder, HlodLayer};

/// A cell's field and imprints.
pub(super) type Representations = (Option<Placed>, Option<PlacedImprints>);

/// The field — when layer `hlod` allows one — and the imprints of the actors `parts` of cell `cell`,
/// as the scene's settings say, their milliseconds added to `spent`. The field of a merged or
/// simplified layer takes one voxel on every axis (`DistanceFieldSettings::even`), that of an
/// approximated one the density asked on each. The imprints are fitted in the box of the field,
/// where there is one.
fn built(
    cell: usize,
    parts: &[ActorTriangles<'_>],
    hlod: &HlodLayer,
    (builder, spent): (&Builder, &mut Spent),
) -> Result<Representations> {
    let mesh_build = builder.o.mesh_build()?;
    let (settings, imprints) = (mesh_build.hlod_distance_field(), mesh_build.hlod_imprints());
    let settings = DistanceFieldSettings {
        even: hlod.builder != HlodBuilder::Approximate,
        ..settings
    };
    let made = timed(&mut spent.ms[DISTANCE_FIELD], || {
        let field = if hlod.allow_distance_field {
            actors_field(cell, parts, &settings)
        } else {
            None
        };
        let imprints = actors_imprints(
            (cell, parts),
            (&imprints, settings.as_if_two_sided),
            (field.as_ref(), &builder.o.cancelled),
        );
        (field, imprints)
    });
    // A build the token stopped holds partial imprints: the job is refused, never written with them.
    cancel::check(&builder.o.cancelled)?;
    Ok(made)
}

/// The field and the imprints of the one mesh `positions`, `indices` that cell `cell` of layer `hlod`
/// makes, wearing a material that draws both faces or not: no field when the layer does not allow a
/// distance field, the imprints all the same.
pub(super) fn mesh_fields(
    (cell, hlod): (usize, &HlodLayer),
    (positions, indices, two_sided): (&[f32], &[u32], bool),
    context: (&Builder, &mut Spent),
) -> Result<Representations> {
    let part = ActorTriangles {
        positions,
        indices,
        two_sided,
        blended: false,
    };
    built(cell, &[part], hlod, context)
}

/// The field and the imprints of the `sections` that cell `cell` of layer `hlod` makes, each wearing
/// its material of the scene — drawing both faces or not, a blended one left out of the field, not
/// of the imprints —: no field when the layer does not allow a distance field, the imprints all the same.
/// Each section comes with its pieces (`merge::sections`), which neither reads.
pub(super) fn sections_fields(
    (cell, hlod): (usize, &HlodLayer),
    sections: &[(Section, Vec<u32>)],
    context: (&Builder, &mut Spent),
) -> Result<Representations> {
    let library = context.0.library;
    let parts: Vec<ActorTriangles<'_>> = (sections.iter())
        .map(|((material, geometry), _)| ActorTriangles {
            positions: &geometry.0,
            indices: &geometry.2,
            two_sided: library.double_sided(*material),
            blended: library.surface(*material).blend,
        })
        .collect();
    built(cell, &parts, hlod, context)
}

/// The bytes the field and the imprints of the actors of the cell whose original objects are `members`
/// hold while they are built, beside what the actors hold: the field's where the layer `hlod`
/// allows one and the job builds one, the imprints' scene where the job asks for imprints — a field and
/// imprints are built one after the other, so the greater of the two. At most the cell's triangles'
/// worth, whatever the actors approximate them by.
pub(super) fn working_bytes(
    instances: &[Instance],
    hlod: &HlodLayer,
    members: &[usize],
    builder: &Builder,
) -> usize {
    let Ok(mesh_build) = builder.o.mesh_build() else {
        return 0;
    };
    let triangles = super::super::place::triangles(instances, members);
    let field = if hlod.allow_distance_field {
        field_bytes(triangles, &mesh_build.hlod_distance_field())
    } else {
        0
    };
    let imprints = if mesh_build.hlod_imprints().builds() {
        scene_bytes(triangles)
    } else {
        0
    };
    field.max(imprints)
}
