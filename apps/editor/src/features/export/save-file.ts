import type { ExportFile } from "@motif/codecs";

const fileName = (path: string): string => path.split("/").pop() ?? path;

/** Hands files to the browser to download, or in the desktop app to save where the user picks. */
export function downloadFiles(files: readonly ExportFile[]): string[] {
  return files.map((file) => {
    const name = fileName(file.path);
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(file.bytes)], {
        type: "application/octet-stream",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    // The download has read the address by then.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return name;
  });
}
