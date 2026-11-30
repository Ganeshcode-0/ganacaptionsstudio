# Continuous Integration — Node Quality Checks

## Workflow

The repository workflow is defined in `.github/workflows/ci.yml`.

It runs for:
- Pull requests targeting `master`.
- Pushes to `master`.
- Manual `workflow_dispatch` runs.

## Checks

1. Uses Node.js 24.
2. Runs `node --check` against JavaScript source files in the checkout, excluding Git internals, dependency folders, and Python virtual environments.
3. Discovers JavaScript test files named `*.test.js`, `*.spec.js`, or `test-*.js` and runs them with Node's built-in test runner.
4. Fails when no JavaScript test files are found, so an empty test run cannot be mistaken for a successful test suite.
5. Runs `git diff --check` against the pull-request base or preceding push commit to catch whitespace errors.

## Security and deployment boundaries

- The workflow has read-only repository permissions.
- It does not require provider keys, Supabase secrets, Cloudflare credentials, or Render credentials.
- It does not call paid AI services.
- It does not deploy or modify hosting configuration.
- It does not merge pull requests or change branch protection settings.

## How to activate

This workflow is on the `ci/node-quality-gates` branch. Open and review its pull request, then merge it into `master` when approved. GitHub Actions will then run the workflow for later pull requests targeting `master`.

For already-open pull requests, push a new commit or update the branch after the workflow is present on `master` to request a fresh run.

## Current limitation

The workflow validates JavaScript syntax and Node.js test suites. It is not a substitute for browser-based end-to-end testing, live PostgreSQL migration testing, R2 upload integration tests, FFmpeg worker tests, security review, or deployment smoke tests. Those should be added as their corresponding components become available.
