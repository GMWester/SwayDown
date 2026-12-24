#!/usr/bin/env bash
# Builds the small ffmpeg that writes SwayDown's .mkv files, into build/media/<target>/.
#
#   tools/media/build.sh linux-x64|linux-arm64|mac-x64|mac-arm64|win-x64|win-arm64|android-x64|android-arm64
#
# It holds only what SwayDown uses: reading the formats YouTube serves, and writing Matroska,
# SRT and WebVTT. It copies pictures and sound as they are, so it needs no codecs.
#
# Every target is built with the Zig compiler, on any system. Its folder goes in ZIG
# (pip install ziglang puts it at <site-packages>/ziglang). Only Android has a toolkit of its own, the NDK:
# it ends programs that speak to its kernel in other ways than its own library. That folder goes in
# ANDROID_NDK_HOME.
set -euo pipefail

target=${1:?usage: build.sh <target>}
version=8.0.1
source_sha256=679aa13a19415d5ddab91e580084e3ab20c963c8240001e5cbb955a97bdd81b1

cd "$(dirname "$0")/../.."
root=$PWD
work=$root/build/media-work
out=$root/build/media/$target
mkdir -p "$work" "$out"
# Otherwise ffmpeg takes SwayDown's latest commit for its own version.
export GIT_CEILING_DIRECTORIES=$work

checksum() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

archive=$work/ffmpeg-$version.tar.gz
if [ ! -f "$archive" ] || [ "$(checksum "$archive")" != "$source_sha256" ]; then
  curl -fsSL --retry 3 -o "$archive.$target" "https://github.com/FFmpeg/FFmpeg/archive/refs/tags/n$version.tar.gz"
  mv "$archive.$target" "$archive"
fi
[ "$(checksum "$archive")" = "$source_sha256" ] || { echo "The ffmpeg source is not the one we expect" >&2; exit 1; }

name=ffmpeg
case $target in
  linux-x64) cpu=x86_64 system=linux triple=x86_64-linux-musl ;;
  linux-arm64) cpu=aarch64 system=linux triple=aarch64-linux-musl ;;
  mac-x64) cpu=x86_64 system=darwin triple=x86_64-macos.12.0 ;;
  mac-arm64) cpu=aarch64 system=darwin triple=aarch64-macos.12.0 ;;
  win-x64) cpu=x86_64 system=mingw32 triple=x86_64-windows-gnu name=ffmpeg.exe ;;
  win-arm64) cpu=aarch64 system=mingw32 triple=aarch64-windows-gnu name=ffmpeg.exe ;;
  android-x64) cpu=x86_64 system=android ;;
  android-arm64) cpu=aarch64 system=android ;;
  *) echo "Unknown target: $target" >&2; exit 1 ;;
esac

build=$work/$target
rm -rf "$build" && mkdir -p "$build/source" "$build/tools"
tar -xzf "$archive" -C "$build/source" --strip-components=1
echo "$version" >"$build/source/RELEASE"
if [ "$system" = android ]; then
  ndk=$(echo "${ANDROID_NDK_HOME:?set ANDROID_NDK_HOME to the folder of the NDK}"/toolchains/llvm/prebuilt/*/bin)
  for tool in ar ranlib; do printf '#!/bin/sh\nexec "%s" "$@"\n' "$ndk/llvm-$tool" >"$build/tools/$tool"; done
  # The oldest Android that SwayDown runs on is 8, which programs know as 26. The newest ones may have
  # memory in pages of 16 KB.
  printf '#!/bin/sh\nexec "%s" -Wno-unused-command-line-argument -Wl,-z,max-page-size=16384 "$@"\n' "$ndk/$cpu-linux-android26-clang" >"$build/tools/cc"
else
  zig=${ZIG:?set ZIG to the folder of the Zig compiler}/zig
  for tool in ar ranlib; do printf '#!/bin/sh\nexec "%s" %s "$@"\n' "$zig" "$tool" >"$build/tools/$tool"; done
  cat >"$build/tools/cc" <<COMPILER
#!/bin/sh
# ffmpeg always passes these for macOS and Windows. Zig's linker does not know them, and
# already does what they ask for.
for word; do
  shift
  case "\$word" in -Wl,-dynamic,* | -Wl,--pic-executable,*) ;; *) set -- "\$@" "\$word" ;; esac
done
exec "$zig" cc -target $triple "\$@"
COMPILER
fi
chmod +x "$build"/tools/*

cd "$build/source"
./configure --enable-cross-compile --target-os="$system" --arch="$cpu" \
  --cc="$build/tools/cc" --ar="$build/tools/ar" --ranlib="$build/tools/ranlib" --strip=true --extra-ldflags=-s \
  --disable-everything --disable-autodetect --disable-asm --disable-network --disable-doc --disable-debug \
  --disable-avdevice --disable-ffplay --disable-ffprobe --enable-small \
  --enable-demuxer=mov,matroska,mpegts,aac,mp3,ogg,flac,webvtt,srt,ffmetadata \
  --enable-muxer=matroska,srt,webvtt \
  --enable-decoder=webvtt,srt,subrip,movtext --enable-encoder=srt,subrip,webvtt \
  --enable-parser=aac,aac_latm,ac3,av1,flac,h264,hevc,mpegaudio,opus,vorbis,vp8,vp9 \
  --enable-bsf=aac_adtstoasc,av1_frame_merge,extract_extradata,h264_mp4toannexb,hevc_mp4toannexb,vp9_superframe,vp9_superframe_split \
  --enable-protocol=file,pipe >configure.log 2>&1 || { tail -5 configure.log >&2; tail -30 ffbuild/config.log >&2; exit 1; }
make -j"${JOBS:-$(getconf _NPROCESSORS_ONLN)}" "$name" >make.log 2>&1 || { grep -vE '^(CC|AR|GEN)' make.log | tail -40 >&2; exit 1; }

# The linker has already left out everything only a debugger needs, so this is the finished program.
cp "${name/ffmpeg/ffmpeg_g}" "$out/$name"
cp COPYING.LGPLv2.1 "$out/LICENSE.ffmpeg.txt"
rm -rf "$build"
echo "$target: $(wc -c <"$out/$name" | tr -d ' ') bytes"
