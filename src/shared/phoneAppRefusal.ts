import { NO_PHONE_APP_REFUSAL } from "./deviceInvite";
import { OFFER_PHONE_APP } from "./sitePages";

/**
 * Refuses a phone asked for where the run offers no phone app (absent, the
 * build's own switch). The device-invite offer calls it before reading `can`,
 * so a phone asked for hears this reason and not the form's.
 */
export function refuseNoPhoneApp(how: unknown, phoneApp: boolean = OFFER_PHONE_APP): void {
  if (how === "phone" && !phoneApp) throw new Error(NO_PHONE_APP_REFUSAL);
}
