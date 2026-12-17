// The stand-in app's entry: asked `work version`, as the launch gate asks
// (scripts/app-runtime-version.mjs), it answers and ends as the work mode
// does; any other start is the app (./main.cjs).
const { app } = require("electron");

if (process.argv.slice(1).join(" ") === "work version")
  process.stdout.write(`Infinitary ${app.getVersion()} · contract 1\n`, () => process.exit(0));
else require("./main.cjs");
