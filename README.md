# KasFlow

KasFlow is a local-first personal finance app. The product and interface requirements live in [spec.md](spec.md) and [DESIGN.md](DESIGN.md); delivery phases and pull request checkpoints live in [PLANNING.md](PLANNING.md).

## Project status

Phase 0, PR-02 adds the React, Vite, and TypeScript scaffold and its development checks. Finance features have not been implemented.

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
