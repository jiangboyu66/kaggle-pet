#!/usr/bin/env bash
# Publishes the contents of site/ to the gh-pages branch, which GitHub Pages serves.
# Run from the repository root after the tests pass: bash scripts/publish-pages.sh
set -euo pipefail
npm test >/dev/null
tmp="$(mktemp -d)"
trap 'git worktree remove --force "$tmp" 2>/dev/null || true' EXIT
if git ls-remote --exit-code --heads origin gh-pages >/dev/null 2>&1; then
  git fetch -q origin +gh-pages:refs/remotes/origin/gh-pages
  git worktree add -q -B gh-pages "$tmp" origin/gh-pages
else
  git worktree add -q --detach "$tmp"
  git -C "$tmp" checkout -q --orphan gh-pages
fi
git -C "$tmp" rm -rqf . >/dev/null 2>&1 || true
cp -r site/. "$tmp"/
touch "$tmp/.nojekyll"
git -C "$tmp" add -A
if git -C "$tmp" diff --cached --quiet; then echo "gh-pages is already up to date"; exit 0; fi
git -C "$tmp" commit -q -m "Publish site from $(git rev-parse --short HEAD)"
git -C "$tmp" push -q origin gh-pages
echo "published $(git rev-parse --short HEAD) to gh-pages"
