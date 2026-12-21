import { freshPage } from "./freshPage";

// The browser project's setup (vitest.config.ts): before each file, a page
// holding nothing an earlier file left, reading upstream's values for the on or
// off choices Encephalon makes, as a launched development app's preload marks
// its pages (src/shared/encephalonProfile.ts, `PROFILE_ATTRIBUTE`). It names the
// attribute outright: importing the profile module here would fix its values
// before the mark is made.
document.documentElement.setAttribute("data-profile", "upstream");
await freshPage();
