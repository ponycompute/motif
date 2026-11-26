export type MotifErrorCode =
  | "layer_not_found"
  | "frame_not_found"
  | "cel_not_found"
  | "invalid_color"
  | "invalid_grid"
  | "invalid_argument"
  | "transaction_not_found"
  | "already_reverted"
  | "revert_conflict";

/** An error an agent or UI can branch on by `code` rather than by message text. */
export class MotifError extends Error {
  readonly code: MotifErrorCode;

  constructor(code: MotifErrorCode, message: string) {
    super(message);
    this.name = "MotifError";
    this.code = code;
  }
}
