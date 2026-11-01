//! A voxel's rays on the ray tree against the scene's own tree: the same signed distance, bit for
//! bit, two-sided triangles and all.
use super::*;
use crate::distance_field::samples::directions;
use crate::hlod::flatten::bake::tree::tests::{soups, Rng};

/// The scene of `soup` (metres), every third triangle two-sided, with nothing left out.
fn scene_of(soup: &[f32]) -> Option<Scene> {
    let count = soup.len() / 9;
    let flags = (0..count).map(|t| t % 3 == 0).collect();
    let kept: Vec<usize> = (0..count).collect();
    Scene::of_triangles(soup, flags, &kept, false)
}

// Behaviour: a scene with no triangle to query is none, so no voxel ever walks an empty tree.
#[test]
fn a_scene_of_no_triangle_is_none() {
    assert!(scene_of(&[]).is_none());
    assert!(scene_of(&[1.0; 9]).is_none());
}

// Behaviour: a voxel measures the same on the ray tree as on the scene's tree, two-sided triangles
// neither counted nor stopping the rays differently, inside, outside and past the band.
#[test]
fn the_ray_tree_measures_what_the_scenes_tree_does() {
    let (rays, mut rng) = (directions(), Rng(47));
    for soup in soups() {
        let (walked, plain) = (
            scene_of(&soup).expect("a scene"),
            scene_of(&soup).expect("a scene"),
        );
        walked.cast.store(usize::MAX / 2, Ordering::Relaxed);
        let (low, high) = (walked.low, walked.high);
        let volume = (low.map(|v| v - 50.0), high.map(|v| v + 50.0));
        for _ in 0..1500 {
            let at = [0, 1, 2].map(|k| rng.between(volume.0[k], volume.1[k]));
            let trace = rng.between(20.0, 600.0);
            plain.cast.store(0, Ordering::Relaxed);
            let measured = walked.signed_distance(at, trace, (&rays, volume));
            let expected = plain.signed_distance(at, trace, (&rays, volume));
            assert_eq!(measured.to_bits(), expected.to_bits(), "{at:?} {trace}");
        }
        // A scene of one leaf has no walk to shorten.
        assert_eq!(walked.ray_tree.get().is_some(), walked.tree.nodes.len() > 1);
        assert!(plain.ray_tree.get().is_none());
    }
}

// Behaviour: the ray tree comes once the rays cast have paid for it, never on a scene of one leaf,
// and rays along other directions than the ones it was built for keep to the scene's tree.
#[test]
fn the_ray_tree_is_built_when_paid_for_and_for_its_directions_alone() {
    let soup = soups().swap_remove(3);
    let scene = scene_of(&soup).expect("a scene");
    let rays = directions();
    assert!(scene.ray_tree(&rays).is_none());
    scene.cast.store(
        RAYS_PER_TRIANGLE * scene.tree.order.len(),
        Ordering::Relaxed,
    );
    assert!(scene.ray_tree(&rays).is_some());
    assert!(scene.ray_tree(&rays[1..]).is_none());
    let single = scene_of(&soups()[0]).expect("a scene");
    single.cast.store(usize::MAX / 2, Ordering::Relaxed);
    assert!(single.ray_tree(&rays).is_none());
}
