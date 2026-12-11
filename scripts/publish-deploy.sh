#!/usr/bin/env bash
# Publishes the PHP site (hostinger/, without the one-time installer) to the `deploy` branch.
# Hostinger pulls that branch. Run after `npm run build:php` and a commit on main.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
git archive HEAD hostinger | tar -x -C "$tmp"
rm -rf "$tmp/hostinger/install"
cd "$tmp/hostinger"
git init -q -b deploy && git add -A
git -c user.name="deploy" -c user.email="deploy@localhost" commit -qm "Deploy $(git -C "$OLDPWD" rev-parse --short HEAD 2>/dev/null || echo build)"
git push -q -f "$(git -C "$OLDPWD" remote get-url origin)" deploy
echo "deploy branch updated"
