#!/bin/bash
# Snapshot Infinitary's record into a dated folder outside Infinitary's folder.
# Usage: backup-now.sh [destination-folder]
# Writes only to the destination folder. Reads Infinitary's folder and never writes there.
# The databases are copied with SQLite's backup API and checked with PRAGMA integrity_check.
# Re-run with an explicit destination to take the same snapshot again (step 1's check and the baseline).
set -euo pipefail
umask 077

SRC="$HOME/Library/Application Support/infinitary"
STAMP="$(date +%Y-%m-%d-%H%M%S)"
DEST="${1:-$HOME/Encephalon-backups/infinitary-$STAMP}"

case "$DEST" in
  "$SRC"|"$SRC"/*) echo "refusing: destination is inside Infinitary's folder" >&2; exit 1 ;;
esac
if [ -e "$DEST" ]; then echo "refusing: $DEST already exists" >&2; exit 1; fi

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
  echo "snapshot: $DATA"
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
rsync -a "${RSYNC_EXCL[@]}" "$SRC/" "$DATA/"

# Symlinks copied by rsync are only the ones not excluded; Singleton* are excluded above.

# No live WAL or shared-memory file may sit beside a backup database.
if find "$DATA" \( -name '*.db-wal' -o -name '*.db-shm' \) | grep -q .; then echo "WAL or SHM file copied" >&2; exit 4; fi

# Check every copied database.
{
  echo
  echo "== Database checks"
  for db in "$DATA/firstmate.db" "$DATA/knowledge/knowledge.db"; do
    r=$(sqlite3 "$db" "PRAGMA integrity_check;")
    echo "$r  $db"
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
  echo "FILE LIST DIFFERS, see $LOG" >&2
  exit 3
fi

# Checksums for the whole snapshot.
# Only the owner may read the copy: rsync kept the live folder's modes, so clear group and other access.
chmod -R go-rwx "$DATA"
(cd "$DEST" && find infinitary -type f -print0 | sort -z | xargs -0 shasum -a 256) > "$DEST/SHA256SUMS.txt"
chmod 600 "$DEST/SHA256SUMS.txt" "$LOG"

cat > "$DEST/RESTORE.md" <<EOF
# Restore Infinitary from this snapshot

Snapshot: $DATA
Taken from: $SRC

1. Quit Infinitary fully: choose Quit from its menu, then check Activity Monitor shows no Infinitary process.
2. Move the current folder aside (keep it until the restore is confirmed):
   mv "$SRC" "$SRC.aside-\$(date +%Y%m%d-%H%M%S)"
3. Copy the snapshot back under the original name, keeping permissions:
   cp -Rp "$DATA" "$SRC"
4. Check the two databases:
   sqlite3 "$SRC/firstmate.db" "PRAGMA integrity_check;"
   sqlite3 "$SRC/knowledge/knowledge.db" "PRAGMA integrity_check;"
   Each should print ok.
5. Open Infinitary.

Not in this snapshot, so they are gone after a restore unless you copy them back from the aside folder:
- worktrees/ (crew working copies) and fleet/ (project clones): recreated from git or re-cloned.
- worktree-pool/ (parked working copies) and worktree-trash/ (retired ones): recreated from git when needed.
- devices/builds/ (builds for other computers): downloaded again when a computer needs one.
- Caches (Cache, Code Cache, GPUCache, compile-cache): rebuilt on launch.
- Keychain items and any service state held outside this folder. This snapshot copies files only.
- Crew scratch folders (crewmates/*/temp).

To check the snapshot against its checksums: cd "$DEST" && shasum -a 256 -c SHA256SUMS.txt
EOF
chmod 600 "$DEST/RESTORE.md"

echo "snapshot ok: $DATA"
echo "manifest: $LOG"
