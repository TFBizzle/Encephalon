export const PASSWORD_VARIABLE: string;
export const BUNDLE_PASSWORD_VARIABLE: string;
export const NOTARY_PROFILE: string;
export function releaseSigningDir(): string;
export function releaseKeychainPath(): string;
export function takeSecret(env: NodeJS.ProcessEnv, variable: string): string | undefined;
export function closeReleaseKeychain(keychain?: string): void;
export function withReleaseKeychain<T>(
  password: string | undefined,
  work: (keychain: string) => T | Promise<T>,
  options?: { onList?: boolean },
): Promise<T>;
export function createReleaseKeychain(password: string | undefined): string;
export function releaseIdentityName(identity: { signer: string; teamId: string }): string;
export function parseIdentities(findIdentityOutput: string): { sha1: string; name: string }[];
export function importReleaseIdentity(options: {
  password: string | undefined;
  bundle: string;
  bundlePassword: string | undefined;
  identity: string;
}): Promise<string>;
export function moveReleaseIdentity(options: {
  password: string | undefined;
  from: string;
  identity: string;
}): Promise<string>;
export function privateKeyPem(kept: string): string;
export function storeNotaryProfile(options: {
  password: string | undefined;
  keyId: string | undefined;
  issuer: string | undefined;
  privateKey: string | undefined;
}): Promise<void>;
export function notaryAuth(keychain?: string): string[];
export function runProgram(
  command: string,
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; cwd?: string },
): Promise<number>;
