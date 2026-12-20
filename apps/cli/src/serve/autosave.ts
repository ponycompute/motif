import { serializeSprite } from "@motif/core";
import type { Session, Workspace } from "@motif/session";
import type { ProjectFiles } from "../project/project-files";

const SAVE_DELAY_MS = 300;

/**
 * Saves each document shortly after it changes, and the tabs whenever they change. Returns
 * a function that saves everything now.
 */
export function startAutosave(
  workspace: Workspace,
  files: ProjectFiles,
  onError: (error: unknown) => void,
): () => Promise<void> {
  const timers = new Map<string, NodeJS.Timeout>();
  let tabsTimer: NodeJS.Timeout | null = null;
  // Writes are chained so that two of them never touch the same file at once.
  let saving: Promise<void> = Promise.resolve();
  const queue = (work: () => Promise<void>): Promise<void> => {
    saving = saving.then(work).catch(onError);
    return saving;
  };

  const saveDocument = (id: string): Promise<void> => {
    clearTimeout(timers.get(id));
    timers.delete(id);
    const session = workspace.get(id);
    if (!session) {
      return saving;
    }
    return queue(() =>
      files.saveDocument(id, serializeSprite(session.getSprite())),
    );
  };
  const saveTabs = (): Promise<void> => {
    if (tabsTimer) {
      clearTimeout(tabsTimer);
      tabsTimer = null;
    }
    const order = workspace.list().map((document) => document.id);
    const active = workspace.activeId();
    return queue(() => files.saveTabs(order, active));
  };

  const watch = (id: string, session: Session): void => {
    session.subscribe(() => {
      clearTimeout(timers.get(id));
      timers.set(
        id,
        setTimeout(() => void saveDocument(id), SAVE_DELAY_MS),
      );
    });
  };
  // Every tab is written once at the start, so a project from before tabs, or a fresh one,
  // is on disk in the current form before anything else is saved.
  for (const { id } of workspace.list()) {
    const session = workspace.get(id);
    if (session) {
      watch(id, session);
      void saveDocument(id);
    }
  }
  void saveTabs();

  workspace.subscribe((event) => {
    switch (event.type) {
      case "opened":
        watch(event.id, event.session);
        void saveDocument(event.id);
        return;
      case "closed":
        clearTimeout(timers.get(event.id));
        timers.delete(event.id);
        void queue(() => files.deleteDocument(event.id));
        return;
      case "tabs":
        if (tabsTimer) {
          clearTimeout(tabsTimer);
        }
        tabsTimer = setTimeout(() => void saveTabs(), SAVE_DELAY_MS);
        return;
    }
  });

  return async () => {
    for (const { id } of workspace.list()) {
      void saveDocument(id);
    }
    await saveTabs();
  };
}
