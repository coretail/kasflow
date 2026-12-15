# Contributing

## Workflow

- Work from the latest `main`, use a focused branch named for the planned change, and open a pull request to `main`.
- Keep each pull request to one planned objective. Include relevant acceptance criteria, reproduction steps, validation results, data impact, and rollback steps in the pull request description. For interface changes, attach phone and desktop screenshots.
- Use synthetic data only. Never include real financial records, personal data, backups, exports, or secrets in commits, fixtures, screenshots, or logs.
- Run the checks available for the change and report checks that could not be run. A green CI run does not replace required manual verification.
- The repository owner merges pull requests. Do not merge your own pull request unless the owner explicitly asks.

## Local setup

Application setup and development commands will be added with the Vite scaffold in Phase 0, PR-02. The product requirements are in `spec.md`; interface guidance is in `DESIGN.md`.
