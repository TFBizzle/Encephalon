#!/bin/bash
# Stand-in for /usr/bin/xcrun for `notarytool store-credentials`
# (tests/encephalon-release-keychain.test.ts): records its arguments, and what
# the key file and the keychain looked like while it ran.

state=$FAKE_RELEASE_STATE
printf '%s\n' "$*" >"$state/xcrun-argv"
while [ $# -gt 0 ]; do
  [ "$1" = "--key" ] && cp "$2" "$state/xcrun-key"
  [ "$1" = "--keychain" ] && [ -e "$2.unlocked" ] && : >"$state/xcrun-saw-unlocked"
  shift
done
exit 0
