use super::*;
use trillion3d_math::geometry::triangle::closest_point;
use trillion3d_math::vector::vec3::point;
use trillion3d_math::vector::vecn::distance2;

/// The quick cut of `mesh`.
fn quick((positions, indices): &(Vec<f32>, Vec<u32>)) -> Cut {
    cut(&Drawn {
        indices,
        positions,
        attributes: &[],
        deformation: &Deformation::default(),
        ordered: false,
        levels: true,
        quick: true,
    })
    .expect("cut")
}

/// A ball of `n` rings of `n` sides, its surface pushed in and out.
fn rock(n: usize) -> (Vec<f32>, Vec<u32>) {
    let (mut positions, indices) = sphere(n, 1.0);
    for p in positions.as_chunks_mut::<3>().0 {
        let push = 1.0 + 0.05 * (p[0] * 9.0).sin() * (p[1] * 7.0).cos();
        p.iter_mut().for_each(|x| *x *= push);
    }
    (positions, indices)
}

/// Level 0 is the source whole, and each level above draws at most half of the one below.
#[test]
fn a_quick_cut_holds_every_source_triangle_then_ever_fewer() {
    let mesh = rock(200);
    let cut = quick(&mesh);
    assert_eq!(triangles_at(&cut, 0), mesh.1.len() / 3);
    let levels = cut.groups.len() + 1;
    assert!(levels > 3, "{levels} levels");
    for level in 1..levels {
        assert!(triangles_at(&cut, level) * 2 <= triangles_at(&cut, level - 1));
    }
}

/// Every page of a level is replaced by the one group above it, at one error and one ball: no two
/// levels of the mesh are ever drawn side by side, whose border would open.
#[test]
fn a_level_of_a_quick_cut_is_replaced_whole() {
    let cut = quick(&rock(120));
    let mut error = 0.0;
    for (rank, group) in cut.groups.iter().enumerate() {
        assert!(group.error > error, "a coarser level strays farther");
        error = group.error;
        for (at, page) in cut.pages.iter().enumerate() {
            let cluster = &page.cluster;
            assert_eq!(cluster.level == rank, group.children.contains(&at));
            assert_eq!(cluster.level == rank + 1, group.outputs.contains(&at));
            if cluster.level == rank {
                assert_eq!(cluster.parent_error, group.error);
                assert_eq!(cluster.parent_sphere, group.sphere);
            }
            if cluster.level == rank + 1 {
                assert_eq!(cluster.lod_error, group.error);
                assert_eq!(cluster.sphere, group.sphere);
            }
        }
    }
}

/// The error a level says holds: no source vertex lies farther from the triangles it draws.
#[test]
fn a_level_of_a_quick_cut_strays_no_farther_than_it_says() {
    let mesh = rock(48);
    let cut = quick(&mesh);
    let cover = cut.cover.as_ref().expect("the roots' triangles");
    let error = cut.groups.last().expect("a coarser level").error;
    for v in 0..mesh.0.len() / 3 {
        let p = point(&mesh.0, v as u32);
        let nearest = (cover.indices.as_chunks::<3>().0.iter())
            .map(|t| {
                let [a, b, c] = [t[0], t[1], t[2]].map(|c| point(&cover.positions, c));
                distance2(p, closest_point(p, a, b, c)).sqrt()
            })
            .fold(f64::INFINITY, f64::min);
        assert!(nearest <= error + 1e-6, "{nearest} past {error}");
    }
}

/// The clusters are runs along a curve, few and small: half full at least, and each about the size
/// its share of the surface takes.
#[test]
fn the_clusters_of_a_quick_cut_are_full_and_compact() {
    let mesh = rock(200);
    let cut = quick(&mesh);
    let clusters: Vec<_> = (cut.pages.iter())
        .filter(|page| page.cluster.level == 0)
        .collect();
    let full = mesh.1.len() / 3 / CAPS.triangles;
    assert!(clusters.len() <= full * 2, "{} of {full}", clusters.len());
    let spans = clusters.iter().map(|page| page.cluster.sphere[3]);
    let mean = spans.sum::<f64>() / clusters.len() as f64;
    // A disc of the ball's surface shared out evenly.
    let even = (4.0 / clusters.len() as f64).sqrt();
    assert!(mean <= even * 2.5, "{mean} for {even}");
}

/// A mesh with no extent has its source alone.
#[test]
fn a_quick_cut_of_a_point_keeps_one_level() {
    let cut = quick(&(vec![1.0; 9], vec![0, 1, 2]));
    assert!(cut.groups.is_empty());
}
