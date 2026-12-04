import * as store from "../../core/store";
import type { Face } from "../../core/types";
import type { Screen } from "../app";
import { navigate } from "../app";
import { h, icon, toast } from "../dom";
import { haptic } from "../haptics";
import { measuredPill } from "../widgets";

const CONSENT_TEXT = "Everyone in these photos agreed to take part.";

/** Turns "jamie_lee.jpg" into "jamie lee"; camera file names become "". */
export function nameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "");
  if (/^(img|image|pxl|dsc|photo|screenshot|capture|whatsapp|signal|\d)/i.test(base)) return "";
  return base.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

export function addScreen(): Screen {
  let consent = false;
  let busy = false;
  const added: Face[] = [];

  const consentBox = h("input", { type: "checkbox", id: "consent" });
  const fileInput = h("input", { type: "file", accept: "image/*", multiple: true, class: "visually-hidden", id: "file-input" });
  const camInput = h("input", { type: "file", accept: "image/*", capture: "user", class: "visually-hidden", id: "cam-input" });
  const chooseBtn = h("label", { class: "btn btn-primary btn-lg", for: "file-input" }, icon("image"), "Choose photos");
  const camBtn = h("label", { class: "btn btn-lg", for: "cam-input" }, icon("camera"), "Take photo");
  const status = h("p", { class: "muted drop-status", "aria-live": "polite" });
  const drop = h(
    "div",
    { class: "dropzone", tabindex: "-1" },
    h("div", { class: "drop-icon", "aria-hidden": "true" }, icon("image", "icon icon-xl")),
    h("p", null, h("strong", null, "Drop photos here"), h("br"), h("span", { class: "muted" }, "or use the buttons below")),
    h("div", { class: "drop-buttons" }, chooseBtn, camBtn),
    status,
    fileInput,
    camInput,
  );
  const staging = h("div", { class: "staging" });

  const setConsent = (v: boolean) => {
    consent = v;
    drop.classList.toggle("disabled", !v);
    fileInput.disabled = !v;
    camInput.disabled = !v;
    chooseBtn.setAttribute("aria-disabled", String(!v));
    camBtn.setAttribute("aria-disabled", String(!v));
    status.textContent = v ? "" : "Tick the consent box first.";
  };
  consentBox.addEventListener("change", () => {
    setConsent(consentBox.checked);
    haptic.tap();
  });
  setConsent(false);

  const blockIfNoConsent = (e: Event) => {
    if (!consent) {
      e.preventDefault();
      haptic.warn();
      toast("Please confirm consent first.");
      consentBox.focus();
    }
  };
  chooseBtn.addEventListener("click", blockIfNoConsent);
  camBtn.addEventListener("click", blockIfNoConsent);

  async function handle(files: File[]) {
    if (!consent) {
      toast("Please confirm consent first.");
      return;
    }
    const images = files.filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif|gif|avif)$/i.test(f.name));
    if (!images.length || busy) return;
    busy = true;
    status.textContent = `Adding 0 of ${images.length}…`;
    const faces = await store.addPhotos(
      images.map((file) => ({ file, name: nameFromFile(file.name) })),
      (done, total) => {
        status.textContent = `Adding ${done} of ${total}…`;
      },
    );
    busy = false;
    const failed = images.length - faces.length;
    status.textContent = failed ? `${failed} photo(s) could not be read.` : "";
    added.push(...faces);
    if (faces.length) haptic.placed();
    renderStaging();
  }

  fileInput.addEventListener("change", () => {
    void handle([...(fileInput.files ?? [])]);
    fileInput.value = "";
  });
  camInput.addEventListener("change", () => {
    void handle([...(camInput.files ?? [])]);
    camInput.value = "";
  });
  for (const ev of ["dragenter", "dragover"]) {
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      if (consent) drop.classList.add("over");
    });
  }
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    void handle([...(e.dataTransfer?.files ?? [])]);
  });

  function renderStaging() {
    if (!added.length) {
      staging.replaceChildren();
      return;
    }
    const live = added.filter((f) => store.getFace(f.id));
    staging.replaceChildren(
      h("h2", null, "Name your photos"),
      h("p", { class: "muted" }, store.activeGroup().classMode ? "Names stay hidden during duels (Face A / Face B) and are revealed on the results page." : "Names show on cards and in the ranking."),
      h(
        "ul",
        { class: "stage-list" },
        live.map((f) => {
          const input = h("input", {
            type: "text",
            value: f.name,
            maxlength: "40",
            "aria-label": "Name",
            enterkeyhint: "done",
          });
          input.addEventListener("change", () => void store.updateFace(f.id, { name: input.value.trim() || f.name }));
          return h(
            "li",
            { class: "stage-item" },
            h("img", { class: "thumb", src: store.imageUrl(f), alt: "" }),
            input,
            h("span", { dataset: { measured: f.id } }, measuredPill(f, true)),
          );
        }),
      ),
      h(
        "a",
        { class: "btn btn-primary btn-block btn-lg", href: "#/place" },
        `Place ${store.unplaced().length} ${store.unplaced().length === 1 ? "face" : "faces"} →`,
      ),
    );
  }

  const el = h(
    "section",
    { class: "screen" },
    h("header", { class: "screen-head" }, h("h1", null, "Add photos")),
    h(
      "label",
      { class: "consent", for: "consent" },
      consentBox,
      h("span", null, h("strong", null, CONSENT_TEXT), h("br"), h("span", { class: "muted" }, "Required before adding any photo. Anyone can ask to be removed at any time.")),
    ),
    drop,
    h(
      "p",
      { class: "tip" },
      icon("lock", "icon icon-sm"),
      " Photos are shrunk to 640px and stored only in this browser. Best results: face the camera straight on, even light, no glasses, hair off the face.",
    ),
    staging,
  );

  const group = store.activeGroup();
  if (group.role === "guest") {
    el.replaceChildren(
      h("header", { class: "screen-head" }, h("h1", null, "Add photos")),
      h(
        "div",
        { class: "empty" },
        h("h2", null, `“${group.name}” is a friend's duel pack`),
        h("p", { class: "muted" }, "You can vote on these photos, but not add new ones. To rank your own photos, switch to one of your own groups or make a new one."),
        h("a", { class: "btn btn-primary", href: "#/share" }, "Groups & friends"),
      ),
    );
  }

  return {
    el,
    update: () => {
      // Refresh the measurement pills as analyses finish, without losing typed names.
      for (const span of el.querySelectorAll<HTMLElement>("[data-measured]")) {
        const f = store.getFace(span.dataset.measured ?? "");
        if (f) span.replaceChildren(measuredPill(f, true));
      }
      if (!store.allFaces().length && added.length) navigate("rank");
    },
  };
}
