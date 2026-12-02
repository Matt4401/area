---
status: proposed
date: 2026-12-02
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
---

# ADR-0009: Target customer profile

> **Decision:** AREA targets **small and medium-sized companies (SMEs)**, both their **development teams** and their **non-technical teams** (HR, management, operations).
> **Why:** an SME covers a scope wide enough to justify a varied connector catalogue and real time-saving workflows, while staying small enough that nobody there runs an in-house automation platform.

## Context

The subject asks that every workflow we offer saves the user real time or effort, and that connectors are valued for the use case they enable, not for their count. Without a target customer, "real use case" has no reference: we cannot decide which services to connect first, which workflows to demo, or what "time saved" means.

We are students in an IT school ("la tek"). The use cases we know best are those of software teams. But a product that only serves developers competes with tools they already script themselves (CI, bots, GitHub Actions), and leaves out the people who gain the most from no-code automation.

## Decision drivers

1. **Scope wide enough**: the profile must justify connectors on both the technical side (code hosting, CI) and the business side (communication, HR, calendars, documents).
2. **Real time savings**: the customer must have repetitive cross-tool tasks and no dedicated team to automate them.
3. **Use cases we understand**: we must be able to write credible workflows and judge whether they help.
4. **Reachable in a student project**: no enterprise requirements (SSO federation per tenant, compliance audits, on-premise installs) that would eat the project time.

## Options compared

|                                      | Individual users | **SMEs (dev + business teams)** | Dev teams only | Large companies |
| :----------------------------------- | :--------------- | :------------------------------ | :------------- | :-------------- |
| Breadth of connectors justified      | 🟡 Personal apps | 🟢 **Technical and business**   | 🔴 Dev tools only | 🟢 Very wide |
| Repetitive cross-tool work           | 🟡 Some          | 🟢 **A lot, no one to automate it** | 🟡 Already scripted by the devs | 🟢 A lot |
| Already has an automation solution   | 🟢 Rarely        | 🟢 **Rarely**                   | 🔴 Often (CI, bots) | 🔴 Often (internal tools, Zapier/Power Automate contracts) |
| Use cases we understand              | 🟢 Yes           | 🟢 **Yes, dev side first-hand** | 🟢 Yes         | 🔴 Little |
| Requirements reachable in the project | 🟢 Yes          | 🟢 **Yes**                      | 🟢 Yes         | 🔴 SSO per tenant, compliance, on-premise |

## Decision

- The reference customer is an **SME** with a development team and non-technical teams (HR, management, operations) that share tools.
- Every connector and workflow we propose is justified against a concrete SME use case, and states **who** in the company saves time and **on what task**.
- The catalogue grows from both ends:
  - **dev side**: code hosting, issues, pull requests, releases (see [ADR-0006](0006-mvp-service-split.md#mvp-connectors));
  - **business side**: team communication, then tools such as calendars, mail, documents, HR tools.
- Workflows that cross the two sides (e.g. a release on GitHub notifies the whole company) are favoured: they are where an SME has no other tool.

## Security

| Aspect           | Content |
| ---------------- | ------- |
| Attack surface   | No technical surface by itself. It drives which third-party services we hold delegated tokens for, and those tokens give access to company data (code, internal messages, HR data later). |
| What we get      | A clear asset list to protect: company repositories and internal channels first. |
| What we must do  | Request the **narrowest OAuth scopes** each workflow needs; keep tokens encrypted at rest (SEC-CRYPTO) and out of logs (SYS-SECRETS). Business-side connectors with personal data (HR) must be listed in the data inventory before they are added (SEC-GDPR). |
| Residual risks   | One AREA account holds tokens to several company tools: a compromised account opens all of them. No per-company tenant isolation or admin approval of connections in the MVP. |
| Related features | SEC-CRYPTO, SEC-GDPR, SEC-AUTH, ENG-ADMIN |

## Consequences

**Good**

- Every connector and workflow has a reference to be judged against ("which SME team saves time, on what?").
- The catalogue can cover both technical and business services without looking like a list of random APIs.
- Dev-side use cases, which we know first-hand, give a fast and credible start.

**Bad**

- A wide scope tempts us to add many connectors. Quality over quantity still applies: a connector without an SME use case is not added.
- Business-side tools common in SMEs (Microsoft 365, Google Workspace) have heavier onboarding (app registration, admin consent) than dev tools.
- No multi-tenant model (company, members, roles) in the MVP: an SME is represented by individual user accounts.

## Confirmation

- [ ] Each connector page in the docs names the SME team it serves and one workflow it enables.
- [ ] The MVP demo workflow states the task it replaces and the time it saves.
- [ ] At least one workflow in the final catalogue crosses the dev side and the business side.

## Related

- [ADR-0006: MVP service split](0006-mvp-service-split.md#mvp-connectors): first connectors chosen for this profile.
- [MVP scope](../mvp.md).
- Requirements: [CLAUDE.md](https://github.com/Matt4401/area/blob/main/CLAUDE.md).
