# KasFlow

KasFlow is a local-first personal finance app. The product and interface requirements live in [spec.md](spec.md) and [DESIGN.md](DESIGN.md); delivery phases and pull request checkpoints live in [PLANNING.md](PLANNING.md).

## Project status

Phases 0, 1, 2, 3A, and 3B are merged to `main`. Phase 4 report selectors (PR-17) are merged; the dashboard UI (PR-18, `feat/dashboard`) awaits review.

Available today:

- Phase 0: repository setup, contribution workflow, and CI checks.
- Phase 1: responsive app shell with theme and amount-privacy controls, local IndexedDB storage with atomic repositories, revision checks and operation IDs, plus tested IDR money and Asia/Jakarta calendar domain functions.
- Phase 2: local profile onboarding, account setup, correction and archival, built-in categories, income and expense entry, transfers with fees, and searchable transaction history with filters.
- Phase 3A: debts and PayLater with installment schedules, partial and full payments with oldest-first allocation, payment edit and deletion, settled/open bill tabs, due-date priorities and warnings, and history integration for liability events.
- Phase 3B: local gold ledger with opening balances, purchases, sales, and corrections; automatic public price cache and manual references; portfolio cost basis and valuation; and a 30-day accessible price chart with privacy-mode masking.
- Phase 4 (PR-17): pure report selectors for weekly, monthly, and yearly cash-flow points, financing and gold investment details, period bills, current remaining, and spending categories.
- Phase 4 (PR-18): Beranda dashboard with balances, simulated balance after obligations, gold estimate summary, next bill, period navigation, cash-flow metrics, categories, paired Recharts bars, accessible table, recent history, and full privacy masking.

Phase 3B evidence and the remaining real-source, real-device, and restore checks are tracked in [docs/gold-valuation.md](docs/gold-valuation.md). Report selector rules, dashboard reconciliation evidence, and pending Phase 4 gate items are tracked in [docs/reports.md](docs/reports.md).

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
