use super::verify;
use crate::extensions::Store;
use std::fs;

// Public synthetic vectors with the same one-file manifest ZIP. No private keys.
#[test]
fn signed_archives_require_integrity_and_a_matching_developer() {
    for data in [include_bytes!("ec.bin").as_slice(), include_bytes!("rsa.bin").as_slice()] {
        let start = verify(data).expect("valid signed test package");
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("test.crx");
        fs::write(&file, data).unwrap();
        let store = Store::new(dir.path());
        assert_eq!(store.stage(&file).unwrap().name, "CRX test");
        for i in [0, 4, 8, 12, 24, start - 25, start - 1, start + 60, data.len() - 1] {
            let mut changed = data.to_vec();
            changed[i] ^= 1;
            assert!(verify(&changed).is_none(), "mutation at {i}");
            fs::write(&file, changed).unwrap();
            assert!(store.stage(&file).is_err());
        }
        for end in [0, 8, 11, start - 1, start, data.len() - 1] {
            assert!(verify(&data[..end]).is_none());
        }
    }
    assert!(verify(include_bytes!("wrong-id.bin")).is_none());
}
