#!/usr/bin/env bash
# Merges the current branch into main: pushes it, opens (or reuses) its pull
# request, waits for the CI and, after a confirmation, merges it and updates main.
#   scripts/merge_branch.sh ["pull request title"]

set -Eeuo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

die() { echo "$*" >&2; exit 1; }

# runs the command until it succeeds, at most 20 times, 3 seconds apart
retry() {
    local attempt
    for attempt in $(seq 20); do
        "$@" && return 0
        sleep 3
    done
    return 1
}

# gh pr view without --json is broken on gh 2.46 (Projects classic): always ask for json
pr_number()       { gh pr list --head "$branch" --state open --json number --jq '.[0].number // empty'; }
pr_exists()       { [ -n "$(pr_number)" ]; }
pr_field()        { gh pr view "$pr" --json "$1" --jq "$2"; }
pr_shows_head()   { [ "$(pr_field headRefOid .headRefOid)" = "$head" ]; }
mergeable_known() { [ "$(pr_field mergeable .mergeable)" != UNKNOWN ]; }
checks_started()  { [ "$(pr_field statusCheckRollup '.statusCheckRollup | length')" -gt 0 ]; }
a_check_failed()  { [ "$(pr_field statusCheckRollup 'any(.statusCheckRollup[]; .conclusion // .state | IN("FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"))')" = true ]; }

# gh exits with the same status for a failed check and for an API error, so the pull request decides which it was
watch_checks() {
    gh pr checks "$pr" --watch --fail-fast && return 0
    a_check_failed && die "checks failed: 'gh pr checks $pr' shows which one, 'gh run view --log-failed' why"
    return 1
}

[ $# -le 1 ] || die "usage: scripts/merge_branch.sh [\"pull request title\"]"
branch="$(git branch --show-current)"
[ -n "$branch" ] && [ "$branch" != main ] || die "switch to the branch to merge (not main, not a detached HEAD)"
[ -z "$(git status --porcelain)" ] || die "uncommitted or untracked files: commit them first"
gh auth status > /dev/null 2>&1 || die "not logged in: run 'gh auth login'"

git push -u origin HEAD || die "push rejected: if you rewrote the history, run 'git push --force-with-lease' and try again"
head="$(git rev-parse HEAD)"

pr_exists || { gh pr create --base main --fill ${1:+--title "$1"} && retry pr_exists; } || die "could not open the pull request"
pr="$(pr_number)"

# GitHub needs a moment to see the pushed commit, compute the conflicts and start the CI
retry pr_shows_head || die "GitHub does not show the pushed commit on pull request #$pr"
retry mergeable_known || true
[ "$(pr_field mergeable .mergeable)" != CONFLICTING ] || die "pull request #$pr conflicts with main: rebase on it, push with --force-with-lease and try again"
retry checks_started || die "the CI reported no checks for pull request #$pr: see the Actions tab"
retry watch_checks || die "could not follow the checks of #$pr: run the script again"

answer=
[ -t 0 ] && read -r -t 0.1 -N 1000 || true   # discard the keys pressed while waiting
read -r -p "checks green on #$pr, merge into main? [y/N] " answer || true
[[ "$answer" == [yY] ]] || { echo "not merged: pull request #$pr stays open"; exit 0; }

gh pr merge "$pr" --merge --delete-branch --match-head-commit "$head"
git switch main
git pull --ff-only || die "merged, but the local main could not be updated: fix it by hand"
