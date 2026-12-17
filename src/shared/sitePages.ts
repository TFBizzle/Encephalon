import releaseSource from "../../packaging/release-source.json" with { type: "json" };
import { settingFrom } from "./envSettings.ts";
import { SOURCE_LANGUAGE } from "./i18n/languages.ts";

/**
 * Pages of the project's website and docs site that the desktop app or the phone opens. The privacy policy is English
 * only: the site serves no translated copy, so a language's own address would not answer.
 */
export const PRIVACY_POLICY_PAGE = "https://getinfinitary.com/privacy/";
/**
 * Whether the app sends a person to the website and docs site of Infinitary's maker: the Sharing section's privacy
 * policy and the allowance reader's format page. Off in Encephalon, which has no site of its own and whose reports go
 * nowhere that policy covers (docs/encephalon/4-conversion-and-interface.md, B7).
 */
export const LINK_UPSTREAM_SITE = false;
/**
 * Where a person gets this app for their computer, which the phone's first screen names: the release page of the
 * project the releases come from (`packaging/release-source.json`).
 */
export const DOWNLOADS_PAGE: string = releaseSource.releasePage;
/**
 * The host a release source's update feed answers from, or null while the source keeps no feed: a download address
 * under the reserved `.invalid` top-level name never resolves, so nothing an update check sends reaches anyone.
 */
export function updateFeedHostOf(downloadBase: string): string | null {
  const host = new URL(downloadBase).hostname;
  return host.endsWith(".invalid") ? null : host;
}
/**
 * This build's own update feed host, which is who the update check's active mark reaches (docs/sharing.md, "The update
 * check's active mark"), or null while the build has no feed.
 */
export const UPDATE_FEED_HOST: string | null = updateFeedHostOf(releaseSource.downloadBase);
/**
 * Whether the desktop offers the phone app: Settings -> Devices -> + A phone, `link --phone` and the first mate's
 * Connect your phone card. Off in Encephalon while its phone apps are parked, since the store pages below are
 * Infinitary's and that app refuses an Encephalon link (docs/encephalon/4-conversion-and-interface.md, A10 and B4).
 */
export const OFFER_PHONE_APP = false;
/**
 * Whether this run offers the phone app. A development or end-to-end run may name `INFINITARY_OFFER_PHONE_APP=1`, so
 * the journeys of the phone panel, of the first mate's phone card and of `link --phone` keep running on every change
 * while the build's switch is off.
 * A packaged app follows the build's switch alone, whatever the environment says.
 */
export function offersPhoneApp(
  packaged: boolean,
  env: Readonly<Record<string, string | undefined>>,
  build: boolean = OFFER_PHONE_APP,
): boolean {
  return build || (!packaged && settingFrom(env, "OFFER_PHONE_APP") === "1");
}
/**
 * How a page learns that its run offers the phone app where the build's switch is off: the main process names it in
 * the page's arguments, and the preload marks the document with it, as it marks the page's desktop (./platform.ts).
 */
export const OFFER_PHONE_ARG = "--inf-offer-phone";
export const OFFER_PHONE_ATTRIBUTE = "data-offer-phone";
/**
 * Infinitary for iPhone and iPad on the App Store: the phone's General settings open it, the desktop's phone panel
 * draws it as a code for the phone's camera, and `infinitary link --phone` prints it. The address names no country, so
 * Apple sends each visitor to their own country's store.
 */
export const APP_STORE_PAGE = "https://apps.apple.com/app/infinitary/id6838484382";
/**
 * Infinitary for Android phones on Google Play, which the desktop's phone panel draws beside the App Store's code and
 * `infinitary link --phone` prints. It stays null until the listing is live, since a code for an app Google Play does
 * not list opens its "not found" page; the listing's address is `https://play.google.com/store/apps/details?id=` and
 * the Android app's package name.
 */
export const GOOGLE_PLAY_PAGE: string | null = null;

/** Where each phone gets Infinitary, in the order the phone panel and the link command show them. */
export function phoneAppStores(
  googlePlay: string | null = GOOGLE_PLAY_PAGE,
): readonly { store: "app-store" | "google-play"; page: string }[] {
  return [
    { store: "app-store", page: APP_STORE_PAGE },
    ...(googlePlay ? [{ store: "google-play" as const, page: googlePlay }] : []),
  ];
}
/** Where the docs site is published; its own pages and the app's links to them name it. */
export const DOCS_SITE = "https://docs.getinfinitary.com";
/**
 * A docs site page and one of its sections in the person's language. English keeps the bare address and every other
 * language lives under its tag in lowercase; a language the site has not shipped yet redirects to the English page.
 * The section is the English heading's id, which every translated page keeps as `{#id}`.
 */
export function docsPage(page: string, section: string, language: string): string {
  const segment = language === SOURCE_LANGUAGE ? "" : `${language.toLowerCase()}/`;
  return `${DOCS_SITE}/${segment}${page}/#${section}`;
}
