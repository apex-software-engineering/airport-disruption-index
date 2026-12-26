# Incidents

The operator, Apex Software Engineering LLC, records here every incident that affected collection,
settlement or publication, and every methodology announcement, newest first. Each entry gives the
UTC day, what happened and what it did to the prints. Correction prints are not written here: the
[incidents page](https://airports.apexsofteng.com/incidents) lists every one from the published
prints themselves, under this log.

## Log

- **2026-11-29: indicative ET days 2026-11-22 and 2026-11-23 are currently `PENDING`.** Each is
  proved against two v1 days, and each misses one verified reference: 2026-11-23, whose revision 1
  was attested after its cutoff (see 2026-11-23 below). Their other references, 2026-11-22 and
  2026-11-24, verify as `MATCH`. So their proofs report `PENDING`, not `MATCH`. They could reach
  `MATCH` only through a verified correction revision of 2026-11-23, under the correction rules; a
  receipt conflict with such a revision would make them `MISMATCH`. Their prints are unchanged.
  Follow-up: from 2026-11-29 the operator's Mac mini dispatched the v2.0.0 notice readback every 30
  minutes until its proof reached a Bitcoin block, which it did at 2026-11-29T00:29:04Z (block
  978002). The workflow's own 15-minute schedule is removed by the registry change that records N
  and B; the workflow stays for a manual run.

- **2026-11-29: methodology v2.0.0 announced, effective ET day 2027-01-01.**

  - **What changes.** From ET day 2027-01-01, each settlement print covers the civil day in
    America/New_York (US Eastern), `[00:00, 24:00)` ET, instead of the UTC day. Ordinary days have
    288 five-minute slots. The second Sunday of March has 23 hours (276 slots), and the first Sunday
    of November has 25 hours (300 slots). 2027-01-01 itself is an ordinary 288-slot day,
    `[2027-01-01T05:00Z, 2027-01-02T05:00Z)`. Its settlement cutoff is 2027-01-02T05:30Z (00:30
    EST), and its print is due by 06:30Z (01:30 EST).
  - **What does not change.** The source, panel, slots, observation checks, carry ladder, coverage
    percentages (95% / 80% of the day's slots) and the durations of every deadline. The parameter
    hash changes to `a9fa10889b35417090d909d4f60d9cb9b429a9703d1b626c1c0a95182b7a76e6`.
  - **The last UTC print is 2026-12-31.** **The 5 hours from 2027-01-01T00:00Z to 05:00Z (19:00 to
    24:00 EST on 31 December, 60 slots) are in no settlement print.** They are collected and
    archived, and shown only in the indicative series. No v1 attestation covers them. Their receipt
    list is pinned once, after the fact, by a timestamped file `transition/2027-01-01.json` on the
    attestations branch.
  - **Effective instant.** As v1 rule 4 requires, v2.0.0's effective instant is **00:00Z of a UTC
    day, 2027-01-01T00:00Z**, at least 30 days after this notice. Its first settlement day, ET day
    2027-01-01, starts at 05:00Z (00:00 EST). No rule is amended. **This notice made that date
    conditional on two things, and both were met.** Its public readback had to be recorded, with its
    timestamp proof in a Bitcoin block, by 2026-12-02T00:00Z: see the effective-date record below.
    The follow-up registry change had to be deployed before 2027-01-01T00:00Z: it was first deployed
    at commit `1f9541d00edd3338d555d9052e27c34947d27b8f`, production deployment ready at
    2026-11-29T09:10:35Z (`dpl_2TDkj4Hg7LNohGLB87rb6WvEMFxF`). Had either failed, v1.0.0 would have
    continued, and this log would have said so.
  - **Rules for v2 days.** The settlement rules become version-scoped. v1.0.0 days keep the v1 rules
    word for word. v2.0.0 days follow the v2 rules published with this notice, rules 1 to 8:
    - deadlines are durations from the day's end (cutoff +30 min, publication +90 min, corrections
      until cutoff +24 h);
    - a `final` day may miss 13, 14 or 15 rounds (276-, 288- and 300-slot days);
    - later versions take effect at 00:00 ET of a day. Admission stays strict: a settlement day
      counts only rounds collected under exactly its own version and parameter hash. Only the panel
      totals (ADI and ADI-GS) are settlement values; per-airport and hourly figures are
      informational.
  - **Indicative series.** For the ET days before 2027-01-01, an indicative ET series, computed
    under v2 from the same archived receipts, is at `/api/v1/indicative/…`, labelled "ADI (ET,
    indicative)". It is never a settlement value. Its admission policy accepts receipts collected
    under v1.0.0 or v2.0.0 and is stated in every indicative print.
  - **For exchanges and contract writers.** Pin the `parameterHash` (and version) in contract rules,
    and request prints with `?parameterHash=`. A pinned hash that does not own the requested day
    returns a machine-readable `parameter_hash_mismatch` 404 naming both hashes and the owning
    release. **Contract rules should name a fallback for that outcome**, as they would for a source
    that is unavailable. Do not write multi-day aggregates (weekly, monthly) that span 2026-12-31
    and 2027-01-01: they would mix a UTC day, the gap and an ET day. No v1 print is changed or
    corrected. Corrections are never used to apply v2 to past days (rule 8).
  - **Postponement or withdrawal.** Either had to be announced on this log **no later than
    2026-12-18T00:00Z**, 14 days before the effective instant. Neither was, so v2 can no longer be
    postponed or withdrawn. A postponed v2 would have had a new effective day at least 30 days after
    the postponement notice (a fresh 30 days). A withdrawn v2 would have left v1 in effect with no
    end date and ended the indicative series, its published prints kept and labelled indicative. No
    day is ever printed under two methodologies.
  - **Effective-date record.** This entry is demonstrably public on the site at N, the instant
    recorded once by a public readback of this notice in `notices/2.0.0.readback.json` on the
    attestations branch and timestamped with OpenTimestamps. **It was public from
    2026-11-29T00:16:53.625Z** (N; readback run `46205526180`, `notices/2.0.0.readback.json`). Its
    proof first reached Bitcoin block 978002, at 2026-11-29T00:29:04Z (B), so v2.0.0's notice bound
    is max(N, B) + 30 days = 2026-12-29T00:29:04Z, before the effective instant, 2027-01-01T00:00Z.

  Discussion: issue #11.

- **2026-11-23: attestation reached a Bitcoin block after the publication cutoff.**

  - **What happened.** The day settled at 2026-11-24T00:30Z. The attest run due at 2026-11-24T01:45Z
    started at 11:37Z, about 10 hours late, and did not stamp the day: one read of this site's API
    (`GET /api/v1/rounds/2026-11-23T21:40Z`) returned HTTP 500, and no other attest run was
    scheduled that day. That read returns 200 now. The run due at 2026-11-25T01:45Z started at
    10:29Z, about 8 h 45 min late, reproduced the print (`MATCH`) and stamped it. The proof reached
    Bitcoin block 977505 at <time datetime="2026-11-25T10:41:17Z">2026-11-25T10:41:17Z</time>, 10 h
    41 min after the publication cutoff,
    <time datetime="2026-11-25T00:00:00Z">2026-11-25T00:00Z</time>.
  - **What is unaffected.** Revision 1 is unchanged and public, and it reproduces (`MATCH`) with the
    same `printHash`. Its proof still shows that the print existed by block 977505.
  - **What is lost.** `npm run verify-attestation -- 2026-11-23` reports `MISMATCH` for revision 1,
    and always will. The mismatch is in the timestamp, which is after the cutoff, not in the print.
    Nothing outside the operator's storage rules out a rewrite of the print between settlement and
    block 977505: the calendar accepted the stamp at 2026-11-25T10:31:43Z and the block followed
    about 34 hours after settlement. On every other day so far the block came 9 to 10 hours after
    settlement; a run that starts on time reaches its block about 12 minutes after stamping, roughly
    1.5 hours after settlement.
  - **What it means.** Every scheduled attest run from 2026-11-26 through 2026-11-30 checks 7 days,
    includes 2026-11-23 and reports `1 day(s) not attested`. The scheduled runs of 2026-12-01 are
    the first without it. Runs the operator's Mac mini dispatches check one day and are unaffected.
  - **Follow-up.** The attest workflow has also been scheduled at 05:45Z and 06:45Z since
    2026-11-26, so a failed run is retried the same day. Because GitHub can start scheduled runs
    hours late, from 2026-11-29 the operator's Mac mini is configured to dispatch it at 01:45Z,
    05:45Z and 06:45Z, one day per dispatch; the workflow's own schedules stay as a fallback.

  Discussion: issue #48.

- **2026-11-20: partial day, collector started <time datetime="2026-11-20T04:30:00Z">04:30Z</time>,
  print degraded.** The collector's first round was `2026-11-20T04:30Z`, so the 54 slots from
  <time datetime="2026-11-20T00:00:00Z">00:00Z</time> to
  <time datetime="2026-11-20T04:25:00Z">04:25Z</time> have no round. Revision 1 printed `degraded`
  with 234 of 288 valid rounds (81.25% coverage): its value is published for information and is not
  a settlement value (settlement rule 1). No correction.
