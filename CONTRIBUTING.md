# Contributing

## Workflow

- Work from the latest `main`, use a focused branch named for the planned change, and open a pull request to `main`.
- Keep each pull request to one planned objective. Include relevant acceptance criteria, reproduction steps, validation results, data impact, and rollback steps in the pull request description. For interface changes, attach phone and desktop screenshots.
- Use synthetic data only. Never include real financial records, personal data, backups, exports, or secrets in commits, fixtures, screenshots, or logs.
- Run the checks available for the change and report checks that could not be run. A green CI run does not replace required manual verification.
- The repository owner merges pull requests. Do not merge your own pull request unless the owner explicitly asks.

## Local setup

Use Node.js 24.19.0 and npm 11.17.0. Install the committed dependency versions and start the development server:

```sh
npm ci
npm run dev
```

Before opening a pull request, run the applicable checks. For the full scaffold check, use:

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
python scripts/check_markdown.py
python -m unittest discover -s scripts/tests
```

Playwright serves the production build through `npm run preview`, so run `npm run build` before `npm run test:e2e`. `npm audit` reports known dependency advisories; review its output and do not use `--force` to apply breaking upgrades. The product requirements are in `spec.md`; interface guidance is in `DESIGN.md`.
