#!/bin/bash
# Stand-in for /usr/bin/security on a keychain holding the Developer ID
# identity and one more, in the words the real `find-identity` prints
# (tests/encephalon-release-keychain.test.ts). Any other command is refused.

[ "$1" = "find-identity" ] || exit 1
cat <<'LIST'

Policy: X.509 Basic
  Matching identities
  1) 3F2A9C1D5B7E4F60A1B2C3D4E5F60718293A4B5C "Developer ID Application: MAXIMILIAN COOK (5LX3D99YFX)"
  2) 9D8C7B6A5F4E3D2C1B0A99887766554433221100 "Apple Development: max@example.com (7HQ2K9WX3D)"
     2 identities found

  Valid identities only
  1) 3F2A9C1D5B7E4F60A1B2C3D4E5F60718293A4B5C "Developer ID Application: MAXIMILIAN COOK (5LX3D99YFX)"
  2) 9D8C7B6A5F4E3D2C1B0A99887766554433221100 "Apple Development: max@example.com (7HQ2K9WX3D)"
     2 valid identities found
LIST
