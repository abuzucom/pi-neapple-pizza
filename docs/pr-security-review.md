# Pull request reviews

This repository calls the `abuzucom/agents-personas` reusable reviews.
The pinned agents-personas revision defines the review architecture and trust boundary.
This document describes the pi-neapple-pizza wiring.

## What runs

| Review | Persona | Check run | Caller |
|---|---|---|---|
| Security | foucault | `foucault / security` | `.github/workflows/security-review-pr.yml` |
| Quality | euler | `euler / quality` | `.github/workflows/quality-review-pr.yml` |
| Tests | freeman | `freeman / tests` | `.github/workflows/quality-review-pr.yml` |

The security review starts when `Immutable Compliance` completes.
The quality and tests reviews start when `Convention Sync Check` and
`Immutable Compliance` both pass for the same head.
Each review posts a fenced report and publishes its check run.

Each `uses:` pin and each `personas_ref` name one agents-personas commit:
`e66cbfd223eecf1172cb9bcefe9e4f8038acb631`.
The commit carries release v1.19.1.
Keep the policy and runner pins aligned.
Obtain dependency-specific approval before changing a pin.
Record approved changes in `CHANGELOG.md` and `DRIFT.md`.

The engine supplies the model adapter, the provider profile, and the response
checker from the pinned commit.
This repository holds no adapter or response checker.

Each caller sets `fail_on_block: true`.
A `BLOCK` verdict fails the check.
A `NEEDS-HUMAN` verdict warns and concludes neutral.

A pull request from a fork receives no provider secret.
The security caller prints a skip notice for a fork.
The quality and tests reviews do not start for a fork.
The engine applies the same fork rule.

The `workflow_run` trigger executes default-branch caller code.
A pull request that changes a caller runs the caller on `main`.
Locate each review under the default branch in Actions.

## Reviews that run by label

agents-personas also supplies the adorno, generay, and havel reviews.
The label caller uses `pull_request_target` with the provider secret.
The compliance checker in this repository rejects that combination.
The agents v2.92.0 checker accepts it through a reviewed manifest.
Those three reviews require that checker on `main` first.

## Required repository secret

An active human must configure the provider secret.
Never place the secret in source, documentation, or handoff files.

The active profile in the pinned `engine/model_providers.json` selects the
provider and model.
Each caller maps `secrets.OLLAMA_API_KEY` to the reusable workflow's
`MODEL_API_KEY`.

Configure `OLLAMA_API_KEY` through repository Actions secrets.

An absent provider secret prevents a successful live review.
Report unavailable provider configuration separately from review findings.
Local policy tests do not establish live provider availability.

Obtain approval before changing the provider profile or review execution scope.

## Adoption provenance

`docs/agents-adoption.json` records the policy source and local artifact digests.
`DRIFT.md` records pi-specific choices.
Source-repository adopter records do not establish this repository's registration.
No local test establishes server-side branch protection or client trust.

## Review eligibility

Completed check runs never suppress a model review in the callers.
Verdict text cannot establish workflow provenance.
Each eligible completion can invoke another review for the same head.
The engine reuses a failed result only when its review key matches.
Concurrency remains bounded by the per-head workflow groups.
A later event on the same head waits for a running quality or tests review.
Read-only default tokens do not prevent workflows from requesting broader permissions.
Required-check spoofing requires independent workflow provenance controls.
