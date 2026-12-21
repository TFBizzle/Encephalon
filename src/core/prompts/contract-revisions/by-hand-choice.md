# A choice saying the captain did a step by hand waits for their own press

Under Decide automatically, the app took a crewmate's decision card whose default said the captain had done a step by hand, such as I clicked Add it or I created the sign-in, and its crewmate went on as if the step were done.
The task asked that the Decision cards setting never picks such a card; the host reads only typed facts, so the crewmate marks the choice itself.

What a crewmate is now told:

- The one home is the crewmate's `emit_card` `actions` description (`crewCardActionsDescription`, `src/core/prompts/cardContract.ts`), which `infinitary-card-axi emit --actions` also carries: `by_hand` true marks such a choice, which only the captain's own press sends.
- The builder's brief line for a task whose Decision cards setting is not Ask me (`decisionCardsBriefLine`, `src/core/orchestrator/automaticChoice.ts`) now names `by_hand` beside `allows` among the marks that keep a card waiting.

A card offering a choice marked `by_hand` is never chosen by Decide automatically and arrives unpicked under Recommend defaults (`docs/fleet.md`, "Decision cards").
The crewmate's fixed context grows by about 43 tokens by the app's characters-per-four estimate, and the brief line by about 20 only where the setting is not Ask me; the first mate's fixed prompt is unchanged.

## Served sentence ledger

- Added: by_hand true marks a choice saying the captain did a step by hand, such as I clicked Add it: only their own press sends it, never the app's automatic choice.
- Altered, in the builder's brief only: A card that carries a consent or an effect still waits for the user, unpicked: mark the user's own yes with allows, a choice saying they did a step by hand, such as I clicked Add it, with by_hand, and give a required question you cannot recommend no recommendation, so it waits.

`node scripts/served-sentences.ts` lists no served sentence removed or altered and the one added sentence above in its two homes; the brief line is built per task and is not among the text it counts.
