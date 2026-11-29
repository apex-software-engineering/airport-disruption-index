## What is published

| Series                 | Definition                                                                   |
| ---------------------- | ---------------------------------------------------------------------------- |
| **ADI** (headline)     | Airport-minutes with an active GS **or** GDP at a panel airport.             |
| **ADI-GS** (sub-index) | Airport-minutes with an active GS at a panel airport. GDPs are not counted.  |
| Per-airport breakdown  | Both series for each of the 20 airports.                                     |
| Hourly running value   | Both series per UTC hour, for today (`/api/v1/current`) and in every print.  |
| Daily settlement print | The immutable, hashed value for a UTC day, published after the cutoff below. |

The range of each daily value is 0 to 28,800 (20 airports × 1,440 minutes).

## The panel

The top 20 of the [FAA Core 30](https://aspm.faa.gov/aspmhelp/index/Core_30.html) airports ranked by
FAA calendar-year 2024 commercial-service enplanements
([FAA CY2024 enplanements](https://www.faa.gov/airports/planning_capacity/passenger_allcargo_stats/passenger/arp-cy2024-commercial-service-enplanements.pdf)),
in rank order:

`ATL DFW DEN ORD LAX JFK CLT LAS MCO MIA PHX SEA SFO EWR IAH BOS MSP FLL LGA DTW`

Why this panel: the Core 30 is the FAA's own list of airports with significant activity, so the
panel is not our selection; enplanements are a published, auditable ranking; 20 airports keeps the
index focused on the hubs whose disruptions propagate through the system. Codes are FAA 3-letter
identifiers, which is what the source feed uses. The panel is fixed for v1. Changing it is a
methodology release and a level break (see Versioning).

## Source

One source: the FAA NAS Status airport feed,
`https://nasstatus.faa.gov/api/airport-status-information` (XML). See [sources.md](sources.md).

- A **ground stop** is an entry in a `Ground_Stop_List` (`Program` elements; `Ground_Stop` is
  accepted as the same thing).
- A **ground delay program** is an entry in a `Ground_Delay_List` (`Ground_Delay` elements).
- An airport is identified by the entry's `ARPT`, matched exactly against the panel codes.
- `Delay_type` blocks are classified by the list element they contain, not by `Name`, because the
  same `Name` can repeat across blocks and older payloads omit it on uncounted blocks. Every block
  is read. A block holding a GS or GDP list must carry exactly one `Name`, `Ground Stop Programs` or
  `Ground Delay Programs` respectively; otherwise the round fails (`parse_error`). The XML
  declaration and processing instructions are ignored.
- Arrival/departure delays, airspace flow programs and airport closures are parsed and recorded in
  the receipt as `ignored`; they never count. Any other list is recorded as `unrecognized`; it never
  fails the round and never counts.
- A GS or GDP list holding an element we do not know fails the round (`parse_error`). Skipping it
  could silently drop an active program, which is worse than a visible gap. So does a document
  without exactly one `AIRPORT_STATUS_INFORMATION` root, or a GS/GDP list anywhere other than
  directly inside a `Delay_type` block.
- The root may hold only `Update_Time`, `Dtd_File` and `Delay_type`, the elements every archived and
  sampled production payload carries (feed adapter `faa-nas-xml/2` onward). Any other root element
  fails the round (`unrecognized_structure`), because a renamed wrapper would otherwise read as an
  all-clear. A calm payload with no `Delay_type` block is valid.
- A `Delay_type` block named `Ground Stop Programs` or `Ground Delay Programs` must hold exactly its
  own list (`Ground_Stop_List` or `Ground_Delay_List`), once, and nothing else (feed adapter
  `faa-nas-xml/2` onward). A renamed list, an extra or repeated list, no list or the other program's
  list fails the round (`unrecognized_structure`), because a renamed list under a counted name would
  otherwise read as an all-clear.
- Receipts parsed by `faa-nas-xml/1`, which made neither structure check, are still rebuilt with
  that rule.

The index is **sample-based**. The feed carries no start times, and its GS `End_Time` is
airport-local text with no date. Neither is used: a program counts only in slots where a valid
observation shows it, and nothing is inferred from `End_Time`, `Avg` or `Max`. Those fields are kept
verbatim in the receipt for reference.

## Rounds and slots

- The day is the **UTC** day, divided into **288 five-minute slots**.
- A **round** is one poll of the feed. It belongs to slot `floor(fetchedAt, 5 min)`, where
  `fetchedAt` is when the whole response body arrived. Its id is the slot start at minute precision,
  e.g. `2026-11-17T20:45Z`.
- A collector runs every 5 minutes (Vercel Cron). It can be run again safely.

### Valid observation

A round is **valid** when all of these hold; otherwise it is **invalid** with one reason:

| Check                                                                                                                                                  | Reason if it fails       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| A response arrived (15 s timeout)                                                                                                                      | `network_error`          |
| HTTP status is 200                                                                                                                                     | `http_status`            |
| The body is UTF-8, well-formed XML with root `AIRPORT_STATUS_INFORMATION`, a parseable `Update_Time` and well-formed GS/GDP lists                      | `parse_error`            |
| The root holds only `Update_Time`, `Dtd_File` and `Delay_type`, and each counted-program block holds exactly its list (adapter `faa-nas-xml/2` onward) | `unrecognized_structure` |
| `Update_Time` is at most **900 s** before `fetchedAt`                                                                                                  | `stale_feed`             |
| `Update_Time` is at most **120 s** after `fetchedAt`                                                                                                   | `feed_ahead_of_clock`    |

The last check is a v1 refinement: a feed time well ahead of our clock means one of the two clocks
is wrong, and slot assignment depends on ours. The feed updates about once a minute, so 120 s allows
ordinary skew. An invalid round counts as **not received**.

**Quorum is 1, by design.** This is a single-source index. There is no second source to vote
against, so a round stands or falls on its own checks. The undocumented `/api/airport-events` JSON
is noted in [sources.md](sources.md) as a possible future cross-check; it is not used in v1.

### One round per slot

The archive keeps one receipt per slot. **The first valid round written wins**: once a valid receipt
is stored for a slot it is never replaced, and any later round in that slot is a duplicate and is
dropped. An invalid receipt stands only until a valid round is written in the same slot, which
replaces it. Precedence is the order of writes to the archive, not fetch times.

**Admission deadline.** Before any storage I/O, the collector checks that it is earlier than **60
seconds after the end** of the round's slot; a round that fails this check is not stored. The check
is on admission, so an admitted write can finish later: the collect function runs for at most 60 s,
so the last admitted write of day D (slot 23:55Z, admitted until D+1 00:01Z) is done by about
00:02Z, at least 28 minutes before the 00:30Z settlement cutoff. Every receipt a print reads is
therefore final. The API serves a valid receipt and its raw body with immutable cache headers,
because a valid receipt is never replaced, and an invalid one (or the 404 for its missing body) with
`no-store`.

## Airport-minutes

In each slot, each panel airport whose state shows an active GS or GDP contributes **5
airport-minutes** to the headline, **at most once per slot**: an airport with both a GS and a GDP,
or with the program listed twice, still contributes 5. The GS-only sub-index counts the same way
with GS only.

## Carry/suspend ladder

Each slot has one status:

| Status     | Meaning                                                                       | Contributes                      | Coverage |
| ---------- | ----------------------------------------------------------------------------- | -------------------------------- | -------- |
| `observed` | The slot has a valid round.                                                   | That round's state               | Yes      |
| `carried`  | No valid round, and the last observed slot is 1 or 2 slots earlier (≤10 min). | The last observed state, flagged | No       |
| `missing`  | No valid round and nothing to carry.                                          | 0                                | No       |
| `pending`  | The slot has not ended and has no valid round yet (running value only).       | 0                                | No       |

Carrying never extends past 2 slots, never guesses, and never extrapolates. An all-clear state
carries the same way as an active one.

**The ladder restarts each UTC day** (refinement): slot 0 never carries from the previous day's
slot 287. A day's print therefore depends only on that day's receipts, which makes it independently
reproducible from one day of data.

## Coverage and day status

Coverage = valid rounds / 288. Carried slots do not count. Status is compared in integers
(`valid × 100 ≥ threshold × 288`), so float rounding cannot move a boundary:

| Status      | Coverage        | Valid rounds | Print                                     |
| ----------- | --------------- | ------------ | ----------------------------------------- |
| `final`     | ≥ 95%           | ≥ 274        | Value published, settlement-eligible      |
| `degraded`  | ≥ 80% and < 95% | 231–273      | Value published, flagged, does not settle |
| `suspended` | < 80%           | ≤ 230        | **No settlement value**, only the reason  |

`coverage.percent` in responses is rounded to 2 decimals for display. Status comes from the integer
count.

## Settlement

- Day D settles at **D+1 00:30Z** (the cutoff), and its print is published by **D+1 01:30Z** (the
  publication deadline). A cron builds the print at 00:30Z and runs again at 00:45Z and 01:00Z.
  Every settle run, these and the later ones from 04:30Z to 06:00Z, retries each day whose cutoff
  passed in the last 48 hours, so a missed run is recovered the same morning. A run after the print
  exists changes nothing, and no run ever overwrites a print. See
  [Settlement rules](methodology.md#settlement-rules).
- The print is built only from day D's stored receipts, each checked against its own `receiptHash`
  first. The day index that serves the running value is a cache of those receipts: each collect
  reconciles it against a listing of the day's receipts, and settlement rebuilds it. Settlement
  never reads it. No round can be added after the last slot's admission deadline (D+1 00:01Z),
  because a round's slot is set by its fetch time.
- A **print** (`GET /api/v1/days/{date}`) contains: date, revision, correction (null on revision 1;
  see [Revisions](#revisions)), methodology version, parameter hash, `settlesAt`, coverage, the
  result (status, value, GS-only value, per-airport minutes and hourly series, or for a suspended
  day only a reason), every round's id, status and `receiptHash`, and `printHash`.
- `printHash` = sha256 of the canonical JSON of the print without `printHash`.

### Revisions

None after settlement, except a **correction print**: revision 2 or later. Its `correction` names
the `printHash` it supersedes (`supersedesPrintHash`) and states the `reason`, records when the
operator issued it (`issuedAt`), and holds `windowOverride`: null, or the written justification for
a correction issued after its window (rule 8). The original stays published (`revisions` in the day
response lists every revision; `print` is the latest). Corrections exist for operational faults such
as a misconfigured deployment. They are never used to apply a later methodology to past days. Who
may issue one, and until when, is under [Settlement rules](methodology.md#settlement-rules).
