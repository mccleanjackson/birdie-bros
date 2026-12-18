#!/usr/bin/env bash
# Publish Birdie Bros to GitHub Pages so phones can install it (one visit with internet,
# then it works fully offline). Run from the project folder:  bash tools/publish.sh
# Needs the GitHub CLI (gh) signed in. Creates the PUBLIC repo <owner>/birdie-bros if it
# doesn't exist, pushes main, and turns on Pages from the main branch root.
set -euo pipefail
OWNER="${1:-$(gh api user --jq .login)}"
REPO="birdie-bros"
cd "$(dirname "$0")/.."

npm test
[ -d .git ] || git init -b main
git add -A
git diff --cached --quiet || git commit -m "Birdie Bros: offline 3D golf for iPhone"

if ! gh repo view "$OWNER/$REPO" >/dev/null 2>&1; then
  gh repo create "$OWNER/$REPO" --public --source . --remote origin --push \
    --description "Offline 3D arcade golf for iPhone (PWA, Three.js)"
else
  git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$OWNER/$REPO.git"
  git push -u origin main
fi

gh api -X POST "repos/$OWNER/$REPO/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null 2>&1 \
  || gh api -X PUT "repos/$OWNER/$REPO/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null
echo "Pages is building. In a minute or two open: https://$OWNER.github.io/$REPO/"
