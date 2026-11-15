//! The build of an actor's mesh (`build`): its DAG, as a primitive's is built, or its exact
//! clusters alone.
use super::*;
use crate::compiler::primitive::MeshShaping;
use crate::dag::{
    build_dag, CellBox, DagAttributes, DagBuild, DagSettings, DagStrategy, InputRules,
};

/// An actor's mesh: its positions, the attributes it carries and its triangles.
type Geometry = (Vec<f32>, Vec<Attribute>, Vec<u32>);

/// The box `cell` as the DAG reads it, in single precision.
fn cell_box(cell: &Box6) -> CellBox {
    let corner = |at: usize| [0, 1, 2].map(|axis| cell[at + axis] as f32);
    (corner(0), corner(3))
}

/// One build of `positions`, `carried` and `indices`: the DAG, its groups and the arrays its
/// clusters index — the actor's, followed by every vertex the DAG's solves placed (`Grown`) —; with
/// no `dag` (a layer's `clusterDag` off), its exact clusters alone, one level, each a root: the
/// mesh drawn whole at every distance. `shaping` is how the mesh keeps its shape and what its
/// finest level keeps — its layer's `meshBuild` (`HlodLayer::mesh_build`) —, kept as a primitive's
/// is (`compiler/primitive/dag.rs`): the rules every solve keeps, the near-collapsed triangles
/// dropped or not, the finest detail cut away (`dag::cut_finest`), the border a cut made of each
/// source it merges, `pieces`, kept on its own box where it spans enough of the mesh, and on the
/// faces of the box of the cell a merged mesh stands for, `cell` (`dag::cut_border`), its frames
/// as made (`InputRules::as_made`): an HLOD builder's mesh, or an object's level 0, built. Every
/// error a group records is at least `deviation`, how far the mesh stands off the sources it
/// stands for (`floored`).
pub(super) fn build(
    (geometry, (pieces, cell, deviation)): (Geometry, (&[u32], Option<&Box6>, f64)),
    (builder, dag, shaping): (&Builder, bool, &MeshShaping),
) -> Result<Built> {
    let (positions, carried, indices) = geometry;
    let strategy = match dag {
        true => DagStrategy::QemEndpoints,
        false => DagStrategy::ExactClusters,
    };
    let settings = DagSettings {
        rules: shaping.rules(),
        drop_near_collapsed: shaping.drop_near_collapsed,
        input: InputRules::as_made(),
        pieces,
        cell: cell.map(cell_box),
        ..DagSettings::from(strategy)
    };
    let refs: Vec<&Attribute> = carried.iter().collect();
    let attributes = DagAttributes { carried: &refs };
    let DagBuild {
        mut clusters,
        mut groups,
        grown,
        indices: level0,
        ..
    } = build_dag(
        &positions,
        attributes,
        &indices,
        settings,
        builder.checkpoint,
    )?;
    let (positions, carried) = grown.map_or((positions, carried), |g| (g.positions, g.carried));
    let extents = crate::dag::cut_finest(
        shaping.trim,
        (&mut clusters, &mut groups),
        &positions,
        &level0,
    );
    floored((&mut clusters, &mut groups), deviation);
    Ok(((clusters, groups), positions, carried, extents))
}

/// Every error the groups of `dag` record — each group's own, the error of each cluster it made,
/// the parent error of each cluster it replaces — raised to `deviation`: a coarser level of a
/// mesh standing `deviation` off its sources is never nearer them than the mesh itself, and the
/// engine draws it only where that error does not show. A leaf's own error stays zero: nothing
/// finer stands in for it, and a leaf is drawn wherever its parent's error shows
/// (`cut/readiness.ts`, `isChildReady`).
fn floored((dag, groups): (&mut [DagCluster], &mut [DagGroup]), deviation: f64) {
    for group in groups.iter_mut() {
        group.error = group.error.max(deviation);
    }
    for cluster in dag.iter_mut() {
        if cluster.source.is_some() {
            cluster.lod_error = cluster.lod_error.max(deviation);
        }
        cluster.parent_error = cluster.parent_error.max(deviation);
    }
}
