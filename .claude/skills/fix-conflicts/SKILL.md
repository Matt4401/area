---
name: fix-conflicts
description: Resolves git conflicts in this repo, rebase-first, including stacked PRs (gh stack). Auto-fixes high-confidence hunks, asks the user about the rest, then reports a summary. Use automatically whenever a rebase, merge, cherry-pick or stash pop stops with conflicts, git output shows CONFLICT, a branch is behind its base before a push or PR, or a PR is reported conflicting/DIRTY on GitHub. Takes precedence over resolving conflicts by hand.
---

# Fix conflicts

Resolve conflicts with minimal user effort and no silent mistakes. **Rebase, never merge**: history stays linear because `main` is rebase-merged. Force push is authorized, with limits (step 5).

## 1. Survey

Run in parallel: `git status`, `git branch --show-current`, `git rev-parse --abbrev-ref @{upstream}` (may fail), `gh pr view --json number,baseRefName,state,mergeStateStatus` (may fail), `gh stack view` (may fail: not a stack, or extension missing).

- `git config rerere.enabled true` (repo-local) so a conflict replayed up a stack resolves itself. Hunks it resolves still go in the summary.
- **Operation in progress**:
  - Rebase: continue at step 3.
  - Merge (`MERGE_HEAD`): `git merge --abort`, then rebase onto the same base (step 2). Never leave a merge commit from syncing with a base.
  - Cherry-pick or stash pop: resolve in place (step 3), no rebase. For a stash pop, keep the stash entry until the tree is clean, then drop it by its tag.
- **No operation in progress** (proactive: branch behind its base, or PR `mergeStateStatus` is `DIRTY`/`BEHIND`): start the rebase in step 2.

## 2. Plan the order

- **Not a stack**: one branch, base is `baseRefName` of its PR, else `main`. `git fetch origin`, `git rebase origin/<base>`.
- **Stack** (`gh stack view` lists it): list branches bottom (closest to trunk) to top. Work **one branch at a time from the bottom**, never `gh stack rebase` for the whole stack: each branch is rebased onto its already-fixed parent (bottom onto `origin/<trunk>`), fixed, verified and pushed (steps 3-5) before the next branch is touched. Use `git rebase --onto <new-parent-tip> <old-parent-tip> <branch>` (take `<old-parent-tip>` from the parent's reflog or `gh stack view` before the parent moved). Skip a branch already up to date with its parent.
- Branches whose PR is merged or closed are not rebased.

## 3. Resolve each conflicting commit

For each stop (`git diff --name-only --diff-filter=U`), per conflicted file: read the hunks plus the intent of both sides (`git log -p` of the commit being applied, and of the base since the merge-base).

**High confidence, resolve automatically:**
- Both sides made the identical change.
- One side only changed whitespace, formatting or import order.
- Edits are adjacent but do not overlap in meaning.
- Lockfile (`pnpm-lock.yaml`): take the base version, re-apply with `pnpm install`. Generated files: regenerate, do not hand-merge.
- Both sides touch the same function or list but their intents are clearly compatible (e.g. each adds a different case, field, export or dependency): keep both, in a sensible order.

**Not high confidence, ask:** the sides contradict each other (different values, one deletes what the other edits, divergent logic or renames), the intent of a side is unclear, or any security, auth or data-migration code. Never pick a side to make the conflict go away.

Ask with `AskUserQuestion`, up to 4 hunks per call, one question per hunk: file and line, what each side did, options `Keep ours (<branch>)`, `Keep theirs (<base>)`, `Merged proposal (Recommended)` when you have one, with the proposed code in `preview`. During a rebase, "ours" is the base and "theirs" the commit being applied: say it in plain words in the question. No dialog available (headless): stop with the rebase left in progress and report what is pending.

Then `git add` the files and `git rebase --continue` (`GIT_EDITOR=true`). Repeat until the rebase finishes. Keep every commit's message and boundaries.

## 4. Verify the branch

- `pnpm install` if the lockfile or a `package.json` changed.
- `pnpm typecheck` and `pnpm lint`, scoped with `--filter ...[origin/<base>]` when the change is local to a few packages. Run `pnpm test` the same way when it is quick.
- A failure on a resolved branch: do not push. Ask the user how to proceed (fix, redo a hunk, abort with `git rebase --abort` / `git reset --hard ORIG_HEAD`).

## 5. Push

`git push --force-with-lease` (the current branch only, to its own upstream), after each branch is verified. Never force-push `main` or any protected branch, never someone else's branch (check the PR author is the user), never plain `--force`. No upstream: skip pushing and say so. In a stack, then move to the next branch up (step 2). When GitHub needs it, finish with `gh stack sync`; otherwise do not.

## 6. Summary

Final message, chat only. Per branch (bottom to top for a stack): the commits that conflicted; hunks resolved automatically (file, rule used); hunks decided by the user and the choice made; hunks resolved by rerere; checks run and their result; whether it was force-pushed; anything left pending. End with the final state (stack view or `git log --oneline origin/<base>..HEAD`).
