/**
 * Windows accounts compared by their security identifier (SID), never by the
 * text an access list happens to write: SDDL names a few accounts by two
 * letters (`SY`, `BA`, `LA`), and a caller's text may differ in letter case.
 */

/** SDDL's two-letter names for the accounts whose number never changes, with their numbers. */
const SHORT_ACCOUNTS: Readonly<Record<string, string>> = {
  SY: "S-1-5-18",
  BA: "S-1-5-32-544",
  CO: "S-1-3-0",
  OW: "S-1-3-4",
  AC: "S-1-15-2-1",
};

/**
 * This account as an access list names it: its number, and how Windows
 * writes it there. `LA`, the PC's built-in Administrator, and `LG`, its
 * guest, stand for a number that differs from machine to machine, so only
 * Windows can say which number a list's `LA` means for this account.
 */
export type ThisAccount = { readonly user: string; readonly userWritten: string };

/**
 * An account's number: the number of a fixed two-letter name, this
 * account's number for the two-letter name Windows writes it by, and any
 * other number or name in upper case, as SDDL writes it.
 */
export function accountNumber(account: string, self?: ThisAccount): string {
  const name = account.trim().toUpperCase();
  if (self && /^[A-Z]{2}$/.test(self.userWritten) && name === self.userWritten.toUpperCase())
    return self.user.trim().toUpperCase();
  return SHORT_ACCOUNTS[name] ?? name;
}

/** Whether two accounts, each as an access list or Windows wrote it, are one account. */
export function sameAccount(a: string, b: string, self?: ThisAccount): boolean {
  return accountNumber(a, self) === accountNumber(b, self);
}
