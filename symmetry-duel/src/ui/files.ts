import { h, toast } from "./dom";

/** Saves a file through the browser's download. */
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`Saved ${name}`);
}

/**
 * Opens the phone's share sheet (WhatsApp, AirDrop, Messages…) with the file, or
 * downloads it where sharing files isn't supported. Returns how it was sent.
 */
export async function shareOrDownload(blob: Blob, name: string, title: string): Promise<"shared" | "saved" | "cancelled"> {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (err) {
      if ((err as DOMException)?.name === "AbortError") return "cancelled";
    }
  }
  download(blob, name);
  return "saved";
}

/** Lets the user pick files. Resolves with the chosen files (empty if cancelled). */
export function pickFiles(multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    // No `accept` filter: iOS greys out .json files for some filters.
    const input = h("input", { type: "file", multiple, class: "visually-hidden" });
    input.addEventListener("change", () => {
      resolve([...(input.files ?? [])]);
      input.remove();
    });
    input.addEventListener("cancel", () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}
