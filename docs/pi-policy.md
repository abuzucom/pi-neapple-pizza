# Pi policy integration

The adopted policy gates the tool calls of Claude, Codex, Gemini, and
Antigravity. pi runs in this repository as an agent client, and no client
registration covers it.

`hooks/pi_client_gate.py` maps one pi tool call onto the canonical gate
scripts and reports the canonical decision.
`integrations/pi/agents-gate.ts` asks the adapter before every pi tool call
and blocks a denied call.

## Load the extension

The repository does not adopt a `.pi` directory. Load the extension by path.

```text
pi -e integrations/pi/agents-gate.ts
```

This repository lists no project extension. A checkout that lists the
extension in `.pi/settings.json` loads it without `-e` after project trust.
`integrations/pi/README.md` names the sessions that skip that entry.

The extension runs the broker with the first `python` on the path outside the
repository. Set `PI_POLICY_PYTHON` to `python3` to select that name. Any other
value blocks every call.

## Gate mapping

The pi client reaches the canonical gates through the broker in
`broker/pi_broker.py`.
The broker pins the decision path and records every decision outside the
repository.
See `docs/pi-broker.md` for the broker and the consent dialog.

| pi tool | Canonical tool | Canonical gates |
|---|---|---|
| `bash` | `Bash` | `block_destructive_bash.py` |
| `powershell` | `PowerShell` | `block_destructive_powershell.py` |
| `read` | `Read` | `block_infrastructure_access.py` |
| `find` | `Glob` | `block_infrastructure_access.py` |
| `grep` | `Grep` | `block_infrastructure_access.py` |
| `ls` | `Glob` | `block_infrastructure_access.py` |
| `write` | `Write` | `block_infrastructure_access.py`, `require_consent.py` |
| `edit` | `Edit` | `block_infrastructure_access.py`, `require_consent.py` |

Every call runs `enforce_branch_name.py` before the gates in the table.
Every shell call runs `enforce_git_identity.py` as well.
Every call runs `scripts/check_gate_adoption.py` before the other gates.

A pi tool with no entry in the table has no canonical inspection path.
The adapter denies it.

The adapter rewrites the pi arguments into the canonical spelling before a
gate reads the request.
A pi `path` becomes the canonical `file_path`.
A pi `newText` becomes the canonical `new_string`.

pi changes some paths before it opens a file.
It strips one leading `@`, replaces Unicode spaces, and expands `~`.
On Windows it also converts paths such as `/c/repo`.
The gates judge the written path and the opened path.
A `file://` path denies. Use the plain path instead.

## Session start

The session start runs `enforce_branch_name.py` and `enforce_git_identity.py`
with the `SessionStart` event.

A failed branch preflight denies the session.
The canonical recovery instruction travels with the decision.
The identity advisory travels as a warning.

## Coverage limits

- An act that a canonical gate puts to a human runs only after an accept in
  the pi terminal interface.
  RPC, JSON, and print sessions block that act.
- The operator owns the `PATH` entries outside the repository.
  A process that changes `PATH` for the pi session selects the interpreter.
- A tool registered by another extension has no inspection path.
  The adapter denies it until the mapping names it.
- The adapter runs the canonical gates as separate processes.
  A repository writer can change the adapter and the gates.
  Tamper resistance requires controls outside the repository.
- pi loads `AGENTS.md` as project context.
  The adapter reinjects no policy at compaction or subagent start.
  A compaction event therefore carries no policy reinjection.
- The adapter gates tool calls only.
  It does not bound the network, the process tree, or the filesystem.
