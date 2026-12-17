#!/bin/bash
# Stand-in for /usr/bin/codesign for the release keychain's test signature
# (tests/encephalon-release-keychain.test.ts). Like the real one, it signs
# only with an unlocked keychain that is on the user search list.
# FAKE_CODESIGN_FAILS=1 makes every signature fail.

state=$FAKE_RELEASE_STATE
[ "$1" = "--sign" ] || exit 0
keychain=$4
if [ "$FAKE_CODESIGN_FAILS" = "1" ] || [ ! -e "$keychain.unlocked" ] ||
  ! grep -qxF -- "$keychain" "$state/search-list" || ! grep -qx identity "$keychain"; then
  echo "error: The specified item could not be found in the keychain." >&2
  exit 1
fi
: >"$state/signed"
