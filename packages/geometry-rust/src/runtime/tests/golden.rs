//! The run-time cut of dense meshes, held bit for bit: every page's cluster, bytes and bounds,
//! every group and the culling hierarchy and roots over them, fingerprinted (`fingerprint`). A
//! change that moves one bit of the simplifier's output changes the fingerprint; a faster
//! simplifier keeps it.
use super::*;
use crate::testing::exact::{
    bumpy_sphere, fingerprint, leaves, normals_of, torus_knot, wavy_sheet,
};
use trillion3d_page_codec::{FLAG_NORMAL, FLAG_UV};

/// The fingerprint of the cut of `positions` and `indices` with its levels, carrying `attributes`.
fn cut_fingerprint(positions: &[f32], indices: &[u32], attributes: &[Attribute]) -> u64 {
    let cut = cut(&Drawn {
        indices,
        positions,
        attributes,
        deformation: &Deformation::default(),
        ordered: false,
        levels: true,
        quick: false,
    })
    .expect("cut");
    assert!(!cut.groups.is_empty(), "no coarser level");
    let pages: Vec<_> = (cut.pages.iter())
        .map(|p| (&p.cluster, &p.page, p.start))
        .collect();
    fingerprint(&(pages, &cut.groups, &cut.culling, &cut.cover))
}

/// A normal a vertex, as the page carries it.
fn normals(values: Vec<f32>) -> Attribute {
    Attribute {
        flag: FLAG_NORMAL,
        width: 3,
        values,
    }
}

#[test]
fn the_cut_of_a_bumpy_sphere_with_seams_holds_its_bits() {
    let ((positions, indices), normal, uvs) = bumpy_sphere(48, 1.5, 0.08);
    let uv = Attribute {
        flag: FLAG_UV,
        width: 2,
        values: uvs,
    };
    let found = cut_fingerprint(&positions, &indices, &[normals(normal), uv]);
    assert_eq!(found, 0x8642_4493_1244_94a0, "{found:#018x}");
}

#[test]
fn the_cut_of_a_torus_knot_holds_its_bits() {
    let (positions, indices) = torus_knot(512, 20, 0.35);
    let normal = normals(normals_of(&positions, &indices));
    let found = cut_fingerprint(&positions, &indices, &[normal]);
    assert_eq!(found, 0x7d93_af9d_441b_542d, "{found:#018x}");
}

#[test]
fn the_cut_of_an_open_sheet_holds_its_bits() {
    let (positions, indices) = wavy_sheet(110, 30.0);
    let found = cut_fingerprint(&positions, &indices, &[]);
    assert_eq!(found, 0x63ca_b4f5_125d_98ff, "{found:#018x}");
}

#[test]
fn the_cut_of_separate_leaves_holds_its_bits() {
    let (positions, indices) = leaves(3000, 4.0, 7);
    let normal = normals(normals_of(&positions, &indices));
    let found = cut_fingerprint(&positions, &indices, &[normal]);
    assert_eq!(found, 0x54d3_b47b_6acb_ab0c, "{found:#018x}");
}
