use std::fs;
use std::ops::Deref;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static NEXT_FIXTURE_ID: AtomicU64 = AtomicU64::new(0);

/// A test's scratch folder, erased with its guard: when the test ends, and when an assertion fails
/// and takes the test with it. It reads as the path it holds.
#[derive(Debug)]
pub(crate) struct Scratch(PathBuf);

impl Deref for Scratch {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}

impl AsRef<Path> for Scratch {
    fn as_ref(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if let Err(error) = fs::remove_dir_all(&self.0) {
            if !std::thread::panicking() {
                eprintln!("scratch folder {} not erased: {error}", self.0.display());
            }
        }
    }
}

/// Each fixture owns its directory, even when concurrent calls share a clock tick.
pub(crate) fn scratch(prefix: &str, tag: &str) -> Scratch {
    scratch_at(prefix, tag, now_nanos())
}

fn now_nanos() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("clock")
        .as_nanos()
}

fn scratch_at(prefix: &str, tag: &str, stamp: u128) -> Scratch {
    let dir = std::env::temp_dir().join(format!(
        "trillion3d-{prefix}-{tag}-{}-{stamp}-{}",
        std::process::id(),
        NEXT_FIXTURE_ID.fetch_add(1, Ordering::Relaxed),
    ));
    fs::create_dir(&dir).expect("new temp dir");
    Scratch(dir)
}

#[test]
fn concurrent_fixtures_at_the_same_timestamp_own_distinct_directories() {
    let stamp = now_nanos();
    let roots = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..4)
            .map(|_| {
                scope.spawn(|| {
                    (0..8)
                        .map(|_| scratch_at("fixture", "same-tick", stamp))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|worker| worker.join().expect("fixture worker"))
            .collect::<Vec<_>>()
    });
    let unique: std::collections::HashSet<&Path> = roots.iter().map(|root| &**root).collect();
    assert_eq!(
        unique.len(),
        roots.len(),
        "fixtures must never share a directory"
    );
    let paths: Vec<PathBuf> = roots.iter().map(|root| root.to_path_buf()).collect();
    drop(roots);
    for path in &paths {
        assert!(
            !path.exists(),
            "each guard erases its own folder: {}",
            path.display()
        );
    }
}
