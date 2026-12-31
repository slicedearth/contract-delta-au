# Dependency policy

Dependabot checks Python, npm and GitHub Actions on Mondays at 18:00 Melbourne time.
Each ecosystem groups patch and minor releases together. Security fixes have separate
groups so they can arrive without waiting for the weekly version check.

## Automatic merges

1. Read-only pull request CI runs linting, tests, coverage, dependency audits, the static
   build and a Chrome check of full-dataset filtering on a public fixture.
2. A separate workflow loads the merge policy from the default branch after successful
   CI. It does not run pull request code or consume pull request artefacts. It accepts
   only open, non-draft Dependabot pull requests from this repository to `main` with one
   verified bot commit matching the CI revision.
3. Every update must be a patch or minor release. For fixes without an update type, the
   signed commit must identify an increase within one major version. Allowed files are
   the Python manifest, the site lockfile with its optional manifest, or changes solely
   to pinned action references in existing workflows.
4. CI must be green. Pending or failed checks, change requests and branch protection
   can prevent the merge. The workflow requests a squash merge for the exact tested
   commit, then requests a Pages build only if the merge succeeded.

Review major upgrades, unrecognised changes and blocked pull requests manually. A new
commit needs a fresh CI run. If the repository token cannot merge a workflow change,
review that change manually. No personal token or protection bypass is required.
To suspend automatic merges, disable **Merge compatible Dependabot updates** in Actions.

## Runtime and compatibility

- Automation uses Python 3.14, Node.js 26, the current pip release for that Python
  interpreter and the latest npm 12 release. Python 3.12 remains supported locally.
- TypeScript stays on version 6 while the site checker supports only 5 and 6. The
  Dependabot configuration ignores TypeScript major updates until that range changes.
- The site allows no package install scripts. Overrides scoped to `svgo` select patched
  CSS selector packages. Remove the overrides when the upstream dependency ranges
  resolve to patched versions without them.
- Action references use full commit hashes and adjacent release comments. The
  repository token can request a deployment after a merge without a second push.
