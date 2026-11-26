import { FolderOpen } from "lucide-react";
import { type DragEvent, useRef, useState } from "react";
import type { DocumentClient } from "../session/document-client";

export const OPENABLE_EXTENSIONS = [".aseprite", ".ase", ".pxo"];

export function isOpenable(name: string): boolean {
  const lower = name.toLowerCase();
  return OPENABLE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

/** Reads a file and asks the server to open it, after the user agrees to lose the current drawing. */
async function openPicked(
  client: DocumentClient,
  file: File,
  hasWork: boolean,
): Promise<void> {
  if (
    hasWork &&
    !window.confirm(
      `Open ${file.name}? It replaces the current drawing and its history, for you and any connected agent.`,
    )
  ) {
    return;
  }
  client.openFile(file.name, new Uint8Array(await file.arrayBuffer()));
}

export function OpenFileButton({
  client,
  hasWork,
}: {
  client: DocumentClient;
  hasWork: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="text-button"
        onClick={() => input.current?.click()}
        title="Open an Aseprite (.aseprite, .ase) or Pixelorama (.pxo) file. You can also drop one on the window."
      >
        <FolderOpen size={15} strokeWidth={1.75} aria-hidden />
        Open…
      </button>
      <input
        ref={input}
        type="file"
        accept={OPENABLE_EXTENSIONS.join(",")}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            void openPicked(client, file, hasWork);
          }
        }}
      />
    </>
  );
}

/** Lets the user drop an .aseprite, .ase or .pxo file anywhere on the editor. */
export function useFileDrop(client: DocumentClient, hasWork: boolean) {
  const [dragging, setDragging] = useState(false);
  const carriesFile = (event: DragEvent): boolean =>
    event.dataTransfer.types.includes("Files");
  return {
    dragging,
    handlers: {
      onDragOver(event: DragEvent) {
        if (carriesFile(event)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }
      },
      onDragLeave(event: DragEvent) {
        if (event.currentTarget === event.target) {
          setDragging(false);
        }
      },
      onDrop(event: DragEvent) {
        if (!carriesFile(event)) {
          return;
        }
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file && isOpenable(file.name)) {
          void openPicked(client, file, hasWork);
        } else if (file) {
          window.alert(
            `Motif opens .aseprite, .ase and .pxo files; ${file.name} is none of those.`,
          );
        }
      },
    },
  };
}

export function OpenedNotice({ client }: { client: DocumentClient }) {
  const { opened } = client.getState();
  if (!opened) {
    return null;
  }
  return (
    <div className="notice" role="status">
      <div className="notice-text">
        <strong>Opened {opened.name}.</strong>
        {opened.warnings.length === 0 ? (
          " Everything carried over."
        ) : (
          <>
            {" Not carried over exactly:"}
            <ul>
              {opened.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </>
        )}
      </div>
      <button type="button" onClick={client.dismissOpened}>
        Dismiss
      </button>
    </div>
  );
}
