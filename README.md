# KasFlow

KasFlow is a local-first personal finance app. The product and interface requirements live in [spec.md](spec.md) and [DESIGN.md](DESIGN.md); delivery phases and pull request checkpoints live in [PLANNING.md](PLANNING.md).

## Project status

Phases 0, 1, 2, and 3A are merged to `main`. Phase 3B (gold savings) is the next stage.

Available today:

- Phase 0: repository setup, contribution workflow, and CI checks.
- Phase 1: responsive app shell with theme and amount-privacy controls, local IndexedDB storage with atomic repositories, revision checks and operation IDs, plus tested IDR money and Asia/Jakarta calendar domain functions.
- Phase 2: local profile onboarding, account setup, correction and archival, built-in categories, income and expense entry, transfers with fees, and searchable transaction history with filters.
- Phase 3A: debts and PayLater with installment schedules, partial and full payments with oldest-first allocation, payment edit and deletion, settled/open bill tabs, due-date priorities and warnings, and history integration for liability events.

Phase 3B (gold savings ledger, UI, price service, and valuation) is planned next; see [PLANNING.md](PLANNING.md).

## Development

Use Node.js 24.19.0 and npm 11.17.0. From the repository root, install the locked dependencies and start the Vite development server:

```sh
npm ci
npm run dev
```

Available checks and build commands:

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The end-to-end check uses the built app. Run `npm run build` before `npm run test:e2e`; install Chromium once with `npx playwright install chromium` if it is not already available.

## Data and privacy

KasFlow is designed to keep financial records in the current browser profile. Never commit real financial records, backups, exports, credentials, or personal data. Use synthetic data for development and review. Backups contain unencrypted financial data; store them accordingly.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch, review, validation, and data-handling workflow.
