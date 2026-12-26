# Releasing Motif

The Mac app and the `motif-cli` npm package are released together, with one version: the one in
`apps/desktop/package.json`.

## The Mac app

`.github/workflows/release.yml` builds the Motif .dmg to hand out. It runs
`bun run desktop:release` on a macOS (Apple Silicon) runner, which signs the app with a
Developer ID, notarizes and staples it, makes the .dmg, signs and notarizes that too, and
starts the signed app once to check that its editor comes up. The .dmg and its SHA-256 are
then attached to a **draft** GitHub Release, which you check and publish by hand.

## Cutting a release

1. Set `version` in `apps/desktop/package.json` (e.g. `0.2.0`) and merge it to `main`.
2. Tag that commit and push the tag:

   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```

   The workflow stops at once if the tag is not `v` plus that version.
3. When the run is green, open the draft release on GitHub, edit the notes, and publish it.
   Installed copies of Motif check the latest published release every six hours, download
   its `Motif-<version>-arm64-mac.zip` and `latest-mac.yml`, and offer to restart into it,
   so publishing is what ships the update. Keep those two files on the release.
   Publishing also starts `.github/workflows/npm.yml`, which puts `motif-cli` on npm.

## The npm package

`.github/workflows/npm.yml` runs when a GitHub Release is published. It builds the tagged commit
with `bun run build`, starts the packed command once, and runs `npm publish` on `apps/cli/dist`.
It uses npm's [trusted publishing](https://docs.npmjs.com/trusted-publishers), so there is no npm
token to store: npm accepts the package because it comes from this workflow in this repository.
Renaming the workflow file or moving the repository breaks that until the publisher is set again.

If a run fails, fix the cause and re-run it from the Actions tab. npm never accepts the same
version twice.

### Setting it up, once

The package has to exist before npm lets you set a trusted publisher, so the first version goes up
by hand, from an npm account with two-factor authentication:

```sh
bun install && bun run build
npm login
npm publish ./apps/cli/dist
```

Then allow the workflow to publish. This needs npm 11.15 or newer:

```sh
npx npm@11 trust github motif-cli --repo ponycompute/motif --file npm.yml --allow-publish
```

Do this right before a release: npm drops the setting if nothing is published through it within
two days. After the first automatic publish, choose "Require two-factor authentication and disallow
tokens" under the package's Settings > Publishing access on npmjs.com.

## Repository secrets for the Mac app

Add these under Settings > Secrets and variables > Actions. They need a paid Apple Developer
Program membership.

| Secret                | What it is                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `MACOS_CERT_P12`      | The "Developer ID Application" certificate with its private key, exported as .p12, base64-encoded |
| `MACOS_CERT_PASSWORD` | The password you set when exporting the .p12                                                      |
| `APPLE_API_KEY_P8`    | An App Store Connect API key (.p8), base64-encoded, used for notarization                         |
| `APPLE_API_KEY_ID`    | That key's Key ID                                                                                 |
| `APPLE_API_ISSUER_ID` | The Issuer ID shown above the keys list                                                           |

**Certificate.** In Keychain Access, under My Certificates, right-click
"Developer ID Application: …", choose Export, save as .p12 with a password, then:

```sh
base64 -i DeveloperID.p12 | pbcopy   # paste as MACOS_CERT_P12
```

If you have no such certificate yet, create it in Xcode: Settings > Accounts > your team >
Manage Certificates > + > Developer ID Application.

**Notarization key.** In App Store Connect, Users and Access > Integrations > App Store Connect
API, create a Team key with the Developer role, download the `AuthKey_<id>.p8` (it can be
downloaded only once), then:

```sh
base64 -i AuthKey_XXXXXXXXXX.p8 | pbcopy   # paste as APPLE_API_KEY_P8
```

The workflow puts both into a temporary keychain on the runner, saves the key as the
`motif-notary` notary profile that `desktop:release` expects, and deletes the keychain at the
end.

## Limits

- The .dmg is arm64 only, as `desktop:release` builds it; there is no Intel build.
- A local release still works as before with `bun run desktop:release` on your Mac.
