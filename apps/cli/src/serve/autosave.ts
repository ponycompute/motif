import { serializeSprite } from "@motif/core";
import type { Session } from "@motif/session";
import type { ProjectFiles } from "../project/project-files";

const SAVE_DELAY_MS = 300;

/** Saves the document shortly after each change. Returns a function that saves now. */
export function startAutosave(
  session: Session,
  files: ProjectFiles,
  onError: (error: unknown) => void,
): () => Promise<void> {
  let timer: NodeJS.Timeout | null = null;
  let saving: Promise<void> = Promise.resolve();

  const save = (): Promise<void> => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    // Chained so that two saves never write the file at the same time.
    saving = saving
      .then(() => files.saveDocument(serializeSprite(session.getSprite())))
      .catch(onError);
    return saving;
  };

  session.subscribe(() => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(save, SAVE_DELAY_MS);
  });
  return save;
}
