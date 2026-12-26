/**
 * Builds the Motif.app and .dmg to hand out: signed with a Developer ID certificate, with the
 * hardened runtime, notarized by Apple, then checked. `bun run desktop:release` from the
 * repository root.
 *
 * Needed once on the machine:
 *   - a "Developer ID Application" certificate in the keychain (Xcode: Settings > Accounts >
 *     your team > Manage Certificates > + > Developer ID Application);
 *   - notarization credentials saved in the keychain under a profile name, from an App Store
 *     Connect API key or an app-specific password:
 *       xcrun notarytool store-credentials motif-notary --key <AuthKey.p8> --key-id <id> --issuer <issuer>
 *       xcrun notarytool store-credentials motif-notary --apple-id <Apple ID> --team-id <team>
 *
 * electron-builder signs and notarizes the app; the .dmg is made here with hdiutil, then signed,
 * notarized and stapled too, so the build downloads nothing from GitHub.
 *
 * MOTIF_NOTARY_PROFILE=<name>  the profile to use, "motif-notary" unless set.
 * MOTIF_SIGN_IDENTITY=<part of a certificate's name>  sign with that certificate instead. One
 *     that is not a Developer ID gives a trial build: hardened like the real one, but not
 *     notarized and no .dmg, so it only shows that the app runs when signed this way.
 *
 * Anything after `--` goes to electron-builder as it is.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { $ } from "bun";
import {
  chooseIdentity,
  parseIdentities,
  type SigningIdentity,
} from "./signing-identity";

const desktopDirectory = path.resolve(import.meta.dir, "..");
const root = path.resolve(desktopDirectory, "../..");
const releaseDirectory = path.join(desktopDirectory, "release");
const ENTITLEMENTS = "build-resources/entitlements.release.plist";
const notaryProfile = process.env.MOTIF_NOTARY_PROFILE || "motif-notary";
const builderArguments = process.argv.slice(2);

async function signingIdentity(): Promise<SigningIdentity> {
  const output = await $`security find-identity -v -p codesigning`.text();
  return chooseIdentity(
    parseIdentities(output),
    process.env.MOTIF_SIGN_IDENTITY || undefined,
  );
}

/** Fails before the long build, not after it, when Apple would refuse the credentials. */
async function assertNotaryProfile(): Promise<void> {
  const check =
    await $`xcrun notarytool history --keychain-profile ${notaryProfile}`
      .nothrow()
      .quiet();
  if (check.exitCode !== 0) {
    throw new Error(
      `The notarization credentials "${notaryProfile}" are missing or Apple refused them. Save them with: xcrun notarytool store-credentials ${notaryProfile} --apple-id <Apple ID> --team-id <team>\n${check.stderr.toString().trim()}`,
    );
  }
}

async function build(
  identity: SigningIdentity,
  notarize: boolean,
): Promise<void> {
  await $`bun run build:editor`.cwd(root);
  await $`bun run build:main`.cwd(desktopDirectory);
  await rm(releaseDirectory, { recursive: true, force: true });
  const overrides = [
    // The certificate's hash names it exactly, whatever else is in the keychain.
    `-c.mac.identity=${identity.hash}`,
    "-c.forceCodeSigning=true",
    "-c.mac.hardenedRuntime=true",
    `-c.mac.entitlements=${ENTITLEMENTS}`,
    `-c.mac.entitlementsInherit=${ENTITLEMENTS}`,
    `-c.mac.notarize=${notarize}`,
    // The Electron the repository installed, so the build does not download it from GitHub.
    "-c.electronDist=node_modules/electron/dist",
  ];
  // electron-builder notarizes with the keychain profile this names.
  await $`bunx electron-builder --mac --dir ${overrides} ${builderArguments}`
    .cwd(desktopDirectory)
    .env({ ...process.env, APPLE_KEYCHAIN_PROFILE: notaryProfile });
}

async function builtApp(): Promise<string> {
  for (const entry of await readdir(releaseDirectory)) {
    const app = path.join(releaseDirectory, entry, "Motif.app");
    if (entry.startsWith("mac") && existsSync(app)) {
      return app;
    }
  }
  throw new Error(`No Motif.app under ${releaseDirectory} after the build.`);
}

/**
 * The disk image people download: the app beside a link to /Applications, signed, notarized
 * and stapled, so it opens offline without a warning.
 */
async function appVersion(): Promise<string> {
  const { version } = JSON.parse(
    await readFile(path.join(desktopDirectory, "package.json"), "utf8"),
  ) as { version: string };
  return version;
}

async function makeDmg(
  app: string,
  identity: SigningIdentity,
): Promise<string> {
  const version = await appVersion();
  const dmg = path.join(releaseDirectory, `Motif-${version}-arm64.dmg`);
  const stage = await mkdtemp(path.join(tmpdir(), "motif-dmg-"));
  try {
    await $`ditto ${app} ${path.join(stage, "Motif.app")}`;
    await symlink("/Applications", path.join(stage, "Applications"));
    await rm(dmg, { force: true });
    await $`hdiutil create -volname Motif -srcfolder ${stage} -fs HFS+ -format UDZO -ov ${dmg}`.quiet();
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  await $`codesign --sign ${identity.hash} --timestamp ${dmg}`;
  await $`xcrun notarytool submit ${dmg} --keychain-profile ${notaryProfile} --wait`;
  await $`xcrun stapler staple ${dmg}`;
  await $`xcrun stapler validate ${dmg}`;
  await $`spctl --assess --type open --context context:primary-signature --verbose=2 ${dmg}`;
  return dmg;
}

async function fileEntry(file: string): Promise<{
  url: string;
  sha512: string;
  size: number;
}> {
  const hash = createHash("sha512").update(await readFile(file));
  return {
    url: path.basename(file),
    sha512: hash.digest("base64"),
    size: (await stat(file)).size,
  };
}

/**
 * What the installed app's updater downloads: the stapled app zipped, and latest-mac.yml,
 * which names the newest version and the files' hashes. Both go on the GitHub Release.
 */
async function makeUpdateFiles(app: string, dmg: string): Promise<string[]> {
  const version = await appVersion();
  const zip = path.join(releaseDirectory, `Motif-${version}-arm64-mac.zip`);
  await rm(zip, { force: true });
  await $`ditto -c -k --sequesterRsrc --keepParent ${app} ${zip}`;
  const zipEntry = await fileEntry(zip);
  const dmgEntry = await fileEntry(dmg);
  const yml = path.join(releaseDirectory, "latest-mac.yml");
  await writeFile(
    yml,
    [
      `version: ${version}`,
      "files:",
      ...[zipEntry, dmgEntry].flatMap((entry) => [
        `  - url: ${entry.url}`,
        `    sha512: ${entry.sha512}`,
        `    size: ${entry.size}`,
      ]),
      `path: ${zipEntry.url}`,
      `sha512: ${zipEntry.sha512}`,
      `releaseDate: '${new Date().toISOString()}'`,
      "",
    ].join("\n"),
  );
  return [zip, yml];
}

/** The signature is whole, by the certificate asked for, and has the hardened runtime. */
async function assertSigned(
  app: string,
  identity: SigningIdentity,
): Promise<void> {
  await $`codesign --verify --deep --strict ${app}`;
  // codesign writes the description to stderr.
  const described = (
    await $`codesign --display --verbose=2 ${app}`.quiet()
  ).stderr.toString();
  if (!described.includes(`Authority=${identity.name}\n`)) {
    throw new Error(
      `${app} is not signed by "${identity.name}":\n${described}`,
    );
  }
  if (!/flags=0x[0-9a-f]+\([^)]*runtime[^)]*\)/.test(described)) {
    throw new Error(`${app} does not have the hardened runtime:\n${described}`);
  }
}

/** Apple's ticket is attached, and Gatekeeper would let a downloaded copy open. */
async function assertNotarized(app: string): Promise<void> {
  await $`xcrun stapler validate ${app}`;
  await $`spctl --assess --type execute --verbose=2 ${app}`;
}

/** Starts the signed app on an empty project, waits for its editor to come up, and runs its motif command. */
async function assertRuns(app: string): Promise<void> {
  const project = await mkdtemp(path.join(tmpdir(), "motif-release-"));
  try {
    const run = await $`${path.join(app, "Contents/MacOS/Motif")}`
      .env({
        ...process.env,
        MOTIF_DESKTOP_SMOKE: "1",
        MOTIF_DESKTOP_PROJECT: project,
      })
      .nothrow()
      .quiet();
    const report = run.stdout.toString().trim().split("\n").at(-1) ?? "";
    if (run.exitCode !== 0 || !report.includes('"ok":true')) {
      throw new Error(
        `The signed app did not start its editor (exit ${run.exitCode}).\n${report}\n${run.stderr.toString().trim()}`,
      );
    }
    // The report itself is not printed: it holds the address and token of the editor.
    console.log("The signed app runs and its editor came up.");
    // The command writes to stderr; stdout belongs to its MCP server.
    const version = (
      await $`${path.join(app, "Contents/Resources/bin/motif")} --version`.quiet()
    ).stderr
      .toString()
      .trim();
    console.log(`The motif command in the app runs: ${version}.`);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
}

if (process.platform !== "darwin") {
  throw new Error("The release build runs on macOS only.");
}
const identity = await signingIdentity();
const notarize = identity.developerId;
console.log(`Signing with "${identity.name}".`);
if (notarize) {
  await assertNotaryProfile();
} else {
  console.log(
    "This is not a Developer ID certificate, so this is a trial build: not notarized, no .dmg.",
  );
}
await build(identity, notarize);
const app = await builtApp();
await assertSigned(app, identity);
if (notarize) {
  await assertNotarized(app);
}
await assertRuns(app);
if (notarize) {
  const dmg = await makeDmg(app, identity);
  const updateFiles = await makeUpdateFiles(app, dmg);
  console.log(`Ready to hand out: ${[dmg, ...updateFiles].join(", ")}`);
} else {
  console.log(`Trial build, for this machine only: ${app}`);
}
