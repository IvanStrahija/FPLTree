---
status: accepted
date: 2026-12-10
---

# 0005 — Building in public: no secrets or personal data in the repo

## Context

The repository (`github.com/IvanStrahija/FPLTree`) is public from day one, under the Apache-2.0
license. The app talks to Cloudflare, which needs an API token and account ID to deploy, and it
stores FPL Manager data, which includes real people's names.

## Decision

1. **No credentials in git, ever.**
   - Local Worker secrets go in `.dev.vars`, which is gitignored. A committed `.dev.vars.example`
     lists the variable names only.
   - Deployed secrets are set with `wrangler secret put`.
   - CI uses GitHub Actions repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
   - `account_id` is **not** written into `wrangler.jsonc`; it comes from `CLOUDFLARE_ACCOUNT_ID`.
   - D1 and R2 binding IDs and names may be committed. They aren't credentials, and they are useless
     without an API token.
2. **Layered leak protection:**
   - `.gitignore` covers `.env*`, `.dev.vars*`, keys, and `.wrangler/` (local D1/R2 state).
   - GitHub secret scanning and push protection are enabled on the repo (verified 2026-12-10).
   - A gitleaks scan runs in CI on every push and pull request.
   - A gitleaks pre-commit hook will be added once the JS toolchain is scaffolded.
3. **No third-party personal data in the repo.**
   - Test fixtures recorded from FPL are **anonymised** before being committed: Manager and league
     names are replaced, and entry IDs are remapped. Only `test/fixtures/anon/` is committed;
     raw recordings stay in gitignored folders.
   - Footballers' public FPL data (player names and stats) is fine to commit.
4. **Commits use the GitHub noreply email** (`7453302+IvanStrahija@users.noreply.github.com`), so no
   personal email address ends up in public history.

5. **`main` is protected by a GitHub ruleset**, "Protect main" (added 2026-12-10).
   - `main` can't be deleted or force-pushed.
   - Every change lands through a pull request.
   - The `gitleaks` secret-scan check must pass before a merge.
   - **1 approving review** is required. Stale approvals are dismissed on new pushes, the last push
     must be approved, and review conversations must be resolved. So an outside contributor's PR
     can only merge after the owner approves it.
   - **Bypass:** repository admins (the owner) may bypass *only when merging a PR*, because you can't
     approve your own PR. Direct pushes to `main` stay blocked for everyone.
   - **Fork PRs:** GitHub Actions runs for *all* external contributors wait for the owner's
     approval. The default workflow token is read-only, and workflows can't approve PRs.
   - Owner/lead workflow: work on a branch, push, run `gh pr create --fill`, wait for the check,
     then `gh pr merge --squash --delete-branch --admin`.

## Consequences

- New contributors copy `.dev.vars.example` to `.dev.vars` to run locally.
- If a secret is ever pushed, **rotate it first** (revoke the Cloudflare token), then clean history.
  Deleting the file is not enough, because public history is mirrored quickly.
