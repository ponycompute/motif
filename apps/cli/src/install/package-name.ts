/** The npm package agents launch. Injected by the build; "motif-cli" when running from source. */
declare const MOTIF_PACKAGE_NAME: string | undefined;
declare const MOTIF_VERSION: string | undefined;

export const PACKAGE_NAME =
  typeof MOTIF_PACKAGE_NAME === "string" ? MOTIF_PACKAGE_NAME : "motif-cli";
export const VERSION =
  typeof MOTIF_VERSION === "string" ? MOTIF_VERSION : "0.0.0-dev";
