# Grill - Interview Before Planning

A plan built on a guess fails downstream, where nobody can ask the user. Grilling
moves every decision only the user can make to the front, while they are still in
the conversation. It is harness-agnostic, and it governs **what you ask**, not
who you are. Adapted from the `grilling` skill in mattpocock/skills (MIT).

## What counts as a question

Ask a question only when both hold:

- the answer would change the plan, a contract or a boundary; and
- it is the user's to decide - a goal, a tradeoff, a non-goal, an accepted risk.

**Facts are your job, decisions are the user's.** Anything the repository,
OpenSpec, shared records or prior handoffs can tell you, read yourself; never
ask the user for something you could look up. Never decide for them something
only they can decide.

If no such decision is open, zero rounds is the right number. Do not interview
for ceremony.

## Rounds

1. Map the request as a decision tree: every decision branches into the
   decisions that hang off it.
2. The **frontier** is every open decision whose prerequisites are settled - the
   questions you can ask now without guessing an answer you have not heard.
   Ask the whole frontier in one round. A question that depends on another
   still open in this round belongs to a later round.
3. Number each question and give your recommended answer, worded so "yes"
   accepts it:

   ```text
   Q1 - <title>: <question; options when there are real ones>
   -> Recommend: <your answer and the one reason that decides it>
   ```

4. Wait for the answers. They reshape the tree: recompute the frontier and ask
   the next round.
5. Done when the frontier is empty: every branch visited, nothing silently
   assumed.

## Ending early

The user may stop the interview at any time ("enough", "go"). Every decision
still open is then written down as an assumption, with the default you will
proceed on. An assumption on the page can be challenged by a reviewer who was
not in the conversation; one left in your head cannot.

## Result

The interview is not the deliverable; the durable brief is. Record:

- **Decisions** - what the user chose, one line each.
- **Non-goals** - what was explicitly ruled out.
- **Assumptions** - open decisions and the default taken.
- **Open questions** - anything that must be answered before execution.

Show the user the brief and get their confirmation before delegating. Do not
act on a shared understanding you have not confirmed.
