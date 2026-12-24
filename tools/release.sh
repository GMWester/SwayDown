#!/usr/bin/env bash
# Takes the finished files of the Windows app and the Android app from the runs on GitHub that have built and
# tried them, and gives them the names they have on the releases page. It builds nothing.
#
#   tools/release.sh COMMIT    of this commit, with everything green that has to do with these two apps: on Android
#                              that includes the real app on a phone and the half hour, which a commit has to ask for
#   tools/release.sh newest    the last ones there are, to see whether a release would work
#
# For GitHub's machines: needs GH_TOKEN, GITHUB_REPOSITORY and ANDROID_HOME.
set -euo pipefail
wanted=$1
version=$(node -p 'require("./package.json").version')
out=release/files
rm -rf "$out" && mkdir -p "$out"

# The run of a workflow in which all jobs with such names were green, and at least so many.
run_of() {
  local workflow=$1 names=$2 least=$3 which=true id
  [ "$wanted" = newest ] || which=".head_sha == \"$wanted\""
  for id in $(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$workflow/runs?per_page=40" -q ".workflow_runs[] | select($which) | .id"); do
    gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id/jobs?per_page=100" -q "[.jobs[] | select(.name | test(\"$names\"))] | length >= $least and all(.conclusion == \"success\")" | grep -q true || continue
    echo "$id"
    return
  done
  echo "::error::There is no green run of $workflow for $wanted" >&2
  return 1
}
take() {
  gh run download "$1" --repo "$GITHUB_REPOSITORY" --name "$2" --dir "$out"
}

build=$(run_of build.yml '^(Tests|Windows)' 4)
echo "Windows from run $build"
take "$build" SwayDown-win-x64
take "$build" SwayDown-win-arm64
# Only updaters read these.
rm -f "$out"/*.blockmap

if [ "$wanted" = newest ]; then phone=$(run_of android.yml '^Build$' 1); else phone=$(run_of android.yml . 25); fi
echo "Android from run $phone"
if take "$phone" SwayDown-android; then
  apk="$out/SwayDown-$version-android.apk"
  mv "$out"/SwayDown-arm64-v8a.apk "$apk"
  tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -1)
  about=$("$tools/aapt2" dump badging "$apk")
  grep "^package" <<<"$about" | cut -d' ' -f1-4
  grep -q "^package: name='io.github.gmwester.swaydown' .*versionName='$version'" <<<"$about"
  signed=$("$tools/apksigner" verify --print-certs "$apk")
  mine=$(grep -oE '[0-9a-f]{64}' <<<"$signed" | sed -n 1p)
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
