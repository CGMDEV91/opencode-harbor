#!/usr/bin/env bash
# Installer for Linux / WSL / macOS. On Windows use install-och.cmd.
# It needs Node.js 22 or newer; when it is missing or older, it offers to install it with nvm (no sudo), after asking.
NVM_VERSION=v0.42.0
node_major() { command -v node >/dev/null && node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
# A Node.js already installed with nvm, but not active in this terminal.
if [ "$(node_major)" -lt 22 ] && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" && nvm use --lts >/dev/null 2>&1
fi
if [ "$(node_major)" -lt 22 ]; then
  found=$(command -v node >/dev/null && node --version || echo 'not installed')
  printf '\n  x Node.js 22 or newer is required: it runs the installer, the och command and the Agents chat (found: %s).\n' "$found"
  printf '    It would run: the nvm installer (%s), then nvm install --lts. No sudo is needed.\n' "$NVM_VERSION"
  answer=n
  if [ -t 0 ]; then read -r -p '  ? Install Node.js now? (y/n) [y]: ' answer; answer=${answer:-y}; fi
  case "$answer" in
    [Yy]*)
      { command -v curl >/dev/null || sudo apt-get install -y curl; } &&
        curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/$NVM_VERSION/install.sh" | bash &&
        export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && nvm install --lts && nvm alias default 'lts/*' >/dev/null
      if [ "$(node_major)" -lt 22 ]; then
        printf '\n  x Node.js could not be installed (see above). Install Node.js 22 or newer by hand (https://nodejs.org),\n'
        printf '    then open a new terminal and run this installer again.\n\n'
        exit 1
      fi
      printf '  ✔ Node.js %s installed\n' "$(node --version)"
      ;;
    *)
      printf '\n  x OpenCode Harbor could not be installed because these dependencies are required: Node.js 22 or newer.\n'
      printf '    Install it (nvm install --lts, or https://nodejs.org), then open a new terminal and run this installer again.\n\n'
      exit 1
      ;;
  esac
fi
exec node "$(cd "$(dirname "$0")" && pwd)/scripts/install-och.mjs" "$@"
