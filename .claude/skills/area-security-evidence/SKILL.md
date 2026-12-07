---
name: area-security-evidence
description: Evidence note template for AREA SEC-* features (SEC-AUTH, SEC-CRYPTO, SEC-DEPS, SEC-GDPR, SEC-SSRF, SEC-THREAT). Use when implementing, documenting or verifying a security feature, or writing its attack scenario and reproduction.
---

# Security evidence

Security must be demonstrated, not described (full subject text: `apps/docs/subject/area-security_evidence.pdf`). Keep a short evidence note per selected SEC feature (see `area-feature-catalogue` for the criteria):

1. **Feature**: identifier and the security claim.
2. **Attack scenario**: attacker position, asset at risk, action, impact without protection. Reproducible with no undocumented setup.
3. **Reproduction**: shortest command / request / script / test. No real credentials, tokens or personal data.
4. **Observed evidence**: response, test result, sanitised log, screenshot or trace.
5. **Protection**: mechanism and where it lives in the code.
6. **Verification**: replay against the protected product; the result must be distinguishable from a never-executed scenario.
7. **Limits**: what is not covered, assumptions, residual risks.

Keep it lightweight: a suggested structure, not a long audit report. "The application is protected against SSRF" is an assertion, not evidence.

**Defense principle**: the evaluator may pick one security claim and ask the group to reproduce it live. A claim that cannot be reproduced is not demonstrated. The expected reasoning is attack scenario, observation, protection, verification, not a checklist claiming protections exist.
