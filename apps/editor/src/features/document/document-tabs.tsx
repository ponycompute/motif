import type { DocumentInfo } from "@motif/session";
import { useEffect, useRef } from "react";
import { Plus, X } from "../ui/pixel-icons";
import { scrollSideways } from "../ui/wheel-scroll";

/**
 * The open documents as tabs. Switching or closing one does it for every editor and agent
 * of the project, as the document is shared.
 */
export function DocumentTabs({
  documents,
  active,
  onSwitch,
  onClose,
  onNew,
}: {
  documents: DocumentInfo[];
  active: string;
  onSwitch(id: string): void;
  onClose(document: DocumentInfo): void;
  onNew(): void;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  // Keeps the open document's tab in sight when it changes and when the strip gets narrower.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new, closed or renamed tab moves the others.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) {
      return;
    }
    const observer = new ResizeObserver(() =>
      strip
        .querySelector(".document-tab.active")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
    observer.observe(strip);
    return () => observer.disconnect();
  }, [active, documents]);
  return (
    <div className="document-tab-bar">
      <div
        ref={stripRef}
        className="document-tabs"
        role="tablist"
        aria-label="Open documents"
        onWheel={scrollSideways}
      >
        {documents.map((document) => {
          const selected = document.id === active;
          return (
            <div
              key={document.id}
              className={selected ? "document-tab active" : "document-tab"}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                className="document-tab-name"
                title={`${document.name}, ${document.width}×${document.height}`}
                onClick={() => onSwitch(document.id)}
              >
                {document.name}
              </button>
              <button
                type="button"
                className="document-tab-close"
                aria-label={`Close ${document.name}`}
                title="Close"
                onClick={() => onClose(document)}
              >
                <X size={12} aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="document-tab-new"
        aria-label="New document"
        title="New document"
        onClick={onNew}
      >
        <Plus size={12} aria-hidden />
      </button>
    </div>
  );
}
