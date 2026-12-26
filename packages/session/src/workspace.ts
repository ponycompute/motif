import { MotifError, type Sprite } from "@motif/core";
import { createSession, type Session, type SessionEvent } from "./session";

/** One open document, as the editor's tabs show it. */
export interface DocumentInfo {
  /** Stable for the life of the tab: "D1", "D2"… */
  id: string;
  name: string;
  width: number;
  height: number;
}

export type WorkspaceEvent =
  /** A document was opened; whoever keeps documents on disk starts watching it. */
  | { type: "opened"; id: string; session: Session }
  /** A document was closed and its drawing is gone. */
  | { type: "closed"; id: string }
  /** The tabs changed: one was added, closed, renamed, resized, or another became active. */
  | { type: "tabs"; documents: DocumentInfo[]; active: string };

/**
 * The documents open in one project, one session each, and which of them is in front.
 * Editors and agents work on the one in front, through `session`.
 */
export interface Workspace {
  /** Always the active document's session; it reports a reset when another becomes active. */
  readonly session: Session;
  list(): DocumentInfo[];
  activeId(): string;
  get(id: string): Session | undefined;
  /** Adds a document as a new tab and brings it to the front. Returns its id. */
  open(sprite: Sprite): string;
  switchTo(id: string): void;
  /** Closes a tab. Closing the last one leaves a fresh, empty document in its place. */
  close(id: string): void;
  subscribe(listener: (event: WorkspaceEvent) => void): () => void;
}

export interface WorkspaceOptions {
  documents: { id: string; sprite: Sprite }[];
  active?: string;
  /** The empty document that replaces the last tab when it is closed, or starts a project. */
  blank(): Sprite;
}

const describe = (id: string, sprite: Sprite): DocumentInfo => ({
  id,
  name: sprite.name,
  width: sprite.width,
  height: sprite.height,
});

export function createWorkspace(options: WorkspaceOptions): Workspace {
  const sessions = new Map<string, Session>();
  const listeners = new Set<(event: WorkspaceEvent) => void>();
  const sessionListeners = new Set<(event: SessionEvent) => void>();
  let nextNumber = 1;
  let active = "";
  let lastTabs = "";

  const emit = (event: WorkspaceEvent): void => {
    for (const listener of listeners) {
      listener(event);
    }
  };
  const list = (): DocumentInfo[] =>
    [...sessions].map(([id, session]) => describe(id, session.getSprite()));
  /** Announces the tabs, but only when something a tab shows has changed. */
  const announceTabs = (): void => {
    const documents = list();
    const key = JSON.stringify([documents, active]);
    if (key !== lastTabs) {
      lastTabs = key;
      emit({ type: "tabs", documents, active });
    }
  };
  const activeSession = (): Session => {
    const session = sessions.get(active);
    if (!session) {
      throw new Error(`The active document ${active} is not open.`);
    }
    return session;
  };

  const add = (id: string, sprite: Sprite): void => {
    const session = createSession({ sprite });
    sessions.set(id, session);
    const number = Number(id.slice(1));
    if (Number.isInteger(number) && number >= nextNumber) {
      nextNumber = number + 1;
    }
    session.subscribe((event) => {
      if (id === active) {
        for (const listener of sessionListeners) {
          listener(event);
        }
      }
      // A rename or a resize shows on the tab.
      announceTabs();
    });
    emit({ type: "opened", id, session });
  };

  const bringToFront = (id: string): void => {
    active = id;
    const sprite = activeSession().getSprite();
    for (const listener of sessionListeners) {
      listener({ type: "reset", sprite });
    }
    announceTabs();
  };

  for (const document of options.documents) {
    add(document.id, document.sprite);
  }
  if (sessions.size === 0) {
    add(`D${nextNumber}`, options.blank());
  }
  active =
    options.active && sessions.has(options.active)
      ? options.active
      : [...sessions.keys()][0];

  const session: Session = {
    getSprite: () => activeSession().getSprite(),
    getSeq: () => activeSession().getSeq(),
    getHistory: () => activeSession().getHistory(),
    isReverted: (id) => activeSession().isReverted(id),
    submit: (actor, submission) => activeSession().submit(actor, submission),
    revert: (actor, id, scope) => activeSession().revert(actor, id, scope),
    undo: (actor, scope) => activeSession().undo(actor, scope),
    redo: (actor) => activeSession().redo(actor),
    reset: (sprite) => activeSession().reset(sprite),
    getPresence: () => activeSession().getPresence(),
    setPresence: (presence) => activeSession().setPresence(presence),
    subscribe(listener) {
      sessionListeners.add(listener);
      return () => {
        sessionListeners.delete(listener);
      };
    },
  };

  return {
    session,
    list,
    activeId: () => active,
    get: (id) => sessions.get(id),
    open(sprite) {
      const id = `D${nextNumber}`;
      add(id, sprite);
      bringToFront(id);
      return id;
    },
    switchTo(id) {
      if (!sessions.has(id)) {
        throw new MotifError(
          "invalid_argument",
          `No open document "${id}". Open: ${[...sessions.keys()].join(", ")}.`,
        );
      }
      if (id !== active) {
        bringToFront(id);
      }
    },
    close(id) {
      if (!sessions.has(id)) {
        throw new MotifError("invalid_argument", `No open document "${id}".`);
      }
      const ids = [...sessions.keys()];
      const index = ids.indexOf(id);
      if (ids.length === 1) {
        add(`D${nextNumber}`, options.blank());
      }
      sessions.delete(id);
      emit({ type: "closed", id });
      if (id === active) {
        const remaining = [...sessions.keys()];
        bringToFront(remaining[Math.min(index, remaining.length - 1)]);
      } else {
        announceTabs();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
