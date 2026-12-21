import { currentLanguage } from "@shared/i18n/current";
import * as m from "@shared/i18n/messages.generated";
import { docsPage, LINK_UPSTREAM_SITE } from "@shared/sitePages";

/** Where a person reads how a repository's `.infinitary` folder works, in their language. */
export function projectFilesPage(section: "settings" | "automations", language: string): string {
  return docsPage("project-files", section, language);
}

/** The page Learn more opens, or null in a build that links no docs site (`LINK_UPSTREAM_SITE`). */
export function projectFilesLink(
  section: "settings" | "automations",
  language: string,
  linked = LINK_UPSTREAM_SITE,
): string | null {
  return linked ? projectFilesPage(section, language) : null;
}

/**
 * Learn more, after a line saying a value comes from a repository's own
 * files: opens the docs site's Project files page at its section. An anchor
 * rather than a button so it reads as part of the sentence, and Tab and
 * Enter reach it like any link. Nothing in a build that links no docs site.
 */
export function ProjectFilesLink({ section }: { section: "settings" | "automations" }) {
  const page = projectFilesLink(section, currentLanguage());
  if (!page) return null;
  return (
    <a
      href={page}
      data-project-files-link={section}
      onClick={(event) => {
        event.preventDefault();
        void window.infinitary.app.openExternal(page).catch(() => {});
      }}
      style={{ color: "var(--accent)", textDecoration: "underline", textUnderlineOffset: 2 }}
    >
      {m.projectFilesLearnMore()}
    </a>
  );
}
