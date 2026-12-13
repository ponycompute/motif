import { describe, expect, test } from "bun:test";
import { chooseIdentity, parseIdentities } from "./signing-identity";

const HASH_A = "0123456789ABCDEF0123456789ABCDEF01234567";
const HASH_B = "89ABCDEF0123456789ABCDEF0123456789ABCDEF";
const HASH_C = "FEDCBA9876543210FEDCBA9876543210FEDCBA98";

const KEYCHAIN = `  1) ${HASH_A} "Apple Development: ada@example.com (AAAAA11111)"
  2) ${HASH_B} "Apple Distribution: Ada Lovelace (BBBBB22222)"
  3) ${HASH_C} "Developer ID Application: Ada Lovelace (BBBBB22222)"
     3 valid identities found
`;

describe("parseIdentities", () => {
  test("reads each certificate and tells a Developer ID from the rest", () => {
    expect(parseIdentities(KEYCHAIN)).toEqual([
      {
        hash: HASH_A,
        name: "Apple Development: ada@example.com (AAAAA11111)",
        developerId: false,
      },
      {
        hash: HASH_B,
        name: "Apple Distribution: Ada Lovelace (BBBBB22222)",
        developerId: false,
      },
      {
        hash: HASH_C,
        name: "Developer ID Application: Ada Lovelace (BBBBB22222)",
        developerId: true,
      },
    ]);
  });

  test("an empty keychain has none", () => {
    expect(parseIdentities("     0 valid identities found\n")).toEqual([]);
  });
});

describe("chooseIdentity", () => {
  const identities = parseIdentities(KEYCHAIN);

  test("takes the Developer ID certificate unless told otherwise", () => {
    expect(chooseIdentity(identities).hash).toBe(HASH_C);
  });

  test("takes the certificate whose name holds the given text", () => {
    expect(chooseIdentity(identities, "Apple Development").hash).toBe(HASH_A);
  });

  test("says how to make a Developer ID certificate when there is none", () => {
    expect(() => chooseIdentity(identities.slice(0, 2))).toThrow(
      'There is no "Developer ID Application" certificate in the keychain. Create one in Xcode: Settings > Accounts > your team > Manage Certificates > + > Developer ID Application. Found: "Apple Development: ada@example.com (AAAAA11111)", "Apple Distribution: Ada Lovelace (BBBBB22222)".',
    );
  });

  test("refuses text that fits no certificate or more than one", () => {
    expect(() => chooseIdentity(identities, "Grace")).toThrow(
      'No signing certificate in the keychain has "Grace" in its name.',
    );
    expect(() => chooseIdentity(identities, "Ada Lovelace")).toThrow(
      '"Ada Lovelace" matches 2 signing certificates; give more of the name.',
    );
  });

  test("asks which one when there are two Developer ID certificates", () => {
    const two = [
      ...identities,
      {
        hash: HASH_A,
        name: "Developer ID Application: Grace Hopper (CCCCC33333)",
        developerId: true,
      },
    ];
    expect(() => chooseIdentity(two)).toThrow(
      "There are 2 Developer ID certificates; set MOTIF_SIGN_IDENTITY to part of the name of the one to use.",
    );
  });
});
