# One line names the app as it is called on screen

Encephalon's builds swap the product name in the desktop's compiled messages (`product-name.json`), while the prompts and runbooks keep Kun's text.
The first mate's prompt and the crewmate's prompt each gain the same line, `PRODUCT_NAMING_LINE` (`src/core/prompts/productName.ts`): "On screen this app is called Encephalon; the infinitary-*-axi commands, the mcp__infinitary__ tools and the .infinitary/ project folder keep their infinitary names."
It is the first mate's last standing rule but one, and the crewmate's opening paragraph, so a model words its cards with the name a person sees and never renames a command, a tool or a folder.
The fixed context of both grows by about 35 tokens (`tests/firstmate-fixed-context.test.ts`, `tests/crewmate-fixed-context.test.ts`).
