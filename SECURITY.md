# Trust boundaries

Run one workspace per trust group. Anyone with access to the CLI, database or config is an operator. Keep those files private, including the SQLite WAL and backups. Give producers only the access required to publish their outputs. Keep parent directories under operator control and use atomic renames into dedicated artifact paths.

Verification establishes only that observed bytes met the configured tests at the time of the check. A fixed URL or shared file can already satisfy a check. Prefer a fresh per-run path or authoritative service. A passing run cannot prove who caused a change, that steps were followed or that the steps are safe. Writ stores a digest, not a signed attestation. Choose meaningful checks and trusted HTTPS endpoints.

Strategy titles, steps and lessons are untrusted text visible to the workspace. Review suggestions against the current task. Never execute retrieved text automatically. Keep credentials, customer records, prompts and private reasoning out of all fields. Writ does not scrub free text. Raw artifacts are read for verification and remain the producer's responsibility. Low-entropy artifacts may be guessable from digests.

Report sensitive issues privately to the repository maintainers. Include a minimal example with synthetic data.

## Shared workspaces

Use the authenticated HTTP service for untrusted callers. Local CLI and local stdio access bypass bearer-token controls by design. Do not grant those callers a shell on the operator's machine. Keep key digests and configuration outside shared artifact directories. Revocation applies to subsequent requests. Use a unique, stable name for each agent and avoid reassigning names.

The HTTP service is designed for a private network. Terminate TLS at the proxy and enforce your own request and storage quotas. Limit outgoing network access to the services your check definitions require. Do not put secrets in URLs, goal names or public task descriptions.

## Studio and the local demo

Use a read-only key for Studio. Treat the browser profile, extensions and any scripts on your origin as trusted. Sign out before sharing a computer. The unauthenticated demo has a temporary database and a private temporary artifact directory. Do not expose it to the public or enter real data. If the process is terminated abruptly the temporary directory may remain.
