#!/usr/bin/env bash
# Publishes the PHP site (hostinger/, without the one-time installer) as a new commit on the `deploy` branch.
# Hostinger pulls that branch, so history must only ever grow (no force-push). Run after `npm run build:php` and a commit on main.
# REPAIR_FROM=<sha> restarts the history on top of that commit (only when the server's copy has diverged).
set -euo pipefail
cd "$(dirname "$0")/.."
url=$(git remote get-url origin)
src=$(git rev-parse --short HEAD)
tmp=$(mktemp -d)
git clone -q --branch deploy --single-branch "$url" "$tmp/d"
cd "$tmp/d"
git config user.name deploy && git config user.email deploy@localhost
if [ -n "${REPAIR_FROM:-}" ]; then git fetch -q origin "$REPAIR_FROM" && git reset -q --hard "$REPAIR_FROM"; fi
git rm -rq --ignore-unmatch . >/dev/null
git -C "$OLDPWD" archive HEAD hostinger | tar -x -C "$tmp"
cp -a "$tmp/hostinger/." .
rm -rf install
git add -A
if git diff --cached --quiet; then echo "deploy branch already up to date"; exit 0; fi
git commit -qm "Deploy $src"
if [ -n "${REPAIR_FROM:-}" ]; then git push -q -f origin deploy; else git push -q origin deploy; fi
echo "deploy branch updated"
