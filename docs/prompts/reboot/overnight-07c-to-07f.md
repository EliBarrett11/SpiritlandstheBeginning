# Overnight queue (about 8 hours): steps 7c, 7d, 7e, 7f, one at a time

Elliott is asleep and can't answer questions. Work through the steps below **in order, one at a time**. Each one is a full step on its own: its own work, its own tests, its own commit and push, and its own BUILD_LOG entry. Read CLAUDE.md first and follow its rules and speed rules throughout.

Fetch the four step prompts first:

```
git fetch origin prompts/overnight-7c-7f
git checkout origin/prompts/overnight-7c-7f -- docs/prompts/reboot
```

Commit them to main with the first step. They are then in `docs/prompts/reboot/`:

1. `step-07c-kin-work-and-life.md`: start with its **Part 0, the "noodle arms" fix**. It is the most important thing tonight.
2. `step-07d-spiritcaller.md`
3. `step-07e-warriors-and-wanderer.md`
4. `step-07f-kin-clothes-and-hair.md`: only if there is time left.

## How to run the night
- **No questions tonight.** When a prompt says "ask Elliott", or a choice is unclear, pick the option that best fits the unit design sheet and the style bible. Write the choice and the reason in that step's log entry under **"Decisions for Elliott to check"**, and carry on.
- **"Elliott's notes" parts (Part 0b):** there are no new notes tonight, so skip them.
- **The gates.** A step counts as done only when all of these hold:
  - its own tests pass, and so does the full `npm test`;
  - 60 fps on the RTX with its stated unit count, worst frame under 20 ms;
  - Kin (and warrior) GPU about 4 ms or less;
  - for 7c, the Part 0 bone-length tests (every bone within 1 %) pass.

  Then commit, push to main and move on to the next step.
- **If a gate fails:** you get 3 fix attempts. If it still fails:
  - commit the work so far on a branch `wip/step-NN` (not main);
  - write what failed and what was tried in the log;
  - **stop the chain.** Do not start the next step on a broken base.
- **Time:** keep an eye on the clock. If a step's first 2 hours pass with no end in sight, cut its least important part, finish the rest properly, and list the cut in the log. Never leave main broken or half-pushed.
- Run long commands in the background, and run only the changed tests while working (CLAUDE.md speed rules).

## In the morning
Put a **"Morning summary"** at the very top of `docs/BUILD_LOG.md`, above the step entries:
- for each step: done / stopped / not reached, with its commit;
- the result of the noodle-arms fix in one line, and the worst bone-length ratio before and after;
- perf for each step: fps, worst frame and Kin GPU;
- the videos and shots Elliott should watch first, with paths;
- every "Decision for Elliott to check", collected in one list;
- the total time and what took longest.

Commit and push that last.
