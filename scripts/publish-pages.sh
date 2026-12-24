#!/usr/bin/env bash
# Publishes site/ as it stands in the commit that is checked out to the gh-pages branch, which GitHub Pages serves, and
# writes beside it version.json: the commit of this repository that the published site is. The watch
# (scripts/monitor.mjs) reads it, so that a site published before its change is merged is recognised as a version of
# this repository and not reported as a broken one.
# Run from the repository root after the tests pass: bash scripts/publish-pages.sh
set -euo pipefail
if [ -n "$(git status --porcelain -- site)" ]; then
  echo "site/ has changes that are not committed. Commit them first: what is published has to be a commit, and version.json says which." >&2
  exit 1
fi
npm test >/dev/null
# The commit that last changed site/: it stays the same while later commits change other things, so publishing again
# then changes nothing.
commit="$(git rev-list -1 HEAD -- site)"
if [ -z "$commit" ] || [ "$(git rev-parse "$commit:site")" != "$(git rev-parse HEAD:site)" ]; then commit="$(git rev-parse HEAD)"; fi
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
# From the commit and not from the folder: a file that git ignores is never published.
git archive HEAD:site | tar -x -C "$tmp"
printf '{"commit":"%s"}\n' "$commit" > "$tmp/version.json"
touch "$tmp/.nojekyll"
git -C "$tmp" add -A
if git -C "$tmp" diff --cached --quiet; then echo "gh-pages is already up to date"; exit 0; fi
git -C "$tmp" commit -q -m "Publish site from $(git rev-parse --short HEAD)"
git -C "$tmp" push -q origin gh-pages
echo "published $(git rev-parse --short HEAD) to gh-pages (site/ as of commit ${commit:0:7})"
