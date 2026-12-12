# Writ Bench

Paired SQLite tasks · claude-fable-5-1 · 2026-12-12T12:49:03.146Z · seed 41

| Condition | First pass | Final pass | Input | Output | Tokens | Seconds | Retries | Repeated errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Without Writ | 20/20 | 20/20 | 18214 | 12827 | 31041 | 172.68 | 0 | 0 |
| With Writ | 20/20 | 20/20 | 20156 | 12342 | 32498 | 166.24 | 0 | 0 |
| Teacher, separate setup | 20/20 | 20/20 | 301278 | 3076 | 304354 | 162.76 | 0 | 0 |

20 of 20 pairs had a verified strategy. Writ gained 0 final passes and lost 0.
Token savings -4.7%. Elapsed time savings 3.7%. Negative values indicate an increase. Combined targets missed.

## Per task

Cells give final outcome, total tokens and wall time. Each arm gets one retry on failure.

| Task | First arm | Hint | Without Writ | With Writ |
|---|---|---|---|---|
| Consolidating coverage | writ | Yes | Pass · 1915 · 12.19s | Pass · 1548 · 7.19s |
| Reconciling independent ledgers | control | Yes | Pass · 1309 · 6.34s | Pass · 1296 · 5.03s |
| Longest unbroken streak | writ | Yes | Pass · 1672 · 9.46s | Pass · 1439 · 6.64s |
| Session boundaries | control | Yes | Pass · 1981 · 14.60s | Pass · 1503 · 8.25s |
| Bounded support episodes | writ | Yes | Pass · 1806 · 9.92s | Pass · 1980 · 10.66s |
| Cohort retention | control | Yes | Pass · 1478 · 7.30s | Pass · 1577 · 8.05s |
| Temporal lookups | writ | Yes | Pass · 1649 · 9.06s | Pass · 2000 · 11.35s |
| Applying ordered revisions | control | Yes | Pass · 1046 · 3.86s | Pass · 1151 · 3.74s |
| Distribution statistics | writ | Yes | Pass · 1623 · 9.98s | Pass · 1661 · 8.65s |
| Calendar windows on sparse data | control | Yes | Pass · 1117 · 4.17s | Pass · 1244 · 4.26s |
| Ordered conversion windows | writ | Yes | Pass · 1184 · 4.38s | Pass · 1401 · 6.01s |
| Balance crossings | control | Yes | Pass · 1323 · 7.25s | Pass · 1941 · 12.06s |
| Requirement coverage | writ | Yes | Pass · 1476 · 8.14s | Pass · 1554 · 8.13s |
| Simultaneous resource demand | control | Yes | Pass · 1776 · 10.77s | Pass · 1845 · 10.81s |
| Ranked business metrics | writ | Yes | Pass · 1120 · 4.22s | Pass · 1322 · 5.32s |
| Recursive dependency expansion | control | Yes | Pass · 1430 · 7.49s | Pass · 1590 · 8.91s |
| Recoveries after consecutive failures | writ | Yes | Pass · 2138 · 15.09s | Pass · 2225 · 13.99s |
| Reconciling opposite directions | control | Yes | Pass · 1192 · 4.50s | Pass · 1333 · 5.15s |
| Partial fulfillment across ordered rows | writ | Yes | Pass · 1768 · 10.61s | Pass · 1818 · 9.34s |
| Exact proportional allocation | control | Yes | Pass · 2038 · 13.32s | Pass · 2070 · 12.72s |

Inputs include cache reads and writes. Elapsed time includes startup, grading, retries and Writ operations where used. A repeated error means both attempts failed with the same grader fingerprint. One pair per task is exploratory. Provider latency and caching can affect results.
