#!/bin/bash
# Snapshot Infinitary's record into a dated folder inside an encrypted disk image.
# Usage: backup-now.sh [snapshot-name]
#        backup-now.sh --seal [plain-folder]
# A snapshot holds sign-ins, so it is written only inside the image (AES-256, a sparse bundle), which is
# opened for the run and closed when the run ends. Reads Infinitary's folder and never writes there.
# The databases are copied with SQLite's backup API and checked with PRAGMA integrity_check.
# Re-run with an explicit name to take the same snapshot again (step 1's check and the baseline).
# --seal creates the image when it is missing, then moves every snapshot folder of plain-folder
# (default ~/Encephalon-backups) into it: copy, compare by checksum, and only then delete the plain copy.
# The passphrase is asked on the terminal, or read from standard input's first line when that is not one.
# It is never given as an argument and never saved, the keychain included: nothing but the person holds it.
set -euo pipefail
umask 077

SRC="$HOME/Library/Application Support/infinitary"
IMAGE="${ENCEPHALON_BACKUP_IMAGE:-$HOME/Encephalon-backups.sparsebundle}"
VOLUME="Encephalon-backups"
STAMP="$(date +%Y-%m-%d-%H%M%S)"

case "$IMAGE" in
  "$SRC"|"$SRC"/*) echo "refusing: the image is inside Infinitary's folder" >&2; exit 1 ;;
esac

PASS=""
MNT=""

# confirm: yes asks twice on a terminal, for a passphrase being set.
read_passphrase() {
  local again
  if [ -t 0 ]; then
    read -rs -p "Passphrase for $(basename "$IMAGE"): " PASS; echo >&2
    if [ "${1:-}" = "confirm" ]; then
      read -rs -p "Passphrase again: " again; echo >&2
      [ "$PASS" = "$again" ] || { echo "refusing: the two passphrases differ" >&2; exit 1; }
    fi
  else
    IFS= read -r PASS || true
  fi
  [ -n "$PASS" ] || { echo "refusing: empty passphrase" >&2; exit 1; }
}

# Runs on every exit, so a run that stops partway still leaves its copy readable by its owner alone.
close_image() {
  if [ -n "$MNT" ]; then
    chmod -R go-rwx "$MNT" 2>/dev/null || true
    hdiutil detach -quiet "$MNT" || hdiutil detach -quiet -force "$MNT" || true
    rmdir "$MNT" 2>/dev/null || true
    MNT=""
  fi
}

# Mounted under the person's own temporary folder and hidden from Finder: the open volume is plain to
# every program of this account, so it stays open only for the run.
open_image() {
  MNT="$(mktemp -d "${TMPDIR:-/tmp}/encephalon-backups.XXXXXX")"
  trap close_image EXIT
  if ! printf '%s' "$PASS" | hdiutil attach -quiet -stdinpass -nobrowse -owners on -mountpoint "$MNT" "$IMAGE"; then
    rmdir "$MNT" 2>/dev/null || true
    MNT=""
    echo "could not open $IMAGE: wrong passphrase, or the image is already open" >&2
    exit 5
  fi
}

seal() {
  local plain="${1:-$HOME/Encephalon-backups}" moved=0 d name
  [ -d "$plain" ] || { echo "refusing: $plain is not a folder" >&2; exit 1; }
  if [ -e "$IMAGE" ]; then
    read_passphrase
  else
    read_passphrase confirm
    # 100g is the most the image may grow to; a sparse bundle takes only the room its files use.
    printf '%s' "$PASS" | hdiutil create -quiet -type SPARSEBUNDLE -fs APFS -volname "$VOLUME" -size 100g -encryption AES-256 -stdinpass "$IMAGE"
    echo "created $IMAGE"
  fi
  open_image
  for d in "$plain"/*/; do
    [ -d "$d" ] || continue
    name="$(basename "$d")"
    if [ -e "$MNT/$name" ]; then echo "refusing: $name is already in the image; $d left as it is" >&2; exit 1; fi
    rsync -a "$d" "$MNT/$name.partial/"
    # A second pass that reads both sides whole: any file whose content or attributes differ is listed.
    if [ -n "$(rsync -a --checksum --dry-run --itemize-changes "$d" "$MNT/$name.partial/")" ]; then
      echo "COPY DIFFERS: $name; the plain copy is left as it is" >&2; exit 6
    fi
    mv "$MNT/$name.partial" "$MNT/$name"
    chmod -R go-rwx "$MNT/$name"
    rm -rf "$d"
    moved=$((moved + 1))
    echo "sealed: $name"
  done
  rmdir "$plain" 2>/dev/null || echo "kept $plain: it still holds files that are not snapshot folders"
  close_image
  echo "sealed $moved snapshot(s) in $IMAGE"
}

if [ "${1:-}" = "--seal" ]; then
  seal "${2:-}"
  exit 0
fi

NAME="${1:-infinitary-$STAMP}"
case "$NAME" in
  */*|.|..|"") echo "refusing: the snapshot's name is a folder name inside the image, not a path" >&2; exit 1 ;;
esac
if [ ! -e "$IMAGE" ]; then
  echo "refusing: no encrypted image at $IMAGE; create it with: $0 --seal" >&2
  exit 1
fi
read_passphrase
open_image
DEST="$MNT/$NAME"
if [ -e "$DEST" ]; then echo "refusing: $NAME already exists in the image" >&2; exit 1; fi

mkdir -p "$DEST/infinitary"
chmod 700 "$DEST" "$DEST/infinitary"
DATA="$DEST/infinitary"

# Excluded names (matched at any depth) and why.
# Cache, Code Cache, GPUCache, compile-cache: caches, rebuilt on launch.
# worktrees: spare working copies of crew tasks, recreated from git.
# worktree-pool: closed tasks' working copies parked with their node_modules for the next task, recreated from git.
#   Each holds a full checkout with its dependencies, several hundred MB, far more than the record itself.
# worktree-trash: retired working copies the app is still deleting.
# fleet: project clones, recreated from git.
# temp: crew scratch and venvs (bulk working material, not record).
# Singleton*: Electron runtime locks and symlinks to /var/folders, meaningless once the app is quit.
# firstmate.db*, knowledge.db*: copied by the SQLite backup API below, never by file copy.
EXCL_NAMES=("Cache" "Code Cache" "GPUCache" "compile-cache" "worktrees" "worktree-pool" "worktree-trash" "fleet" "temp" "Singleton*" "firstmate.db*" "knowledge.db*")
EXCL_REASONS=(
  "Electron HTTP cache, rebuilt on launch"
  "Electron JS code cache, rebuilt on launch"
  "Electron GPU cache, rebuilt on launch"
  "compiled-module cache, rebuilt on launch"
  "spare crew working copies, recreated from git"
  "parked crew working copies, recreated from git"
  "retired crew working copies awaiting deletion"
  "project clones under fleet, recreated from git"
  "crew scratch folders and virtualenvs, not record"
  "Electron runtime lock symlinks"
  "copied with SQLite backup API instead"
  "copied with SQLite backup API instead"
)

# Excluded paths (relative to the source, matched only there) and why.
# devices/builds: the app's published builds for computers of another system, downloaded again
#   from the release when a computer needs one. Its name is too common to exclude at any depth.
EXCL_PATHS=("devices/builds")
EXCL_PATH_REASONS=("builds for other computers, downloaded again when needed")

# Build find expression for pruned excluded paths.
FIND_EXPR=()
for n in "${EXCL_NAMES[@]}"; do
  [ ${#FIND_EXPR[@]} -gt 0 ] && FIND_EXPR+=(-o)
  FIND_EXPR+=(-name "$n")
done
for p in "${EXCL_PATHS[@]}"; do
  FIND_EXPR+=(-o -path "$SRC/$p")
done

LOG="$DEST/SNAPSHOT-MANIFEST.txt"
{
  echo "Infinitary record snapshot"
  echo "source: $SRC"
  echo "snapshot: $NAME/infinitary in $IMAGE"
  echo "taken: $(date '+%Y-%m-%d %H:%M:%S %Z')"
  echo
  echo "== Excluded (what was left out, why, files, KB)"
} > "$LOG"

TOTAL_FILES=$(find "$SRC" -type f | wc -l | tr -d ' ')
TOTAL_KB=$(du -sk "$SRC" | cut -f1)
EXCL_FILES=0
EXCL_KB=0
# Excluded paths found, each listed once.
find "$SRC" \( "${FIND_EXPR[@]}" \) -prune -print0 | sort -z | while IFS= read -r -d '' p; do
  rel="${p#$SRC/}"
  files=$(find "$p" -type f 2>/dev/null | wc -l | tr -d ' ')
  kb=$(du -sk "$p" 2>/dev/null | cut -f1)
  reason=""
  for i in "${!EXCL_PATHS[@]}"; do
    if [ "$rel" = "${EXCL_PATHS[$i]}" ]; then reason="${EXCL_PATH_REASONS[$i]}"; break; fi
  done
  if [ -z "$reason" ]; then
    for i in "${!EXCL_NAMES[@]}"; do
      base="$(basename "$p")"
      # shellcheck disable=SC2053
      if [[ "$base" == ${EXCL_NAMES[$i]} ]]; then reason="${EXCL_REASONS[$i]}"; break; fi
    done
  fi
  echo "$kb KB  $files files  $rel  -- $reason" >> "$LOG"
done
# Totals of excluded files, summed from the same prune list (not double counted).
read -r EXCL_FILES EXCL_KB < <(find "$SRC" \( "${FIND_EXPR[@]}" \) -prune -print0 | sort -z | while IFS= read -r -d '' p; do
  f=$(find "$p" -type f 2>/dev/null | wc -l | tr -d ' '); k=$(du -sk "$p" 2>/dev/null | cut -f1); echo "$f $k"; done | awk '{f+=$1; k+=$2} END {print f+0, k+0}')

# Databases through SQLite's backup API (consistent with WAL, safe on a live database).
sqlite3 "$SRC/firstmate.db" ".backup '$DATA/firstmate.db'"
mkdir -p "$DATA/knowledge"
sqlite3 "$SRC/knowledge/knowledge.db" ".backup '$DATA/knowledge/knowledge.db'"
# The backups inherit WAL mode, which makes SQLite create empty -wal and -shm files beside each copy.
# Switch each copy back to a single-file rollback journal so the snapshot holds only the database file.
for db in "$DATA/firstmate.db" "$DATA/knowledge/knowledge.db"; do
  sqlite3 "$db" "PRAGMA journal_mode=DELETE;" >/dev/null
  # Remove the empty shared-memory file SQLite left beside the copy; it belongs to this process, not the live database.
  rm -f "$db-shm" "$db-wal"
done

# Everything else, minus the excluded names and paths.
RSYNC_EXCL=()
for n in "${EXCL_NAMES[@]}"; do RSYNC_EXCL+=(--exclude="$n"); done
for p in "${EXCL_PATHS[@]}"; do RSYNC_EXCL+=(--exclude="/$p"); done
# Anchored, so the live WAL and shared-memory files next to each database are never copied beside its backup.
RSYNC_EXCL+=(--exclude=/firstmate.db --exclude=/firstmate.db-wal --exclude=/firstmate.db-shm --exclude=/knowledge/knowledge.db --exclude=/knowledge/knowledge.db-wal --exclude=/knowledge/knowledge.db-shm)
# --chmod: files land owner-only as they are copied, whatever modes the live folder has.
rsync -a --chmod=go-rwx "${RSYNC_EXCL[@]}" "$SRC/" "$DATA/"

# Symlinks copied by rsync are only the ones not excluded; Singleton* are excluded above.

# No live WAL or shared-memory file may sit beside a backup database.
if find "$DATA" \( -name '*.db-wal' -o -name '*.db-shm' \) | grep -q .; then echo "WAL or SHM file copied" >&2; exit 4; fi

# Check every copied database.
{
  echo
  echo "== Database checks"
  for db in "$DATA/firstmate.db" "$DATA/knowledge/knowledge.db"; do
    r=$(sqlite3 "$db" "PRAGMA integrity_check;")
    echo "$r  ${db#"$DEST"/}"
    [ "$r" = "ok" ] || { echo "INTEGRITY FAILED: $db" >&2; exit 2; }
  done
  echo "firstmate.db tables: $(sqlite3 "$DATA/firstmate.db" ".tables")"
} >> "$LOG"

# Compare the file list copied against the source list (same exclusions), so a file added or removed
# by the live app during the copy is named rather than miscounted.
find "$SRC" \( "${FIND_EXPR[@]}" \) -prune -o -type f -print | sed "s#^$SRC/##" | sort > "$DEST/.src-list"
(cd "$DATA" && find . -type f | sed 's#^\./##' | grep -v -x -e 'firstmate.db' -e 'knowledge/knowledge.db' | sort) > "$DEST/.dst-list"
DEST_KB=$(du -sk "$DATA" | cut -f1)
DIFF_LINES=$(diff "$DEST/.src-list" "$DEST/.dst-list" || true)
{
  echo
  echo "== Counts"
  echo "source files (all): $TOTAL_FILES  ($TOTAL_KB KB)"
  echo "excluded (pruned): $EXCL_FILES files  ($EXCL_KB KB)"
  echo "files in source list after exclusions: $(wc -l < "$DEST/.src-list" | tr -d ' ')"
  echo "files copied, excluding the 2 SQLite backups: $(wc -l < "$DEST/.dst-list" | tr -d ' ')"
  echo "snapshot size: $DEST_KB KB"
  echo "differences between source list and copied list (live app changes during copy show here):"
  if [ -n "$DIFF_LINES" ]; then echo "$DIFF_LINES"; else echo "none"; fi
} >> "$LOG"
rm -f "$DEST/.src-list" "$DEST/.dst-list"
if [ -n "$DIFF_LINES" ]; then
  echo "FILE LIST DIFFERS, see $NAME/SNAPSHOT-MANIFEST.txt in the image" >&2
  exit 3
fi

# Checksums for the whole snapshot.
# Only the owner may read the copy: rsync kept the live folder's modes, so clear group and other access.
chmod -R go-rwx "$DATA"
(cd "$DEST" && find infinitary -type f -print0 | sort -z | xargs -0 shasum -a 256) > "$DEST/SHA256SUMS.txt"
chmod 600 "$DEST/SHA256SUMS.txt" "$LOG"

OPENED="/Volumes/$VOLUME/$NAME"
cat > "$DEST/RESTORE.md" <<EOF
# Restore Infinitary from this snapshot

Snapshot: $NAME, inside the encrypted image $IMAGE
Taken from: $SRC

1. Quit Infinitary fully: choose Quit from its menu, then check Activity Monitor shows no Infinitary process.
2. Open the image, which asks for its passphrase and shows the snapshot at $OPENED:
   hdiutil attach "$IMAGE"
3. Move the current folder aside (keep it until the restore is confirmed):
   mv "$SRC" "$SRC.aside-\$(date +%Y%m%d-%H%M%S)"
4. Copy the snapshot back under the original name, keeping permissions:
   cp -Rp "$OPENED/infinitary" "$SRC"
5. Check the two databases:
   sqlite3 "$SRC/firstmate.db" "PRAGMA integrity_check;"
   sqlite3 "$SRC/knowledge/knowledge.db" "PRAGMA integrity_check;"
   Each should print ok.
6. Close the image:
   hdiutil detach "/Volumes/$VOLUME"
7. Open Infinitary.

Not in this snapshot, so they are gone after a restore unless you copy them back from the aside folder:
- worktrees/ (crew working copies) and fleet/ (project clones): recreated from git or re-cloned.
- worktree-pool/ (parked working copies) and worktree-trash/ (retired ones): recreated from git when needed.
- devices/builds/ (builds for other computers): downloaded again when a computer needs one.
- Caches (Cache, Code Cache, GPUCache, compile-cache): rebuilt on launch.
- Keychain items and any service state held outside this folder. This snapshot copies files only.
- Crew scratch folders (crewmates/*/temp).

To check the snapshot against its checksums while the image is open: cd "$OPENED" && shasum -a 256 -c SHA256SUMS.txt
EOF
chmod 600 "$DEST/RESTORE.md"

close_image
echo "snapshot ok: $NAME/infinitary in $IMAGE"
echo "manifest: $NAME/SNAPSHOT-MANIFEST.txt, read with the image open"
