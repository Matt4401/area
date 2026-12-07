---
name: area-feature-catalogue
description: AREA additional features catalogue (ids, difficulty, acceptance criteria). Use when selecting, revising, scoping, implementing or checking an additional feature such as AI-NODE, ENG-ASYNC, SEC-CRYPTO, SYS-K8S, or when computing the D score.
---

# Additional features catalogue

Selection is made and justified at Plan, may be revised once at MVP, then frozen. A feature counts only if **every** acceptance criterion is observable. Any documented claim may be demonstrated live on request. Full criteria: `apps/docs/subject/area-additional_features.pdf`. The team's current selection is in `apps/docs/src/mvp.md`.

For every selected `SEC-*` feature, also follow the `area-security-evidence` skill.

Rules from the subject:
- Difficulty: 1 = small, 2 = medium, 3 = large, including tests and documentation. Choose against the group's weaknesses and across domains. If a feature proves much harder than estimated, tell the local manager while the selection can still change, and mention it in the post-mortem.
- A feature that is not fully delivered contributes no points, though it still counts as engineering evidence for the defense.
- Where a criterion is met by a document, its claims must be demonstrable live; a document nobody can defend is not a deliverable.
- Customers' wording may be imprecise: identify the real need before implementing.
- Dependencies: AI-EVAL requires AI-NODE (both count toward the selection). AI-GUARD, AI-MULTIMODAL and AI-PROMPT do not require AI-NODE; a deterministic implementation shared with AI-NODE counts once. ENG-RETRY never requires ENG-ASYNC. SYS-K8S never requires SYS-HEALTH or SYS-SECRETS. SYS-RELEASE never requires SYS-HEALTH.
- The table is a summary. Per-feature criteria and the customer's words are in the PDF; read it before claiming a feature is done.

| Id | Topic | Diff. | Core of the acceptance criteria |
|---|---|---|---|
| AI-EVAL | Model evaluation | 2 | ≥ 15 labelled examples with provenance, reproducible metric command, deterministic control, ≥ 2 dated measurements. Requires AI-NODE. |
| AI-GUARD | Prompt injection defense | 2 | ≥ 20 attack payloads run by one command, third-party content never an instruction, fixed PII category list, PII stripped from outbound request and restored byte for byte, blocked attempts logged. |
| AI-MULTIMODAL | Multimodal inputs | 2 | Node turns audio/image into text via key paths, deterministic impl, size/duration limits, unsupported format refused cleanly, retention stated. |
| AI-NODE | Autonomous AI node | 3 | AI node in the key path mechanism, provider abstraction (real + deterministic) switched by config, cost controls, caching, dry run, ≥ 2 use cases, declared keys checked at save. |
| AI-PROMPT | Prompt versioning | 1 | Prompts versioned outside code, version chosen by config with rollback, one command compares two versions on ≥ 10 inputs, ≥ 2 dated comparisons. |
| AI-REVIEW | Human validation | 2 | Review node suspends run (survives restart), web approves/edits/rejects, timeout to a configured terminal state, mobile lists only. |
| ENG-ADMIN | Administration area | 2 | Admin role, inspect/disable users and services, no token exposure, audited admin actions. |
| ENG-ADR | Architecture decision records | 1 | ≥ 3 dated ADRs with status (one on the workflow engine), real alternatives, consequences, superseding links. |
| ENG-ASYNC | Asynchronous execution | 3 | Execution outside the request, existing broker/queue (justified), separate worker survives stop/restart without losing work, timeouts, capacity via config. |
| ENG-EXT | Extensible connectors | 2 | Common documented node interface, startup registration, adding a node touches only that node, contributing procedure run live, `about.json` auto-updated. |
| ENG-RETRY | Retries and idempotency | 2 | Bounded retries with backoff (no broker needed), idempotent side effects, dead letter store with inspect/replay, policy in config. |
| ENG-TEMPLATES | Shareable templates | 3 | Export AREA as a portable credential-free file, import and bind to own subscriptions, missing service reported by name, tampered file rejected, versioned format. |
| SEC-AUTH | Authentication hardening | 2 | Exact redirect allow list, replayed/unsolicited callback rejected, code interception mitigated, same on mobile, rate limits with 429 + retry signal, no permanent lockout, attempts logged without passwords. |
| SEC-CRYPTO | Encryption at rest | 2 | Tokens encrypted with an authenticated cipher, key outside source/repo/DB, no tokens in logs, key rotation documented, tampering detected. |
| SEC-DEPS | Dependency scanning | 1 | Automatic scanning on server + both clients, blocking severity threshold, reachable report, accepted findings justified. |
| SEC-GDPR | Personal data compliance | 2 | Data inventory, self-service export, account deletion (incl. token revocation), enforced retention of execution records, backup policy. |
| SEC-SSRF | SSRF protection | 2 | Demo before fix, private/loopback/reserved ranges blocked, DNS rebinding blocked, redirects handled, scheme allow list, blocked calls logged, timeout and size limits. |
| SEC-THREAT | Threat modeling | 3 | Threat model incl. workflow execution and outbound calls, attack chain in a recognised framework, mitigations and detections per step, chain replayed, ≥ 2 detection indicators implemented. |
| SYS-BACKUP | Backup and restore | 2 | Scheduled timestamped backups outside the DB container, one-command restore demoed after data loss, stated RPO, tokens protected in backups. |
| SYS-HEALTH | Health checks | 1 | HTTP health endpoint per dependency (DB, auth providers, hook runner), failing status on required failure, answers < 1 s, no secrets leaked. |
| SYS-K8S | Container orchestration | 3 | Versioned manifests for the whole product, runs on a cluster during defense, multiple server replicas survive a pod deletion, config/secrets from cluster objects, live diagnosis with kubectl. |
| SYS-OBS | Observability | 3 | Persisted immutable run records, metrics in a standard format, provisioned dashboard, web view of usage and most failing AREA, single store of execution records. |
| SYS-RELEASE | Release automation | 2 | Images built once per main commit and tagged by commit, tag → automated release with APK and changelog, deploy pulls images, automatic rollback on failed check, one-command redeploy, README badge. |
| SYS-SECRETS | Secrets management | 1 | Clean secret scan (or revoked history), complete `.env.example`, fresh clone runs, secrets via env/orchestrator only, no secrets in logs. |
