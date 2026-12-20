#!/usr/bin/env bash
# Stage just the signed APK and its source commit, never the signing material.
set -euo pipefail
version=$(node -p 'require("./package.json").version')
apk="Folio-$version-android.apk"
test -z "$(git status --porcelain)" || { echo "Commit source changes first."; exit 1; }
scripts/sign-android.sh
unzip -p "release/$apk" assets/Folio.html | cmp - Folio.html
source=$(git rev-parse HEAD)
index=$(mktemp -d)
trap 'rm -f "$index/index"; rmdir "$index"' EXIT
export GIT_INDEX_FILE="$index/index"
git read-tree --empty
git update-index --add --cacheinfo 100644 "$(git hash-object -w "release/$apk")" "$apk"
git update-index --add --cacheinfo 100644 "$(echo "$source" | git hash-object -w --stdin)" source
parent=()
if git ls-remote --exit-code origin refs/heads/android-builds >/dev/null; then
  git fetch origin refs/heads/android-builds
  parent=(-p FETCH_HEAD)
fi
commit=$(git commit-tree "$(git write-tree)" "${parent[@]}" -m "Stage signed Android package for Folio $version")
git push origin "$commit:refs/heads/android-builds"
