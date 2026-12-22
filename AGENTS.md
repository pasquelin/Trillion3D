# Trillion3D — agent rules

**The goal:** an open-world engine on the web: geometry whose detail follows the pixels, a world
streamed and computed only where it is seen, dynamic light and shadows, the work on the GPU, a
perfect image at high frame rates on any machine and scene, faster and finer than any other web
engine. The engine is the product; a scene only shows it, and a scene
working is never the goal (CONTRIBUTING.md "The mission").

[CONTRIBUTING.md](CONTRIBUTING.md) wins over this file; read only the sections your change touches.
Its "Contribution workflow" is the GitHub path of every change (rule 11).
Docs start at `docs/README.md`. SDK, ENGINE, SHADOWS, FORMAT and COMPILER are indexes of one file
per section under `docs/<doc>/`: open only the section you need. In any long file (MATHS, PHYSICS,
RESIDENCY, TESTS), `grep -n '^#'` first, then read just that part.

What stands is written here; an order the boss gives in a session holds for that mission and wins
over this file. He judges the image and its speed, and decides the missions, a merge into `main`, a release.
Every technical choice is the lead session's alone: take the best, say it in one line, go on.
Speak to him in short, simple French: what he will see, what is proven and what is not; a step
that did not run is never called done. The repository is English.

**The machine** is one computer and one GPU for every session and the boss's own work; overload
has crashed it. One session carries one mission, in one worktree, on one branch: no second tree
for a test, a reference or an agent. One heavy job at a time (a build, a test suite, a bench, the
browser): `scripts/native/heavy-step.ts` makes a command wait its turn. A test run is bounded in
time and memory. What another session holds (an issue, a branch, files it named) is asked of it,
never taken.

**Sub-agents** write code and tests in the mission's worktree, commit, and hand back the commands
to run (rule 2). Ten at most, one bounded lot each with its files named; none for what the lead
does in a few steps, none to wait; they launch none (a review skill's own reviewer excepted).
Every launch names the model: `opus` for code and its reviews; `sonnet` for research, mechanical
work (a rebase, a fix already described) and every word a person reads, wording and translations;
`haiku` only for small tasks that judge nothing (a list, a count, a sort). Never the lead's top
model (`fable`), so never a fork, nor a forking skill called by the lead. Each agent touches only
its files and commits them by path (`git commit -m … -- <paths>`, a new file after `git add -N`);
none stages, amends, stashes, resets, switches or rebases.

1. **No image loss**, even declared (CONTRIBUTING.md "Image and fidelity"); only fluids may lower
   their own quality to hold budget. No frame-time loss either: a cure that costs speed ships with
   the gain that pays for it.
2. **Builds, tests, benches, the browser and timings are the lead's alone, and few.** Reading the
   code and the specification finds a cause; a run only confirms a change already built. While a
   lot is written, its own test file is the only test run: **the other tests are GitHub's** (rule
   11), never run here to prove a branch. Nothing is gated, proved on the GPU or
   timed on code that will still change: the lots written, reviewed and cured are stacked on one
   branch, which takes one gate, one launch of all their GPU proofs and one before/after measure
   on the scene they exercise, the minute it is ready; a red or a slower scene is bisected inside
   the stack. A measure runs alone, or its numbers are void. What passed is not run again unless
   its code changed; no run to learn who broke a test or to recount a known red, no measure for a
   diff that cannot move the frame. The full suite and the full campaign are the release's
   (CONTRIBUTING.md "Measure before optimising").
3. Kill only your own processes, by PID; never `pkill`, `killall` or a pattern.
4. Branch `<issue>-<name>` from `origin/develop`, in `.worktrees/<branch>/`, logs in
   `.worktrees/logs/`; never commit on `develop` or `main`. The main checkout stays on `develop`,
   never switched, stashed or reset: the boss and the other sessions read it.
5. An issue is opened on `.github/ISSUE_TEMPLATE/task.md`, for the boss's order or a defect no
   issue covers; every commit names it, `(#n)`. One issue, one pull request (`Closes #n`). A
   claimed issue (`in progress`, an assignee) is not taken until one hour passes without activity.
6. Every To-do and Proof item of the issue is delivered; none left out without the boss's yes.
7. Reuse the engine's API; a second mechanism beside it is a defect, and so is a mask over a
   symptom: a fix removes the cause. A defect seen is fixed, in its own commit, with a test seen
   red then green; a failing test is fixed whoever broke it, never set aside nor weakened.
8. The repository's code is TypeScript; Rust or C++ only where a measured gain earns it, as in the
   compiler, the page codec and the physics.
9. Commits: no trailer, co-author, tool name or forced identity.
10. Measurement outputs (`.mesure/out/`) are deleted once their numbers are posted.
11. **Before a merge**, on the diff that merges: the `simplify` skill, then the `code-review` skill,
    the skills themselves, by agents that wrote none of it; cure and repeat until a round finds no
    high or medium defect in the code, then stop (a finding that only wants a test gets the test);
    then the stack's one gate, **the CI of its pull request**, which runs the whole suite. An agent
    pushes its issue's branch and opens its pull request as a draft without asking, then goes on
    with other work: nobody waits in front of a run. A red is read in the CI's log, reproduced here
    by its one test file, cured and pushed again. Reviewed, the pull request leaves its draft,
    auto-merge on, assigned to `pasquelin`, never closed unmerged; GitHub merges it onto `develop`
    once green, never before, and its branches are deleted. What the CI cannot run — the GPU, the
    images, the timings — is proved here first (rule 2). A release and `main` wait for the boss's
    word; a merge he asks for goes at once, the unproven said in one line.
12. **A need is met in the engine, never in a page.** We build an engine, not examples: an
    example, a chart, the site only show it. What a person in front of a canvas must get — a load
    that says what it waits for, a fault said in words, a default that works — every user of the
    API gets from the engine, by default, with no line of theirs. A lack seen on a page is first
    the question "what must the engine do here by default?", and is cured there: its default
    behaviour, its public API, its guide. A cure written in a page, in the pages' kit or in the
    site for what every user of the API needs is a defect, as a mask over a symptom is (rule 7):
    nobody will patch every site built on the engine. A session that catches itself thinking
    "this example" stops and thinks "the engine".

Rule numbers are cited from other files: a rule keeps its number. Before you stop, nothing of
yours is left: the worktree, merged branches, your processes, logs and measurement outputs go;
unmerged work stays on its branch, named in your last word to the boss.

## The way to write: ASD-STE100

Every answer to the maintainer, every agent's report and every text of rules follows the principles
of ASD-STE100 (Simplified Technical English, the aeronautics standard), applied to the text's language:
- One sentence, one idea. An instruction: 20 words at most. An explanation: 25 words at most.
- An instruction starts with its verb ("Run…", "Check…").
- Active voice. The subject says who does what.
- One word, one meaning. Always the same word for the same thing.
- No more than 3 nouns in a row. No jargon and no acronym without an explanation.
- A paragraph: 6 sentences at most. Steps go in a list or a table.
- The result first, then the useful detail. Nothing superfluous.
