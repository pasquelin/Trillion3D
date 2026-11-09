//! The geometry of a stored actor: its build — its clusters and groups, the positions and the
//! attributes they index, the boxes its pages' grid was set by (`Built`) — and a voxel actor's
//! pages, every number as it is held.
use super::super::Built;
use crate::dag::{DagCluster, DagGroup};
use crate::support::derived::record::{Fields, Record};
use crate::voxel::VoxelPage;
use trillion3d_page_codec::bits::grid::Extent;
use trillion3d_page_codec::encode::Attribute;

fn write_cluster(record: &mut Record, cluster: &DagCluster) {
    record.u32s(&cluster.indices);
    record.size(cluster.level);
    record.f64(cluster.lod_error);
    record.f64(cluster.parent_error);
    cluster.sphere.iter().for_each(|&v| record.f64(v));
    record.option(cluster.whole_box, |record, (low, high)| {
        low.iter().chain(&high).for_each(|&v| record.f64(v));
    });
    cluster.parent_sphere.iter().for_each(|&v| record.f64(v));
    record.u32(cluster.source_rank);
    record.option(cluster.group, Record::size);
    record.option(cluster.source, Record::size);
}

fn read_cluster(fields: &mut Fields) -> Option<DagCluster> {
    Some(DagCluster {
        indices: fields.u32s()?,
        level: fields.size()?,
        lod_error: fields.f64()?,
        parent_error: fields.f64()?,
        sphere: fields.array(Fields::f64)?,
        whole_box: fields
            .option(|fields| Some((fields.array(Fields::f64)?, fields.array(Fields::f64)?)))?,
        parent_sphere: fields.array(Fields::f64)?,
        source_rank: fields.u32()?,
        group: fields.option(Fields::size)?,
        source: fields.option(Fields::size)?,
    })
}

fn write_group(record: &mut Record, group: &DagGroup) {
    record.size(group.level);
    record.f64(group.error);
    group.sphere.iter().for_each(|&v| record.f64(v));
    record.sizes(&group.children);
    record.sizes(&group.outputs);
}

fn read_group(fields: &mut Fields) -> Option<DagGroup> {
    Some(DagGroup {
        level: fields.size()?,
        error: fields.f64()?,
        sphere: fields.array(Fields::f64)?,
        children: fields.sizes()?,
        outputs: fields.sizes()?,
    })
}

/// `attributes`: each one's flag, width and values.
pub(super) fn write_attributes(record: &mut Record, attributes: &[Attribute]) {
    record.size(attributes.len());
    for attribute in attributes {
        record.u32(attribute.flag);
        record.size(attribute.width);
        record.f32s(&attribute.values);
    }
}

fn read_attribute(fields: &mut Fields) -> Option<Attribute> {
    Some(Attribute {
        flag: fields.u32()?,
        width: fields.size()?,
        values: fields.f32s()?,
    })
}

fn read_extent(fields: &mut Fields) -> Option<Extent> {
    Some(Extent {
        low: fields.array(Fields::f32)?,
        high: fields.array(Fields::f32)?,
        finest: fields.flag()?,
    })
}

/// An actor's build, whole.
pub(super) fn write_built(record: &mut Record, built: &Built) {
    let ((clusters, groups), positions, carried, extents) = built;
    record.size(clusters.len());
    clusters
        .iter()
        .for_each(|cluster| write_cluster(record, cluster));
    record.size(groups.len());
    groups.iter().for_each(|group| write_group(record, group));
    record.f32s(positions);
    write_attributes(record, carried);
    record.size(extents.len());
    for extent in extents {
        extent
            .low
            .iter()
            .chain(&extent.high)
            .for_each(|&v| record.f32(v));
        record.flag(extent.finest);
    }
}

/// The build `write_built` wrote.
pub(super) fn read_built(fields: &mut Fields) -> Option<Built> {
    let clusters = fields.list(1, read_cluster)?;
    let groups = fields.list(1, read_group)?;
    let positions = fields.f32s()?;
    let carried = fields.list(1, read_attribute)?;
    let extents = fields.list(1, read_extent)?;
    Some(((clusters, groups), positions, carried, extents))
}

/// A voxel actor's pages: each one's bytes, bricks, voxels and box.
pub(super) fn write_voxels(record: &mut Record, pages: &[VoxelPage]) {
    record.size(pages.len());
    for page in pages {
        record.bytes(&page.bytes);
        record.size(page.bricks);
        record.size(page.voxels);
        page.low
            .iter()
            .chain(&page.high)
            .for_each(|&v| record.f64(v));
    }
}

/// The pages `write_voxels` wrote.
pub(super) fn read_voxels(fields: &mut Fields) -> Option<Vec<VoxelPage>> {
    fields.list(1, |fields| {
        Some(VoxelPage {
            bytes: fields.bytes()?,
            bricks: fields.size()?,
            voxels: fields.size()?,
            low: fields.array(Fields::f64)?,
            high: fields.array(Fields::f64)?,
        })
    })
}
