use super::*;

const PASSWORD: &[u8] = b"Zq7!mTr-4Vx-uzun";

fn texts(split: &Split) -> Vec<&str> {
    split.shares.iter().map(|s| s.as_str()).collect()
}

#[test]
fn any_two_of_three_parts_give_the_password_back() {
    let made = split(PASSWORD, 2, 3).unwrap();
    let parts = texts(&made);
    assert_eq!(parts.len(), 3);
    for pair in [[0, 1], [0, 2], [1, 2], [2, 0]] {
        let got = join(&made.file, &[parts[pair[0]], parts[pair[1]]]).unwrap();
        assert_eq!(got.as_slice(), PASSWORD);
    }
    assert_eq!(join(&made.file, &parts).unwrap().as_slice(), PASSWORD);
    assert_eq!(info(&made.file).unwrap(), (2, 3));
}

#[test]
fn three_of_five_needs_three() {
    let made = split(PASSWORD, 3, 5).unwrap();
    let parts = texts(&made);
    assert_eq!(join(&made.file, &[parts[4], parts[1], parts[3]]).unwrap().as_slice(), PASSWORD);
    assert_eq!(join(&made.file, &parts[..2]).unwrap_err().to_string(), Error::InvalidInput(TOO_FEW).to_string());
    // The same part twice is still one part.
    assert!(join(&made.file, &[parts[0], parts[0], parts[1]]).is_err());
}

#[test]
fn a_part_is_easy_to_write_down_and_forgiving_to_type() {
    let made = split(PASSWORD, 2, 2).unwrap();
    let parts = texts(&made);
    let groups: Vec<&str> = parts[0].split('-').collect();
    assert_eq!(groups[0], "KZ");
    assert_eq!(groups.len(), 17);
    assert!(groups[1..].iter().all(|g| g.len() == 4));
    // Lower case, spaces instead of dashes, and the letters people confuse with digits.
    let typed = parts[0].to_lowercase().replace('-', " ").replace('0', "o").replace('1', "l");
    assert_eq!(join(&made.file, &[&typed, parts[1]]).unwrap().as_slice(), PASSWORD);
}

#[test]
fn a_typo_and_a_part_of_another_set_are_told_apart() {
    let made = split(PASSWORD, 2, 3).unwrap();
    let parts = texts(&made);
    let mut typo: Vec<char> = parts[0].chars().collect();
    let at = typo.len() - 12;
    typo[at] = if typo[at] == 'A' { 'B' } else { 'A' };
    let typo: String = typo.into_iter().collect();
    assert_eq!(join(&made.file, &[&typo, parts[1]]).unwrap_err().to_string(), Error::InvalidInput(MISTYPED).to_string());

    let other = split(PASSWORD, 2, 3).unwrap();
    let foreign = texts(&other);
    assert_eq!(join(&made.file, &foreign[..2]).unwrap_err().to_string(), Error::InvalidInput(OTHER_SET).to_string());
    assert!(join(&made.file, &["merhaba", parts[1]]).is_err());
}

#[test]
fn the_file_and_a_single_part_reveal_nothing() {
    let made = split(PASSWORD, 2, 3).unwrap();
    assert!(!made.file.windows(5).any(|w| w == &PASSWORD[..5]));
    let mut tampered = made.file.clone();
    *tampered.last_mut().unwrap() ^= 1;
    let parts = texts(&made);
    assert!(join(&tampered, &parts[..2]).is_err());
    assert!(join(&made.file[..4], &parts[..2]).is_err());
}

#[test]
fn only_sensible_schemes_are_made() {
    for (threshold, total) in [(1, 3), (4, 3), (2, 9), (0, 0)] {
        assert!(split(PASSWORD, threshold, total).is_err(), "{threshold} of {total}");
    }
}

#[test]
fn the_field_arithmetic_has_inverses() {
    for a in 1..=255u8 {
        assert_eq!(multiply(a, inverse(a)), 1, "{a}");
    }
    // The worked example of the AES specification, which uses the same field.
    assert_eq!(multiply(0x57, 0x83), 0xc1);
}
