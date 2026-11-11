//! The programs the device keeps by a key (`Device::keyed_passes`): the latest asked for, the
//! least recently asked let go first, so a process baking many graphs holds a few programs.

/// Values by their key, the latest asked for last, at most `most` of them.
pub(crate) struct Keyed<T> {
    held: Vec<(String, T)>,
    most: usize,
}

impl<T: Clone> Keyed<T> {
    /// None held yet, at most `most`.
    pub(crate) const fn new(most: usize) -> Self {
        Self {
            held: Vec::new(),
            most,
        }
    }

    /// The value held under `key`, now the latest asked for; none where none is.
    pub(crate) fn get(&mut self, key: &str) -> Option<T> {
        let at = self.held.iter().position(|(known, _)| known == key)?;
        let held = self.held.remove(at);
        let value = held.1.clone();
        self.held.push(held);
        Some(value)
    }

    /// `value` held under `key` as the latest asked for, the least recently asked let go past
    /// `most`; where a value is held under `key` already — made beside this one —, that one, kept.
    pub(crate) fn keep(&mut self, key: &str, value: T) -> T {
        if let Some(held) = self.get(key) {
            return held;
        }
        if self.held.len() == self.most {
            self.held.remove(0);
        }
        self.held.push((key.to_owned(), value.clone()));
        value
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Four held of five kept: the least recently asked goes, a value asked again stays the
    /// latest, and a value kept under a key held already leaves the held one.
    #[test]
    fn the_least_recently_asked_value_goes_past_the_most() {
        let mut keyed = Keyed::new(4);
        for key in ["k0", "k1", "k2", "k3"] {
            assert_eq!(keyed.keep(key, key.to_owned()), key);
        }
        assert_eq!(
            keyed.get("k0").as_deref(),
            Some("k0"),
            "held, now the latest"
        );
        keyed.keep("k4", "k4".to_owned());
        assert_eq!(
            keyed.get("k1"),
            None,
            "k1, the least recently asked, went for k4"
        );
        assert_eq!(
            keyed.get("k0").as_deref(),
            Some("k0"),
            "k0, asked again, stayed"
        );
        assert_eq!(
            keyed.keep("k0", "late".to_owned()),
            "k0",
            "the one held is kept"
        );
        assert_eq!(keyed.get("never"), None);
    }
}
