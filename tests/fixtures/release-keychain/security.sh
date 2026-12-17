#!/bin/bash
# Stand-in for /usr/bin/security for the release keychain
# (tests/encephalon-release-keychain.test.ts). It keeps what the real one
# keeps, as files under $FAKE_RELEASE_STATE: the user search list, one path a
# line in `search-list`; a keychain's password on the first line of the
# keychain file; and `<keychain>.unlocked` while that keychain is open.
# `argv` records each start's own arguments, which is where a password must
# never appear; a password given with `-i` arrives on standard input.
# FAKE_FAIL_AT=N fails the Nth command, counted across every start.

state=$FAKE_RELEASE_STATE
printf '%s\n' "$*" >>"$state/argv"

after() {
  local flag=$1
  shift
  while [ $# -gt 0 ]; do
    if [ "$1" = "$flag" ]; then
      printf '%s' "$2"
      return
    fi
    shift
  done
}

run_one() {
  local seen keychain=${!#}
  seen=$(cat "$state/calls" 2>/dev/null)
  seen=$((${seen:-0} + 1))
  echo "$seen" >"$state/calls"
  printf '%s\n' "$1" >>"$state/commands"
  if [ "$seen" = "$FAKE_FAIL_AT" ]; then
    echo "security: $1: failure asked for by the test" >&2
    return 1
  fi
  case "$1" in
  list-keychains)
    local i
    for ((i = 1; i <= $#; i++)); do
      if [ "${!i}" = "-s" ]; then
        printf '%s\n' "${@:i+1}" >"$state/search-list"
        return 0
      fi
    done
    while IFS= read -r entry; do
      [ -n "$entry" ] && printf '    "%s"\n' "$entry"
    done <"$state/search-list"
    ;;
  create-keychain)
    printf '%s\n' "$(after -p "$@")" >"$keychain"
    : >"$keychain.unlocked"
    printf '%s\n' "$keychain" >>"$state/search-list"
    ;;
  unlock-keychain)
    if [ "$(head -n 1 "$keychain" 2>/dev/null)" != "$(after -p "$@")" ]; then
      echo "security: SecKeychainUnlock $keychain: The user name or passphrase you entered is not correct." >&2
      return 51
    fi
    : >"$keychain.unlocked"
    ;;
  lock-keychain)
    rm -f "$keychain.unlocked"
    ;;
  import)
    [ -e "$(after -k "$@").unlocked" ] && [ "$(cat "$2")" = "pkcs12 under $(after -P "$@")" ] || {
      echo "security: SecKeychainItemImport: User interaction is not allowed." >&2
      return 1
    }
    printf 'identity\n' >>"$(after -k "$@")"
    ;;
  export)
    grep -qx identity "$(after -k "$@")" || return 1
    printf 'pkcs12 under %s\n' "$(after -P "$@")" >"$(after -o "$@")"
    ;;
  delete-identity)
    grep -vx identity "$keychain" >"$keychain.rest"
    mv "$keychain.rest" "$keychain"
    ;;
  find-identity)
    grep -qx identity "$keychain" &&
      printf '  1) 3F2A9C1D5B7E4F60A1B2C3D4E5F60718293A4B5C "Developer ID Application: MAXIMILIAN COOK (5LX3D99YFX)"\n     1 valid identities found\n'
    ;;
  esac
  return 0
}

if [ "$1" = "-i" ]; then
  # The real one can end with status 0 after a command it read failed.
  while IFS= read -r line; do
    eval "set -- $line"
    run_one "$@"
  done
  exit 0
fi
run_one "$@"
