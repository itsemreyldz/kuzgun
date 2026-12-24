use super::check_addresses;

#[test]
fn local_transport_rejects_empty_public_and_mixed_answers() {
    let local = "192.168.1.4:80".parse().unwrap();
    let v6 = "[::1]:80".parse().unwrap();
    assert!(check_addresses(&[local, v6]).is_ok());
    assert!(check_addresses(&[]).is_err());
    for address in ["192.0.2.1:80", "[2001:db8::1]:80", "[::ffff:192.0.2.1]:80"] {
        let remote = address.parse().unwrap();
        assert!(check_addresses(&[remote]).is_err());
        assert!(check_addresses(&[local, remote]).is_err());
        assert!(check_addresses(&[remote, v6]).is_err());
    }
}
