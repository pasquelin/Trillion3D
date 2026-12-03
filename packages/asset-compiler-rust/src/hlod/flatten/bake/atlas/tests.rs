//! What an approximated atlas's capture must be for its images to take their own sides.
use super::*;
use crate::hlod::options::{HlodMapSides, APPROXIMATION_FLOORS};

// Behaviour: a capture each image's side divides — a supersampled one, one per map's side — is
// baked; one an image's side does not divide, smaller than one, or with an image of no side is
// refused before any work, never averaged down to another side or by none.
#[test]
fn a_capture_no_image_side_divides_is_refused() {
    let uniform = |captured, side| averaged_whole(captured, &Sides::uniform(side)).is_ok();
    assert!(uniform(1024, 1024) && uniform(6144, 1024) && uniform(4096, 2048));
    let biased = Sides::of(&HlodMapSides::biased(1024, APPROXIMATION_FLOORS));
    assert!(
        averaged_whole(3072, &biased).is_ok(),
        "1024, 512 and 256 divide it"
    );
    for (captured, side) in [(3584, 1024), (3072, 2048), (3072, 4096), (1024, 0)] {
        let refused = averaged_whole(captured, &Sides::uniform(side));
        assert!(
            refused.is_err_and(|e| e.code == "HLOD_ATLAS"),
            "{captured} {side}"
        );
    }
}
