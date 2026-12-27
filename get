#!/bin/sh
# Skyrig for Mac and Linux, in one line (in the terminal):
#
#   curl -fsSL https://zaimzamzuri.my/skyrig/get | sh
#
# Downloads the newest package from GitHub, compares it with the published
# SHA-256 fingerprint and puts it into your own home folder (no password, no
# questions). If this computer has no Node.js 24 or newer, Skyrig gets its own
# copy from nodejs.org, checked the same way, that nothing else sees.
# Run it again to update: your stacks, accounts and history stay where they are.
#
#   | sh -s -- --remove   takes the program away; your data and keys stay
#   --to FOLDER           another folder than ~/.local/lib/skyrig
#   --bin FOLDER          another place for the command than ~/.local/bin
#   --from FOLDER         for tests: a folder with skyrig.tgz and its .sha256

if [ -t 1 ]; then blue=$(printf '\033[36m') green=$(printf '\033[32m') red=$(printf '\033[31m') plain=$(printf '\033[0m'); else blue='' green='' red='' plain=''; fi
say() { echo "$blue==> $1$plain"; }
stop() { echo "${red}Skyrig was not $what. $1$plain" >&2; exit 1; }
sum() { if command -v sha256sum > /dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1; }

# Nothing runs before the whole file is here: half a download does nothing.
main() {
  set -eu
  repo=zaimzamzuri/skyrig line=latest-v24.x
  what=installed from='' dir=$HOME/.local/lib/skyrig bin=$HOME/.local/bin remove=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --remove) remove=1 what=removed ;;
      --to) dir=${2:?} && shift ;;
      --bin) bin=${2:?} && shift ;;
      --from) from=${2:?} && shift ;;
      *) stop "There is no option $1." ;;
    esac
    shift
  done
  [ "$(id -u)" != 0 ] || stop 'Run it without sudo: the program belongs to your own account.'
  if pgrep -U "$(id -u)" -f "$dir/app/skyrig.mjs" > /dev/null 2>&1; then stop 'It is running. Stop it with Ctrl+C, close coding agents that use it, and run this line again.'; fi
  if [ $remove = 1 ]; then
    [ -f "$dir/app/skyrig.mjs" ] || stop "It is not in $dir."
    rm -rf "$dir/app" "$dir/node" "$dir/skyrig"
    rmdir "$dir" 2> /dev/null || true
    if [ -L "$bin/skyrig" ] && [ "$(readlink "$bin/skyrig")" = "$dir/skyrig" ]; then rm "$bin/skyrig"; fi
    echo "$green==> Skyrig is gone.$plain Your stacks, history and keys are still on this computer."
    exit 0
  fi

  case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) stop 'This line is for Mac and Linux. The one for Windows is on the website.' ;; esac
  case "$(uname -m)" in arm64 | aarch64) cpu=arm64 ;; x86_64) cpu=x64 ;; *) stop 'There is no version for this processor.' ;; esac
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp" "$dir/app.new"' EXIT
  if [ -n "$from" ]; then
    cp "$from/skyrig.tgz" "$from/skyrig.tgz.sha256" "$tmp/"
  else
    # The address of the newest version says its number, so both files are of the same version.
    at=$(curl -fsS --retry 3 -o /dev/null -w '%{redirect_url}' "https://github.com/$repo/releases/latest") || stop 'GitHub does not answer. Is this computer online?'
    tag=${at##*/tag/}
    case "$tag" in v[0-9]*.[0-9]*.[0-9]*) ;; *) stop 'GitHub did not say which version is the newest. Try again in a minute.' ;; esac
    say "Downloading Skyrig ${tag#v}"
    for part in skyrig.tgz skyrig.tgz.sha256; do
      curl -fsSL --retry 3 -o "$tmp/$part" "https://github.com/$repo/releases/download/$tag/$part" || stop 'The download did not work. Try again in a minute.'
    done
  fi
  want=$(cut -d ' ' -f 1 "$tmp/skyrig.tgz.sha256")
  if [ ${#want} != 64 ] || [ "$want" != "$(sum "$tmp/skyrig.tgz")" ]; then stop 'The download does not match its published fingerprint, so it was not used.'; fi
  tar -xzf "$tmp/skyrig.tgz" -C "$tmp" || stop 'The package could not be unpacked. Is the disk full?'

  major=$(node --version 2> /dev/null | sed 's/^v\([0-9]*\).*/\1/') || major=0
  if [ "${major:-0}" -lt 24 ] && [ ! -x "$dir/node/node" ]; then
    say 'Downloading Node.js from nodejs.org, only for Skyrig'
    curl -fsSL --retry 3 -o "$tmp/sums" "https://nodejs.org/dist/$line/SHASUMS256.txt" || stop 'nodejs.org does not answer. Try again in a minute.'
    row=$(grep -E "^[0-9a-f]{64}  node-v[0-9.]+-$os-$cpu\.tar\.gz$" "$tmp/sums") || stop 'nodejs.org has no Node.js for this computer.'
    file=${row##* } v=${row##*  node-} v=${v%%-*}
    curl -fsSL --retry 3 -o "$tmp/$file" "https://nodejs.org/dist/$v/$file" || stop 'The download of Node.js did not work. Try again in a minute.'
    [ "${row%% *}" = "$(sum "$tmp/$file")" ] || stop 'Node.js does not match its published fingerprint, so it was not used.'
    tar -xzf "$tmp/$file" -C "$tmp" || stop 'Node.js could not be unpacked. Is the disk full?'
    mkdir -p "$dir/node"
    cp "$tmp/${file%.tar.gz}/bin/node" "$dir/node/node.new" && mv "$dir/node/node.new" "$dir/node/node"
    cp "$tmp/${file%.tar.gz}/LICENSE" "$dir/node/LICENSE"
  fi

  mkdir -p "$dir" "$bin"
  rm -rf "$dir/app.new" "$dir/app.old"
  # Beside the old one first, so that only a whole one ever takes its place.
  cp -R "$tmp/skyrig" "$dir/app.new" || stop "There is not enough room for it in $dir."
  if [ -e "$dir/app" ]; then mv "$dir/app" "$dir/app.old"; fi
  if ! mv "$dir/app.new" "$dir/app"; then
    if [ -e "$dir/app.old" ]; then mv "$dir/app.old" "$dir/app"; fi
    stop "It cannot be put into $dir."
  fi
  rm -rf "$dir/app.old"
  cat > "$dir/skyrig" << EOF
#!/bin/sh
node='$dir/node/node'
[ -x "\$node" ] || node=node
exec "\$node" --disable-warning=ExperimentalWarning '$dir/app/skyrig.mjs' "\$@"
EOF
  chmod 755 "$dir/skyrig"
  if [ -e "$bin/skyrig" ] && [ ! -L "$bin/skyrig" ]; then stop "There is another program called skyrig in $bin."; fi
  ln -sf "$dir/skyrig" "$bin/skyrig"
  v=$("$dir/skyrig" --version) || stop 'It does not start on this computer.'
  echo "$green==> Skyrig $v is ready.$plain Start it with: skyrig start"
  case ":$PATH:" in *":$bin:"*) ;; *) echo "The command is in $bin, which is not in your PATH yet. Until then, start it with: $bin/skyrig start" ;; esac
}

main "$@"
