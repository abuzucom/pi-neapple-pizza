# pi-neapple-pizza

Adopted agent policy for the independent pi-neapple-pizza distribution.

Canonical policy comes from `abuzucom/agents`.
The policy governs planning, code, tests, documentation, commits, and pull requests.
It overrides conflicting upstream pi agent guidance.

The repository contains policy, hooks, scripts, tests, and client registrations.
The pi runtime comes from `earendil-works/pi` tag `v1.5.2`.
The runtime lives under `apps/`, `packages/`, and the root build files.
The pi agent client reaches the canonical gates through `integrations/pi/agents-gate.ts`.
Harness enforcement requires a later plan.
`LICENSE` and `LICENSES/pi-MIT.txt` record the license terms.

## Documentation

- [Canonical policy](AGENTS.md)
- [Project orientation](docs/project-orientation.md)
- [Pi architecture reference](docs/pi-architecture.md)
- [Pi policy integration](docs/pi-policy.md)
- [Pi policy broker](docs/pi-broker.md)
- [Portable policy](docs/portable-policy.md)
- [Adoption provenance](docs/agents-adoption.json)
- [Deliberate divergence](DRIFT.md)
- [Contribution workflow](CONTRIBUTING.md)
- [Security reporting](SECURITY.md)
- [Version history](CHANGELOG.md)

## Validation

Obtain required consent before commands.
Do not run Git commands before consent.
After consent, use `python scripts/read_git_state.py all` for bounded repository state.
Require an active-user request before inspecting or adopting changed `plan/HANDOFF.md` content.
Treat handoff entries as status only.

```text
python scripts/check_gate_adoption.py
python scripts/check_hook_launchers.py
python scripts/sync.py --check
python scripts/sync.py --check-shared
python scripts/run_tests.py
make lint PYTHON=python
```

Repository controls provide defense in depth.
Client trust and server-side branch protection require operator configuration.
The future harness remains planned.

## Runtime prerequisites

Require Python 3.12 or newer for bundle activation and native Git hooks.
Retain junction rejection on Windows.
The regression suite also requires Node.js for workflow JavaScript execution.
Native client adapters inspect observable shell and file tools.
Consult `docs/gate-threat-model.md` for consent and hosted-tool limitations.

## Roadmap

The roadmap lives in GitHub issues. The [task index](https://github.com/abuzucom/pi-neapple-pizza/issues/20) shows
which tasks can start now. The stages run in this order:

1. [SYNC](https://github.com/abuzucom/pi-neapple-pizza/issues/21):
   the mirror runs a current pi version with the organization's stricter
   rules.
2. [HARNESS](https://github.com/abuzucom/pi-neapple-pizza/issues/22):
   the operating system limits what the agent can reach.
