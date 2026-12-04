/**
 * Groups & friends: switch between groups, send a duel pack so friends can vote on their
 * own phones, send votes back, and merge friends' votes. Files only, no server.
 */
import { parseShareFile, ShareError, slug } from "../../core/share";
import * as store from "../../core/store";
import type { Group } from "../../core/types";
import type { Screen } from "../app";
import { navigate } from "../app";
import { h, icon, toast } from "../dom";
import { pickFiles, shareOrDownload } from "../files";
import { haptic } from "../haptics";

const SHARE_CONSENT = "Everyone in these photos agreed to their photo being sent to the friends I share it with.";

export function shareScreen(): Screen {
  const el = h("section", { class: "screen" });
  let consent = false;
  let busy = "";

  const render = () => {
    if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === "text") return;
    el.replaceChildren(...content());
  };

  function content(): Node[] {
    const g = store.activeGroup();
    return [
      h("header", { class: "screen-head" }, h("div", null, h("h1", null, "Groups & friends"), h("p", { class: "muted" }, "Friends vote on their own phones. Photos travel as a file you send them, never through a server."))),
      currentGroupCard(g),
      g.role === "host" ? hostCard(g) : guestCard(g),
      openFileCard(),
      groupsCard(g),
    ];
  }

  function nameField(id: string, label: string, value: string, placeholder: string, onSave: (v: string) => void) {
    const input = h("input", { type: "text", id, value, placeholder, maxlength: "40", autocomplete: "off" });
    input.addEventListener("change", () => onSave(input.value.trim()));
    input.addEventListener("blur", () => setTimeout(render, 0));
    return h("label", { class: "field", for: id }, h("span", null, label), input);
  }

  function currentGroupCard(g: Group): HTMLElement {
    const count = store.allFaces().length;
    return h(
      "div",
      { class: "card" },
      h("p", { class: "eyebrow" }, g.role === "host" ? "Your group" : `Duel pack${g.hostName ? ` from ${g.hostName}` : ""}`),
      nameField("group-name", "Group name", g.name, "e.g. Biology 2B", (v) => void store.updateGroup({ name: v || g.name })),
      h("p", { class: "muted small" }, `${count} ${count === 1 ? "photo" : "photos"} · ${store.ranked().length} ranked`),
      g.role === "host"
        ? h(
            "label",
            { class: "switch setting" },
            h("input", {
              type: "checkbox",
              checked: g.classMode,
              onchange: (e: Event) => void store.updateGroup({ classMode: (e.target as HTMLInputElement).checked }),
            }),
            h("span", { class: "switch-track", "aria-hidden": "true" }),
            h(
              "span",
              null,
              h("strong", null, "Class mode"),
              h("br"),
              h("span", { class: "muted small" }, "Faces show as Face A / Face B while voting, for you and your friends. Names are revealed on the results page."),
            ),
          )
        : null,
    );
  }

  function hostCard(g: Group): HTMLElement {
    const faces = store.allFaces().length;
    const friends = store.voters();
    const consentBox = h("input", { type: "checkbox", id: "share-consent", checked: consent });
    consentBox.addEventListener("change", () => {
      consent = consentBox.checked;
      haptic.tap();
      render();
    });
    const canSend = consent && faces >= 2 && !busy;
    return h(
      "div",
      { class: "card" },
      h("h2", null, "Let friends vote"),
      h(
        "ol",
        { class: "steps" },
        h("li", null, h("strong", null, "Send the duel pack"), " (a file with the photos and names) over WhatsApp, AirDrop, email…"),
        h("li", null, "Friends open Symmetry Duel, tap ", h("strong", null, "Open a file"), " on this screen, pick the pack, and vote."),
        h("li", null, "They tap ", h("strong", null, "Send my votes back"), ". Open their votes file here and they're added to your ranking."),
      ),
      nameField("my-name", "Your name (shown to friends)", store.settings().myName, "e.g. Sam", (v) => void store.updateSettings({ myName: v })),
      h("label", { class: "consent consent-sm", for: "share-consent" }, consentBox, h("span", null, h("strong", null, SHARE_CONSENT))),
      faces < 2 ? h("p", { class: "muted small" }, "Add at least two photos first.") : null,
      h(
        "button",
        { class: "btn btn-primary btn-block btn-lg", type: "button", disabled: !canSend, onclick: sendPack },
        icon("send"),
        busy === "pack" ? "Preparing…" : "Send duel pack",
      ),
      h("button", { class: "btn btn-block", type: "button", disabled: !!busy, onclick: () => void openFiles(true) }, icon("file"), "Add friends' votes"),
      friends.length
        ? h(
            "div",
            null,
            h("h2", null, "Votes from friends"),
            h(
              "ul",
              { class: "voter-list" },
              friends.map((f) => h("li", null, h("span", null, f.name), h("span", { class: "muted" }, `${f.votes} ${f.votes === 1 ? "vote" : "votes"}`))),
            ),
          )
        : h("p", { class: "muted small" }, `No friends' votes yet. ${g.classMode ? "Class mode is on, so friends see Face A / Face B." : ""}`),
    );
  }

  function guestCard(g: Group): HTMLElement {
    const mine = store.myVoteCount();
    return h(
      "div",
      { class: "card" },
      h("h2", null, "Send your votes back"),
      h(
        "p",
        { class: "muted" },
        mine
          ? `You've made ${mine} ${mine === 1 ? "vote" : "votes"}. Send them to ${g.hostName || "the person who sent the pack"} to add them to their ranking. You can send again later; votes are never counted twice.`
          : "Place the photos and do some duels first, then send your votes back.",
      ),
      nameField("my-name", "Your name (shown with your votes)", store.settings().myName, "e.g. Alex", (v) => void store.updateSettings({ myName: v })),
      h(
        "button",
        { class: "btn btn-primary btn-block btn-lg", type: "button", disabled: !mine || !!busy, onclick: sendVotes },
        icon("send"),
        "Send my votes back",
      ),
      store.unplaced().length ? h("a", { class: "btn btn-block", href: "#/place" }, `Place ${store.unplaced().length} photos`) : h("a", { class: "btn btn-block", href: "#/duel" }, "Duel"),
      h("p", { class: "muted small" }, "Please don't forward these photos. Delete this group when you're done (below)."),
    );
  }

  function openFileCard(): HTMLElement {
    return h(
      "div",
      { class: "card" },
      h("h2", null, "Open a file"),
      h("p", { class: "muted" }, "A duel pack from a friend, or a votes file sent back to you."),
      h("button", { class: "btn btn-block", type: "button", disabled: !!busy, onclick: () => void openFiles(true) }, icon("file"), busy === "open" ? "Opening…" : "Open a file"),
    );
  }

  function groupsCard(g: Group): HTMLElement {
    const all = store.groups();
    const newName = h("input", { type: "text", id: "new-group", placeholder: "New group name", maxlength: "40", autocomplete: "off" });
    return h(
      "div",
      { class: "card" },
      h("h2", null, "Your groups"),
      h(
        "ul",
        { class: "group-list" },
        all.map((x) =>
          h(
            "li",
            { class: x.id === g.id ? "active" : "" },
            h(
              "span",
              { class: "group-info" },
              h("strong", null, x.name),
              h("span", { class: "muted small" }, `${x.role === "guest" ? `From ${x.hostName || "a friend"}` : "Yours"} · ${store.facesIn(x.id).length} photos`),
            ),
            x.id === g.id
              ? h("span", { class: "tag" }, "Open")
              : h(
                  "button",
                  {
                    class: "btn btn-sm",
                    type: "button",
                    onclick: async () => {
                      await store.switchGroup(x.id);
                      haptic.tap();
                      navigate("rank");
                    },
                  },
                  "Switch",
                ),
          ),
        ),
      ),
      h(
        "div",
        { class: "inline-form" },
        newName,
        h(
          "button",
          {
            class: "btn",
            type: "button",
            onclick: async () => {
              const gNew = await store.createGroup(newName.value);
              toast(`Made “${gNew.name}”`);
              navigate("rank");
            },
          },
          icon("plus"),
          "New",
        ),
      ),
      h(
        "button",
        {
          class: "btn btn-block btn-danger",
          type: "button",
          onclick: async () => {
            const n = store.allFaces().length;
            if (!confirm(`Delete “${g.name}” with its ${n} ${n === 1 ? "photo" : "photos"} and all votes? This cannot be undone.`)) return;
            await store.deleteGroup(g.id);
            toast("Group deleted");
            render();
          },
        },
        icon("trash"),
        "Delete this group",
      ),
    );
  }

  async function sendPack() {
    const g = store.activeGroup();
    busy = "pack";
    render();
    try {
      const pack = await store.exportPack(store.settings().myName);
      const blob = new Blob([JSON.stringify(pack)], { type: "application/json" });
      const how = await shareOrDownload(blob, `duel-pack-${slug(g.name)}.json`, `${g.name}: Symmetry Duel pack`);
      if (how !== "cancelled") {
        haptic.placed();
        toast(how === "shared" ? "Duel pack sent" : "Duel pack saved: send the file to your friends");
      }
    } catch (err) {
      console.error(err);
      toast("Could not make the duel pack.");
    } finally {
      busy = "";
      render();
    }
  }

  async function sendVotes() {
    const g = store.activeGroup();
    const votes = store.exportVotes();
    const who = slug(store.settings().myName || "friend");
    const blob = new Blob([JSON.stringify(votes)], { type: "application/json" });
    const how = await shareOrDownload(blob, `votes-${slug(g.name)}-${who}.json`, `My votes for ${g.name}`);
    if (how !== "cancelled") {
      haptic.placed();
      toast(how === "shared" ? "Votes sent" : `Votes saved: send the file to ${g.hostName || "the organizer"}`);
    }
  }

  async function openFiles(multiple: boolean) {
    const files = await pickFiles(multiple);
    if (!files.length) return;
    busy = "open";
    render();
    const messages: string[] = [];
    let goRank = false;
    for (const file of files) {
      try {
        const parsed = parseShareFile(await file.text());
        if (parsed.kind === "pack") {
          const own = store.groups().some((x) => x.id === parsed.pack.groupId && x.role === "host");
          if (own) throw new ShareError("This is your own group's duel pack. Send it to your friends instead.");
          if (!confirm(`Open “${parsed.pack.groupName}” (${parsed.pack.faces.length} photos${parsed.pack.from ? ` from ${parsed.pack.from}` : ""})? Only keep these photos for voting, and don't forward them.`)) continue;
          const res = await store.importPack(parsed.pack);
          messages.push(res.added ? `Opened “${res.group.name}”: ${res.added} photos to place` : `“${res.group.name}” is already open`);
          goRank = true;
        } else {
          const res = await store.importVotes(parsed.votes);
          messages.push(
            res.applied.length
              ? `Added ${res.applied.length} votes from ${res.voterName}`
              : `No new votes from ${res.voterName}${res.duplicates ? " (already added)" : ""}`,
          );
        }
      } catch (err) {
        messages.push(err instanceof ShareError ? err.message : `Couldn't open ${file.name}.`);
        if (!(err instanceof ShareError)) console.error(err);
      }
    }
    busy = "";
    haptic.placed();
    toast(messages.join("\n"));
    if (goRank) navigate(store.unplaced().length ? "place" : "rank");
    else render();
  }

  render();
  return { el, update: render };
}
