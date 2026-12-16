# The captain's command is named encephalon-axi

Encephalon and Infinitary can be installed on one computer, and both linked the captain's own command as `infinitary-axi` and wrote its Claude Code skill to the same folder, so whichever app linked it first owned it (ENCE-61, rows 4 and 5).
The captain chose `encephalon-axi` for Encephalon's command and skill, so both apps work from a terminal.
`CAPTAIN_COMMAND` (`src/shared/through.ts`) holds the name, and the first mate's prompt reads it through `INFINITARY_COMMAND` (`src/core/integrations/commandWords.ts`).

The first mate is told the same rule with the command's new name; its home stays the core.
`node scripts/served-sentences.ts` lists one altered sentence for the first mate and none for a crewmate:

1. prompt
   - Before: Words, choices or clicks from infinitary-axi came through the captain's command, with the window's authority.
   - After: Words, choices or clicks from encephalon-axi came through the captain's command, with the window's authority.
   - Mark: kept. It says all it did: only the command's own name moved.

The marks the first mate reads beside a message, a choice or a click ("Sent from encephalon-axi.", "from encephalon-axi") follow the same constant.
The naming line (`product-naming-line.md`) stands as written: the crew's task commands keep their `infinitary-*-axi` names.
The fixed context does not grow: one word took another's place (`tests/firstmate-fixed-context.test.ts`).
