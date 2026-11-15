# Run Log

<!--
Append-only routing memory. One row per completed or escalated task.

Purpose: back the human's sense of "how often" with routing/process memory. Detailed chronology and decisions belong in `journals/YYYY-MM.md`; this log keeps routing intuition honest and lets lessons accumulate as rubric cases instead of being re-learned.

The serialized entry owner (Motoko, direct-entry Misato, or Lily) appends a row
when a task completes or escalates. Delegated children report through Koto instead. Humans prune and curate. This is a memory aid, not a
metrics system - resist the urge to add fields.
-->

## Lessons (rubric cases)

<!--
One line per lesson, newest last. The entry owner may PROPOSE a line when
hindsight shows a routing miss; the human keeps, edits, or deletes it.
Misato reads this section before routing.

Format: - <situation> → <right route> (<why>)
-->

## Runs

<!--
Columns:
  entry     motoko | misato | lily
  lane      direct | fast | full   (formal pipeline; Lily rows use "lily")
  cycles    review cycles consumed (implementation retries)
  findings  finding types raised (impl/contract/req/arch/human), or "-"
  esc       escalated? no | motoko | user
  hindsight one short phrase: was the entry/lane right in retrospect?
-->

| date | task | entry | lane | cycles | findings | esc | outcome | hindsight |
|---|---|---|---|---|---|---|---|---|
