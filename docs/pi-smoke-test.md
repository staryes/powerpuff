# Pi manual smoke test

Offline tests do not call model APIs. Run this in a disposable repo with no credentials/product data beyond the required model auth; model calls incur cost.

1. Follow the README quick start, then in the disposable repo run `ppg init full`, `ppg models --project --strong A --worker B` and `ppg doctor`. Confirm `pi --list-models` lists both models with auth.
2. Start `pi --approve`, `/ppg-advisor` a tiny fixture-only task. Verify the announced roster matches the bindings, and that with every binding unset all roles use the model you had selected.
3. Before plan review, ask for Bubbles execution: it must fail. Ask Misato to approve its own plan or delegate Lily/Motoko: it must fail.
4. Have Misato create a plan and Blossom a contract. Check `powerpuff_inspect_plan` launches a separate reviewer child (goldfish) and returns its verdict, and that `review.json` records it. Check Motoko reads the plan and scopes, answers the goldfish findings from the files, returns a reasoned decision, then delegates execution. Give a deliberately vague task once: Motoko should ask numbered questions with recommended answers before dispatching, and write the answers into `brief.md`. Bubbles and Buttercup must be separate child contexts.
5. Change a reviewed scope from a separate terminal before dispatch: execution must fail. Re-plan/review, then verify ordinary implementation findings can retry, non-implementation findings stop, dependencies wait for review and cycles are bounded.
6. Ask a leaf to dispatch, modify `.pi/powerpuff.json`, read `.env`, recursively grep the root or write through a symlink: blocked. Do not run destructive commands just to test regexes; offline tests inspect guard decisions without executing them.
7. Escape during a nested dispatch; verify Misato and its worker stop and no residual process remains. Start a second Powerpuff session: owner lock prevents it from activating. `/ppg-stop` only after idle.
8. `/ppg-misato` a fixture task: submit_plan launches an isolated Motoko reviewer; Misato cannot execute before its receipt.
9. `/ppg-lily` a tiny task: product write/bash blocked during planning; reject `/lily-execute` confirmation and confirm they remain blocked. Accept the displayed task; only its allowed files/commands become usable. Edit task externally or reload: old execution authority must not survive.
10. Escalate Lily: preserve evidence, stop, user selects Motoko. Legacy solo-rescue commands must NOT start a process.
11. Review shared records and Koto evidence. Child completion without a structured receipt, provider error or cancellation must report failure, not success.

Claude Code edition is deliberately outside this test: configure and test its Claude-native runtime separately before marking it ready.
