#!/usr/bin/env bash
# Takes the finished files of the Windows app and the Android app from the runs on GitHub that have built and
# tried them, and gives them the names they have on the releases page. It builds nothing.
#
#   tools/release.sh COMMIT    both runs must be of this commit and green from end to end
#   tools/release.sh newest    the last ones that are green, to see whether a release would work
#
# For GitHub's machines: needs GH_TOKEN, GITHUB_REPOSITORY and ANDROID_HOME.
set -euo pipefail
wanted=$1
version=$(node -p 'require("./package.json").version')
out=release/files
rm -rf "$out" && mkdir -p "$out"

run_of() {
  local which='.conclusion == "success"'
  [ "$wanted" = newest ] || which="$which and .head_sha == \"$wanted\""
  local found
  found=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$1/runs?per_page=100" -q "[.workflow_runs[] | select($which)][0].id // empty")
  [ -n "$found" ] || { echo "::error::There is no green run of $1 for $wanted" >&2; return 1; }
  echo "$found"
}
take() {
  gh run download "$1" --repo "$GITHUB_REPOSITORY" --name "$2" --dir "$out"
}

build=$(run_of build.yml)
echo "Windows from run $build"
take "$build" SwayDown-win-x64
take "$build" SwayDown-win-arm64
# Only updaters read these.
rm -f "$out"/*.blockmap

phone=$(run_of android.yml) || [ "$wanted" = newest ]
echo "Android from run ${phone:-, none yet}"
if [ -n "$phone" ] && take "$phone" SwayDown-android; then
  apk="$out/SwayDown-$version-android.apk"
  mv "$out"/SwayDown-arm64-v8a.apk "$apk"
  tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -1)
  "$tools/aapt2" dump badging "$apk" | grep -E "^package" | cut -d' ' -f1-4
  "$tools/aapt2" dump badging "$apk" | grep -q "^package: name='io.github.gmwester.swaydown' .*versionName='$version'"
  mine=$("$tools/apksigner" verify --print-certs "$apk" | grep -oE '[0-9a-f]{64}' | sed -n 1p)
  test_key=0e7f4825f971d718e46795a5b661b8f96f085a87979e2f112ab1ae8e5ed7b89e
  [ "$mine" != "$test_key" ] || { echo "::error::That is the key of the test app, which everybody has"; exit 1; }
  echo "Signed with the key $mine"
elif [ "$wanted" = newest ]; then
  echo "::notice::The real Android app is not there yet. It needs the secret SWAYDOWN_KEY."
else
  exit 1
fi

ls -l "$out"
expected="SwayDown-$version-win-arm64-installer.exe SwayDown-$version-win-arm64-portable.zip SwayDown-$version-win-x64-installer.exe SwayDown-$version-win-x64-portable.zip"
[ "$wanted" = newest ] || expected="SwayDown-$version-android.apk $expected"
# With the newest, the version may have been another one.
[ "$wanted" = newest ] || diff <(ls "$out") <(tr ' ' '\n' <<<"$expected" | sort)
(cd "$out" && sha256sum *)
