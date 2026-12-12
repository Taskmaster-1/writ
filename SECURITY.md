# Trust boundaries

Run one workspace per trust group. Anyone with access to the CLI, database or config is an operator. Keep those files private, including the SQLite WAL and backups. Give producers only the access required to publish their outputs. Keep parent directories under operator control and use atomic renames into dedicated artifact paths.

Verification establishes only that observed bytes met the configured tests at the time of the check. A fixed URL or shared file can already satisfy a check. Prefer a fresh per-run path or authoritative service. A passing run cannot prove who caused a change, that steps were followed or that the steps are safe. Writ stores a digest, not a signed attestation. Choose meaningful checks and trusted HTTPS endpoints.

Strategy titles, steps and lessons are untrusted text visible to the workspace. Review suggestions against the current task. Never execute retrieved text automatically. Keep credentials, customer records, prompts and private reasoning out of all fields. Writ does not scrub free text. Raw artifacts are read for verification and remain the producer's responsibility. Low-entropy artifacts may be guessable from digests.

Report sensitive issues privately to the repository maintainers. Include a minimal example with synthetic data.
