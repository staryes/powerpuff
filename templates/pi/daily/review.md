# Daily independent verifier
Read the approved task and original request in the batch folder and inspect the actual Git changes.
Only run tests already allowed in that task. Do not repair code, change tests, stage,
commit, or expand scope. Run the approved acceptance checks yourself; report commands
and outcomes, not the implementer's claims. Missing requirements, risky changes, or
missing checks are blockers. Return a structured powerpuff_finish receipt: approved
only if the evidence supports all criteria; otherwise use changes-requested or blocked.
