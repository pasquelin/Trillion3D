use super::*;
use trillion3d_math::geometry::triangle::closest_point;
use trillion3d_math::vector::vec3::point;
use trillion3d_math::vector::vecn::distance2;

/// The quick cut of `mesh`.
fn quick(mesh: &(Vec<f32>, Vec<u32>)) -> Cut {
    wearing(mesh, &[])
}

/// The quick cut of `mesh` carrying `attributes`.
fn wearing(mesh: &(Vec<f32>, Vec<u32>), attributes: &[Attribute]) -> Cut {
    made(mesh, attributes, true).expect("cut")
}

/// The cut of `mesh` carrying `attributes`, the `quick` one or its own.
fn made(
    (positions, indices): &(Vec<f32>, Vec<u32>),
    attributes: &[Attribute],
    quick: bool,
) -> Result<Cut> {
    cut(&Drawn {
        indices,
        positions,
        attributes,
        deformation: &Deformation::default(),
        ordered: false,
        levels: true,
        quick,
    })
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
    // The triangles whose corners meet at the poles are none, as the own cut has it.
    let own = cut_of(&mesh.0, &mesh.1, &Deformation::default(), true, false);
    assert_eq!(triangles_at(&cut, 0), triangles_at(&own, 0));
    assert!(triangles_at(&cut, 0) + 4 * 200 >= mesh.1.len() / 3);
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

/// A mesh whose every triangle is a point draws nothing: both cuts refuse it by the same name.
#[test]
fn a_quick_cut_refuses_a_point_as_the_own_cut() {
    let mesh = (vec![1.0; 9], vec![0, 1, 2]);
    for quick in [true, false] {
        let refused = made(&mesh, &[], quick).err().expect("refused");
        assert_eq!(refused.code, "INVALID_TRIANGLES", "quick {quick}");
    }
}

/// Texture coordinates `of` each vertex of `positions`.
fn texture(positions: &[f32], of: impl Fn(usize, [f32; 3]) -> [f32; 2]) -> Attribute {
    let values = positions.as_chunks::<3>().0.iter().enumerate();
    Attribute {
        flag: trillion3d_page_codec::FLAG_UV,
        width: 2,
        values: values.flat_map(|(v, &p)| of(v, p)).collect(),
    }
}

/// The corners of the roots: each one's place and texture coordinates.
fn roots(cut: &Cut) -> Vec<[([f32; 3], [f32; 2]); 3]> {
    let cover = cut.cover.as_ref().expect("the roots' triangles");
    let (places, uvs) = (&cover.positions, &cover.carried[0].values);
    let corner = |v: u32| {
        let v = v as usize;
        let place = [places[v * 3], places[v * 3 + 1], places[v * 3 + 2]];
        (place, [uvs[v * 2], uvs[v * 2 + 1]])
    };
    (cover.indices.as_chunks::<3>().0.iter())
        .map(|t| t.map(corner))
        .collect()
}

/// A flat ground strays by nothing, so its coarsest level is drawn up close: its texture lies where
/// the source has it. The coordinates of a cell's first vertex at the mean of its places slid it.
#[test]
fn a_texture_laid_evenly_stays_in_place_on_every_level() {
    let mut mesh = grid(64);
    mesh.0
        .as_chunks_mut::<3>()
        .0
        .iter_mut()
        .for_each(|p| p[2] = 0.0);
    let laid = |p: [f32; 3]| [p[0] / 64.0, p[1] / 64.0];
    let cut = wearing(&mesh, &[texture(&mesh.0, |_, p| laid(p))]);
    assert!(!cut.groups.is_empty(), "coarser levels");
    for (p, uv) in roots(&cut).into_iter().flatten() {
        let source = laid(p);
        assert!((uv[0] - source[0]).abs() + (uv[1] - source[1]).abs() < 1e-3);
    }
}

/// A texture wrapped round a ball meets itself at a seam: no triangle takes one corner on each side
/// of it, the whole texture drawn backwards across one cell.
#[test]
fn no_triangle_of_a_level_crosses_a_texture_seam() {
    let rings = 96;
    let mesh = sphere(rings, 1.0);
    let row = rings + 1;
    let uv = texture(&mesh.0, |v, _| {
        [
            (v % row) as f32 / rings as f32,
            (v / row) as f32 / rings as f32,
        ]
    });
    let cut = wearing(&mesh, &[uv]);
    assert!(!cut.groups.is_empty(), "coarser levels");
    for corners in roots(&cut) {
        // At a pole every column meets: its corners name one each.
        if corners.iter().any(|(p, _)| p[1].abs() > 0.85) {
            continue;
        }
        let u = corners.map(|(_, uv)| uv[0]);
        let span =
            u.iter().copied().fold(f32::MIN, f32::max) - u.iter().copied().fold(f32::MAX, f32::min);
        assert!(span < 0.5, "a triangle spans {span} of the texture");
    }
}

/// A value that is not a number is read as the mesh's own cut reads it: the page is not refused.
#[test]
fn a_quick_cut_reads_a_broken_value_as_the_own_cut() {
    let mesh = grid(64);
    let uv = texture(&mesh.0, |v, _| [if v == 70 { f32::NAN } else { 0.5 }, 0.5]);
    assert!(!wearing(&mesh, &[uv]).pages.is_empty());
}

/// Sheets of one triangle each hung across a dense ball: their corners slide along its surface, near
/// other triangles of it, and the sheets with them. The level says how far.
#[test]
fn a_wide_triangle_strays_as_far_as_its_corners_move() {
    let (positions, mut indices) = sphere(64, 1.0);
    let count = positions.len() / 3;
    let sheets: Vec<u32> = (0..40)
        .flat_map(|k| [0, count / 3, 2 * count / 3].map(|far| ((k * 97 + far) % count) as u32))
        .collect();
    indices.extend(&sheets);
    let cut = quick(&(positions.clone(), indices));
    let cover = cut.cover.as_ref().expect("the roots' triangles");
    let error = cut.groups.last().expect("a coarser level").error;
    let places = cover.positions.as_chunks::<3>().0;
    let moved = (sheets.iter())
        .map(|&v| {
            let near = places.iter().map(|&p| {
                let at = p.map(f64::from);
                distance2(point(&positions, v), at).sqrt()
            });
            near.fold(f64::INFINITY, f64::min)
        })
        .fold(0.0, f64::max);
    assert!(moved <= error + 1e-6, "a corner moved {moved} past {error}");
}
