/** A code-signing certificate in the keychain, as `security find-identity` lists it. */
export interface SigningIdentity {
  /** The certificate's SHA-1, which names it exactly. */
  hash: string;
  /** The full name, e.g. "Developer ID Application: Ada Lovelace (ABCDE12345)". */
  name: string;
  /** Only a Developer ID certificate signs an app that other Macs open without a warning. */
  developerId: boolean;
}

const DEVELOPER_ID_PREFIX = "Developer ID Application:";
const IDENTITY_LINE = /^\s*\d+\)\s+([0-9A-F]{40})\s+"(.+)"/;

/** Reads the output of `security find-identity -v -p codesigning`. */
export function parseIdentities(output: string): SigningIdentity[] {
  const identities: SigningIdentity[] = [];
  for (const line of output.split("\n")) {
    const match = IDENTITY_LINE.exec(line);
    if (match?.[1] && match[2]) {
      identities.push({
        hash: match[1],
        name: match[2],
        developerId: match[2].startsWith(DEVELOPER_ID_PREFIX),
      });
    }
  }
  return identities;
}

/**
 * Picks the certificate to sign with: the Developer ID one, or, when `wanted` is given, the
 * one whose name contains it.
 */
export function chooseIdentity(
  identities: readonly SigningIdentity[],
  wanted?: string,
): SigningIdentity {
  if (wanted) {
    const matches = identities.filter((identity) =>
      identity.name.includes(wanted),
    );
    if (matches.length === 1 && matches[0]) {
      return matches[0];
    }
    throw new Error(
      matches.length === 0
        ? `No signing certificate in the keychain has "${wanted}" in its name. ${listed(identities)}`
        : `"${wanted}" matches ${matches.length} signing certificates; give more of the name. ${listed(matches)}`,
    );
  }
  const developerIds = identities.filter((identity) => identity.developerId);
  if (developerIds.length === 1 && developerIds[0]) {
    return developerIds[0];
  }
  throw new Error(
    developerIds.length === 0
      ? `There is no "Developer ID Application" certificate in the keychain. Create one in Xcode: Settings > Accounts > your team > Manage Certificates > + > Developer ID Application. ${listed(identities)}`
      : `There are ${developerIds.length} Developer ID certificates; set MOTIF_SIGN_IDENTITY to part of the name of the one to use. ${listed(developerIds)}`,
  );
}

function listed(identities: readonly SigningIdentity[]): string {
  return identities.length === 0
    ? "The keychain has no signing certificates."
    : `Found: ${identities.map((identity) => `"${identity.name}"`).join(", ")}.`;
}
