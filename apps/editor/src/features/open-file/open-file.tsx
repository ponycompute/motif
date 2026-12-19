import { MAX_FRAME_DATA_LENGTH, type SheetSlicing } from "@motif/session";
import { FolderOpen } from "lucide-react";
import { type DragEvent, type ReactNode, useRef, useState } from "react";
import type { DocumentClient } from "../session/document-client";
import { OpenImageDialog } from "./open-image-dialog";
import { imageInfo } from "./png-size";

export const OPENABLE_EXTENSIONS = [
  ".aseprite",
  ".ase",
  ".pxo",
  ".png",
  ".gif",
];
/** A sprite sheet's frame data, picked or dropped together with its image. */
const FRAME_DATA_EXTENSION = ".json";
const OPENS = "Motif opens .aseprite, .ase, .pxo, .png and .gif files";

const hasExtension = (name: string, extension: string): boolean =>
  name.toLowerCase().endsWith(extension);

export function isOpenable(name: string): boolean {
  return OPENABLE_EXTENSIONS.some((extension) => hasExtension(name, extension));
}

/** A PNG or GIF waiting for the user to say how to open it. */
interface PendingImage {
  name: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  /** A GIF or animated PNG, whose frames come from the file. */
  animated: boolean;
}

export interface FileOpener {
  /** Opens what the user picked or dropped: one file, or a PNG sheet with its frame data. */
  open(files: File[]): void;
  /** The question a PNG or GIF raises, to render while it is being asked. */
  dialog: ReactNode;
}

/**
 * Reads files and asks the server to open them, after the user agrees to lose the current
 * drawing. A PNG or GIF alone is asked about first, since it may be one image, a sheet of
 * frames or an AI-generated image to restore.
 */
export function useFileOpener(
  client: DocumentClient,
  hasWork: boolean,
): FileOpener {
  const [pending, setPending] = useState<PendingImage | null>(null);

  const agreesToReplace = (name: string): boolean =>
    !hasWork ||
    window.confirm(
      `Open ${name}? It replaces the current drawing and its history, for you and any connected agent.`,
    );

  const open = async (files: File[]): Promise<void> => {
    const file = files.find((candidate) => isOpenable(candidate.name));
    if (!file) {
      if (files.length > 0) {
        window.alert(`${OPENS}; ${files[0].name} is none of those.`);
      }
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isGif = hasExtension(file.name, ".gif");
    if (!hasExtension(file.name, ".png") && !isGif) {
      if (agreesToReplace(file.name)) {
        client.openFile(file.name, bytes);
      }
      return;
    }
    const frameData = files.find((candidate) =>
      hasExtension(candidate.name, FRAME_DATA_EXTENSION),
    );
    if (frameData && !isGif) {
      if (frameData.size > MAX_FRAME_DATA_LENGTH) {
        window.alert(`${frameData.name} is too large to be frame data.`);
        return;
      }
      if (agreesToReplace(file.name)) {
        const sheet: SheetSlicing = { frameData: await frameData.text() };
        client.openFile(file.name, bytes, sheet);
      }
      return;
    }
    const info = imageInfo(bytes);
    if (info) {
      setPending({ name: file.name, bytes, ...info });
    } else if (agreesToReplace(file.name)) {
      // Not a PNG or GIF inside; the server says so in the same words as for any other file.
      client.openFile(file.name, bytes);
    }
  };

  return {
    open: (files) => void open(files),
    dialog: pending && (
      <OpenImageDialog
        name={pending.name}
        width={pending.width}
        height={pending.height}
        animated={pending.animated}
        hasWork={hasWork}
        onOpen={(sheet, restore) =>
          client.openFile(pending.name, pending.bytes, sheet, restore)
        }
        onClose={() => setPending(null)}
      />
    ),
  };
}

export function OpenFileButton({ opener }: { opener: FileOpener }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="text-button"
        onClick={() => input.current?.click()}
        title="Open an Aseprite (.aseprite, .ase) or Pixelorama (.pxo) file, a PNG image or sprite sheet, or a GIF or animated PNG. Pick a sheet together with its .json to use its frame data. You can also drop files on the window."
      >
        <FolderOpen size={15} strokeWidth={1.75} aria-hidden />
        Open…
      </button>
      <input
        ref={input}
        type="file"
        accept={[...OPENABLE_EXTENSIONS, FRAME_DATA_EXTENSION].join(",")}
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          opener.open(files);
        }}
      />
    </>
  );
}

/** Lets the user drop a file Motif opens, or a PNG sheet with its .json, anywhere on the editor. */
export function useFileDrop(opener: FileOpener) {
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
        opener.open([...event.dataTransfer.files]);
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
