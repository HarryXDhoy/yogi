# Website deployment through GitHub Actions

The `Deploy website to Vercel` workflow deploys the checked-in **website**, not a
Chrome Web Store package or Supabase functions.

- Repository: `HarryXDhoy/yogi`.
- Every push to `main` runs the existing offline test suite, then deploys the
  exact checked-out commit if tests succeed. There is no author-name allowlist.
  The person pushing still needs GitHub write permission; public visibility is
  not write permission. Merging an approved PR into `main` also triggers it.
- Manual **Run workflow** is supported on `main`; other refs are not allowed to
  promote production.
- Vercel project: `yogi`, project ID `prj_esbKgps4ubHyA5Ci2Q74TAgmRoSq`, team ID
  `team_N9btItkOBsbs3vNjKbgk9vTz`, root directory `landing`.
- The workflow requires repository secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` and
  `VERCEL_PROJECT_ID`. It verifies the destination before uploading. Never put
  the token into code, documentation, logs or a chat message. Rotate it through
  Vercel and update GitHub Secrets when needed.
- Test jobs do not receive deployment credentials. The deploy job uses a pinned
  Vercel CLI, builds once, checks the static output, then deploys with `--prebuilt`.
  Its summary links the completed deployment and records the source commit.
- `landing/vercel.json` disables Vercel's native Git auto-deployment **only for
  `main`**, preventing a second production deployment of the same push.
  Other branches retain the native Vercel preview integration. Fork PR approval
  and deployment protection are not weakened.
- Existing domain assignments and paid-plan settings are not changed. The
  production address is the one currently assigned in Vercel Domains; renaming
  it does not require editing this workflow.

## Verification and limits

Check the GitHub Actions run for both jobs to succeed, then check the Vercel
production deployment's status and source SHA. Open the current production
address and verify the expected page. A local/manual preview deployment is not
proof of a Git push trigger or a different collaborator's push.

The existing extension-packaging workflow commits `extension.zip` using
`GITHUB_TOKEN`. GitHub does not trigger another push workflow from that bot
commit. The original human push already triggers this website workflow, and
the site downloads the ZIP directly from GitHub `main`; this workflow neither
rebuilds nor embeds that ZIP.

If the Vercel project is transferred or replaced, update both destination
secrets and the explicit guards after reviewing the new target. Do not remove
the guards just to make a mismatched configuration deploy.

For rollback of the integration: disable this Actions workflow first, then
remove the `main: false` native Git setting. Do not leave both deployment
systems enabled for production. This is separate from rolling back a website
release through Vercel.
