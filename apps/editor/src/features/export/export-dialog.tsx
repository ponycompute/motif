import { renderExport } from "@motif/codecs";
import { MAX_EXPORT_SCALE, MotifError, type Sprite } from "@motif/core";
import { useEffect, useMemo, useState } from "react";
import { imageInfo } from "../open-file/png-size";
import type { DocumentClient, DocumentState } from "../session/document-client";
import { NumberField } from "../settings/controls";
import { FILE_MANAGER } from "../settings/shortcuts";
import { Dialog } from "../ui/dialog";
import { folderName } from "../window/title-bar";
import {
  type ExportChoices,
  type ExportFormat,
  exportPixels,
  initialChoices,
  MAX_EXPORT_PIXELS,
  pathForFormat,
  previewScale,
  targetFor,
} from "./export-options";
import { downloadFiles } from "./save-file";

const FORMATS: { format: ExportFormat; label: string; note: string }[] = [
  { format: "png", label: "PNG", note: "One frame as an image." },
  {
    format: "spritesheet",
    label: "Sprite sheet",
    note: "The frames in one PNG, with a .json of frame data that game engines read.",
  },
  { format: "gif", label: "GIF", note: "A looping animation to share." },
  {
    format: "aseprite",
    label: "Aseprite",
    note: "The whole sprite, with its layers, frames and tags, to keep editing.",
  },
  {
    format: "tileset",
    label: "Tileset",
    note: "The tiles in one PNG, with a .json of every tilemap.",
  },
];
const SCALES = [1, 2, 4, 8];
const ARRANGEMENTS: { arrange: ExportChoices["arrange"]; label: string }[] = [
  { arrange: "row", label: "One row" },
  { arrange: "columns", label: "Grid" },
  { arrange: "packed", label: "Packed" },
];

const errorText = (error: unknown): string => {
  if (error instanceof MotifError) {
    return error.message;
  }
  throw error;
};

interface Preview {
  /** The image to show; null for an Aseprite file, or when it could not be drawn. */
  image: { bytes: Uint8Array<ArrayBuffer>; type: string } | null;
  /** What the export comes out as, such as "4 frames, 128×32 px". */
  text: string | null;
  error: string | null;
}

/** Draws the export, smaller if it is large, and says what it comes out as. */
function previewOf(sprite: Sprite, choices: ExportChoices): Preview {
  // The preview does not depend on where the file goes.
  const target = targetFor({ ...choices, path: "preview" });
  const count = (many: number, one: string): string =>
    `${many} ${one}${many === 1 ? "" : "s"}`;
  try {
    if (target.format === "aseprite") {
      return {
        image: null,
        text: `${sprite.width}×${sprite.height} px, ${count(sprite.layers.length, "layer")}, ${count(sprite.frames.length, "frame")}, ${count(sprite.tags.length, "tag")}`,
        error: null,
      };
    }
    if (exportPixels(sprite, target) > MAX_EXPORT_PIXELS) {
      return {
        image: null,
        text: null,
        error: "That is too large to export. Choose a smaller scale.",
      };
    }
    const scale = previewScale(sprite, target);
    const [file] = renderExport(sprite, { ...target, scale }).files;
    const size = imageInfo(file.bytes);
    const enlarge = (target.scale ?? 1) / scale;
    // Padding stays the same at every scale, so a smaller preview only tells the rough size.
    const about = enlarge !== 1 && target.padding ? "about " : "";
    return {
      image: {
        bytes: new Uint8Array(file.bytes),
        type: target.format === "gif" ? "image/gif" : "image/png",
      },
      text:
        size &&
        `${about}${Math.round(size.width * enlarge)}×${Math.round(size.height * enlarge)} px`,
      error: null,
    };
  } catch (error) {
    return { image: null, text: null, error: errorText(error) };
  }
}

function PreviewImage({ image }: { image: NonNullable<Preview["image"]> }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(
      new Blob([image.bytes], { type: image.type }),
    );
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [image]);
  return url && <img src={url} alt="Preview of the export" />;
}

/**
 * Exports the sprite as the user sets it up: into the project, where a game loads it from,
 * or as a download to put anywhere.
 */
export function ExportDialog({
  client,
  state,
  sprite,
  activeFrame,
  downloadOnly,
  onClose,
}: {
  client: DocumentClient;
  state: DocumentState;
  sprite: Sprite;
  activeFrame: string;
  /** There is no project to write into, as in the website's demo. */
  downloadOnly: boolean;
  onClose(): void;
}) {
  const [choices, setChoices] = useState(() =>
    initialChoices(sprite, activeFrame),
  );
  const isRemembered = (path: string): boolean =>
    sprite.exportTargets.some((target) => target.path === path);
  const [remember, setRemember] = useState(() => isRemembered(choices.path));
  const [downloaded, setDownloaded] = useState<string[] | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const run = state.exportRun;
  const { dismissExport } = client;
  // How an earlier export went does not concern this one.
  useEffect(() => dismissExport, [dismissExport]);

  const clearResult = (): void => {
    setDownloaded(null);
    setDownloadError(null);
    // Also while it runs, so that an answer about other choices cannot offer to replace.
    if (run) {
      dismissExport();
    }
  };
  const change = (changes: Partial<ExportChoices>): void => {
    setChoices((current) => ({ ...current, ...changes }));
    clearResult();
  };

  const { format, path: _path, ...drawn } = choices;
  const drawnKey = JSON.stringify([format, drawn]);
  const { revision } = state;
  // The sprite is changed in place, and typing a path must not draw it again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawnKey and revision stand for the choices and the sprite's contents.
  const preview = useMemo(
    () => previewOf(sprite, choices),
    [sprite, revision, drawnKey],
  );

  const target = targetFor(choices);
  const named = /[^/\\]$/.test(
    choices.path.trim().replace(/\.(png|gif|aseprite|ase)$/i, ""),
  );
  const ready = named && !preview.error && run?.status !== "running";
  const exists = run?.status === "exists";
  const project = state.hello?.projectDirectory;

  const download = (): void => {
    clearResult();
    try {
      setDownloaded(downloadFiles(renderExport(sprite, target).files));
    } catch (error) {
      setDownloadError(errorText(error));
    }
  };
  const submit = (): void => {
    // Show the path with the extension it is written with.
    setChoices((current) => ({ ...current, path: target.path }));
    if (downloadOnly) {
      download();
    } else {
      setDownloaded(null);
      setDownloadError(null);
      client.exportSprite(target, { remember, replace: exists });
    }
  };

  const formats = FORMATS.filter(
    (each) => each.format !== "tileset" || sprite.tilesets.length > 0,
  );
  const failure =
    preview.error ??
    downloadError ??
    (run?.status === "failed" ? run.message : null);

  return (
    <Dialog title="Export" className="export-dialog" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) {
            submit();
          }
        }}
      >
        <fieldset className="presets">
          <legend>Format</legend>
          {formats.map((each) => (
            <button
              key={each.format}
              type="button"
              aria-pressed={format === each.format}
              onClick={() =>
                change({
                  format: each.format,
                  path: pathForFormat(choices.path, each.format),
                })
              }
            >
              {each.label}
            </button>
          ))}
        </fieldset>
        <p className="dialog-note">
          {FORMATS.find((each) => each.format === format)?.note}
          {format === "aseprite" && preview.text && ` ${preview.text}.`}
        </p>

        <div className="export-columns" hidden={format === "aseprite"}>
          <div className="export-options">
            {format === "png" && sprite.frames.length > 1 && (
              <label className="field wide">
                <span>Frame</span>
                <select
                  value={choices.frame}
                  onChange={(event) => change({ frame: event.target.value })}
                >
                  {sprite.frames.map((frame, index) => (
                    <option key={frame.id} value={frame.id}>
                      {index + 1}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(format === "spritesheet" || format === "gif") &&
              (sprite.tags.length > 0 || choices.tag !== "") && (
                <label className="field wide">
                  <span>Frames</span>
                  <select
                    value={choices.tag}
                    onChange={(event) => change({ tag: event.target.value })}
                  >
                    <option value="">All {sprite.frames.length}</option>
                    {sprite.tags.map((tag) => (
                      <option key={tag.name} value={tag.name}>
                        Tag: {tag.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            {format === "tileset" && sprite.tilesets.length > 1 && (
              <label className="field wide">
                <span>Tileset</span>
                <select
                  value={choices.tileset}
                  onChange={(event) => change({ tileset: event.target.value })}
                >
                  {sprite.tilesets.map((tileset) => (
                    <option key={tileset.id} value={tileset.id}>
                      {tileset.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {format !== "aseprite" && (
              <fieldset className="presets">
                <legend>Scale</legend>
                {SCALES.map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    aria-pressed={choices.scale === scale}
                    onClick={() => change({ scale })}
                  >
                    {scale}×
                  </button>
                ))}
                <NumberField
                  label="Scale"
                  unit="×"
                  min={1}
                  max={MAX_EXPORT_SCALE}
                  value={choices.scale}
                  onCommit={(scale) => change({ scale })}
                />
              </fieldset>
            )}
            {format === "spritesheet" && (
              <>
                <fieldset className="presets">
                  <legend>Arrange</legend>
                  {ARRANGEMENTS.map(({ arrange, label }) => (
                    <button
                      key={arrange}
                      type="button"
                      aria-pressed={choices.arrange === arrange}
                      onClick={() => change({ arrange })}
                    >
                      {label}
                    </button>
                  ))}
                </fieldset>
                {choices.arrange === "columns" && (
                  <div className="export-number">
                    <span>Frames per row</span>
                    <NumberField
                      label="Frames per row"
                      min={1}
                      max={1024}
                      value={choices.columns}
                      onCommit={(columns) => change({ columns })}
                    />
                  </div>
                )}
                <div className="export-number">
                  <span>Padding between frames</span>
                  <NumberField
                    label="Padding between frames"
                    unit="px"
                    min={0}
                    max={64}
                    value={choices.padding}
                    onCommit={(padding) => change({ padding })}
                  />
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={choices.trim}
                    onChange={(event) => change({ trim: event.target.checked })}
                  />
                  Trim empty edges
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={choices.mergeDuplicates}
                    onChange={(event) =>
                      change({ mergeDuplicates: event.target.checked })
                    }
                  />
                  Store identical frames once
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={choices.splitLayers}
                    onChange={(event) =>
                      change({ splitLayers: event.target.checked })
                    }
                  />
                  Every layer separately
                </label>
              </>
            )}
          </div>
          <figure className="export-preview">
            {preview.image && (
              <div className="export-image transparent">
                <PreviewImage image={preview.image} />
              </div>
            )}
            {preview.text && <figcaption>{preview.text}</figcaption>}
          </figure>
        </div>

        <label className="field wide">
          <span>
            {downloadOnly
              ? "File name"
              : `File in ${project ? folderName(project) : "the project"}`}
          </span>
          <input
            value={choices.path}
            spellCheck={false}
            autoComplete="off"
            placeholder="assets/hero.png"
            onChange={(event) => change({ path: event.target.value })}
          />
        </label>
        {!downloadOnly && (
          <label className="check">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => {
                setRemember(event.target.checked);
                clearResult();
              }}
            />
            Remember this export, to write it again later
          </label>
        )}

        <div className="export-status" role="status">
          {failure && <p className="warning">{failure}</p>}
          {exists && (
            <p className="warning">
              {run.paths.join(" and ")} {run.paths.length > 1 ? "are" : "is"}{" "}
              already there. Replace {run.paths.length > 1 ? "them" : "it"}?
            </p>
          )}
          {run?.status === "written" && (
            <p className="export-done">
              <span>Wrote {run.paths.join(" and ")}.</span>
              <button
                type="button"
                className="small-button"
                onClick={client.revealProject}
              >
                {FILE_MANAGER}
              </button>
            </p>
          )}
          {downloaded && (
            <p className="export-done">
              Downloading {downloaded.join(" and ")}.
            </p>
          )}
        </div>

        <div className="dialog-actions">
          {!downloadOnly && (
            <>
              <button
                type="button"
                className="secondary"
                disabled={!ready}
                title="Save a copy outside the project"
                onClick={download}
              >
                Download
              </button>
              <span className="spacer" />
            </>
          )}
          <button type="button" className="secondary" onClick={onClose}>
            Close
          </button>
          <button type="submit" className="primary" disabled={!ready}>
            {downloadOnly
              ? "Download"
              : run?.status === "running"
                ? "Exporting…"
                : exists
                  ? "Replace"
                  : "Export"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
