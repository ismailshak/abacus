import { describe, expect, test } from "bun:test";
import { BeadStore } from "../src/server/beads/store.ts";
import { normalizeLabelAdds } from "../src/server/beads/bd-json.ts";
import { createApp } from "../src/server/app.ts";
import { loadConfig } from "../src/server/config.ts";
import { waitingChipText, waitingName, waitingPeople } from "../src/shared/waiting.ts";
import type { WaitingResponse } from "../src/shared/types.ts";
import { bead, FakeBackend, fakeRuntime, LABEL_BUCKETS } from "./support/fakes.ts";

describe("waiting labels", () => {
  test("names are capitalised from the label", () => {
    expect(waitingName("sam")).toBe("Sam");
    expect(waitingName("ann-marie")).toBe("Ann Marie");
    expect(waitingName("j_doe")).toBe("J Doe");
  });

  test("waitingPeople keeps waiting labels only, sorted by name, once per name", () => {
    const labels = ["b-work", "waiting:sam", "waiting:ben", "waiting:", "waiting:Sam", "other"];
    expect(waitingPeople(labels, "waiting:")).toEqual([
      { label: "waiting:ben", name: "Ben" },
      { label: "waiting:sam", name: "Sam" },
    ]);
  });

  test("a custom prefix replaces the default; an empty one turns waiting labels off", () => {
    const labels = ["waiting:sam", "on:ben"];
    expect(waitingPeople(labels, "on:")).toEqual([{ label: "on:ben", name: "Ben" }]);
    expect(waitingPeople(labels, "")).toEqual([]);
    expect(waitingChipText("on:ben", "on:")).toBe("waiting on Ben");
    expect(waitingChipText("waiting:sam", "on:")).toBeNull();
    expect(waitingChipText("waiting:sam", "")).toBeNull();
  });

  test("chip text only for waiting labels", () => {
    expect(waitingChipText("waiting:sam", "waiting:")).toBe("waiting on Sam");
    expect(waitingChipText("b-work", "waiting:")).toBeNull();
    expect(waitingChipText("waiting:", "waiting:")).toBeNull();
  });
});

describe("normalizeLabelAdds", () => {
  test("reads label_added events (bd 1.3.4 history --events --json), skipping everything else", () => {
    expect(
      normalizeLabelAdds([
        { event_type: "label_added", comment: "Added label: waiting:sam", created_at: "2026-11-17T21:55:48Z" },
        { event_type: "created", created_at: "2026-11-04T15:39:46Z" },
        { event_type: "label_added", comment: "Added label: b-site", created_at: "2026-11-04T15:39:46Z" },
        { event_type: "label_removed", comment: "Removed label: waiting:x", created_at: "2026-11-05T00:00:00Z" },
        { event_type: "label_added", comment: "Added label: bad", created_at: "nope" },
      ]),
    ).toEqual([
      { label: "waiting:sam", at: "2026-11-17T21:55:48Z" },
      { label: "b-site", at: "2026-11-04T15:39:46Z" },
    ]);
    expect(normalizeLabelAdds({ not: "an array" })).toEqual([]);
  });
});

describe("BeadStore.waitingSince", () => {
  async function ready(
    beads = [
      bead("proj-1", { labels: ["b-work", "waiting:sam"] }),
      bead("proj-2"),
      bead("proj-3", { labels: ["waiting:x"], status: "closed" }),
    ],
    waitingPrefix = "waiting:",
  ) {
    const backend = new FakeBackend(beads);
    const store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix, me: "" });
    await store.ready();
    return { backend, store };
  }

  test("only open beads that carry a waiting label are looked up; the latest add of each label wins", async () => {
    const { backend, store } = await ready();
    backend.labelAdds.set("proj-1", [
      { label: "waiting:sam", at: "2026-11-10T10:00:00Z" },
      { label: "waiting:sam", at: "2026-11-15T10:00:00Z" },
      { label: "b-work", at: "2026-11-01T10:00:00Z" },
      { label: "waiting:gone", at: "2026-11-02T10:00:00Z" },
    ]);
    expect(await store.waitingSince()).toEqual({ since: { "proj-1": { "waiting:sam": "2026-11-15T10:00:00Z" } } });
    expect(backend.labelAddLoads).toEqual(["proj-1"]);
  });

  test("looks labels up by the configured prefix; an empty prefix looks up nothing", async () => {
    const beads = [bead("proj-1", { labels: ["waiting:sam", "on:ben"] })];
    const custom = await ready(beads, "on:");
    custom.backend.labelAdds.set("proj-1", [
      { label: "waiting:sam", at: "2026-11-10T10:00:00Z" },
      { label: "on:ben", at: "2026-11-12T10:00:00Z" },
    ]);
    expect(await custom.store.waitingSince()).toEqual({ since: { "proj-1": { "on:ben": "2026-11-12T10:00:00Z" } } });
    const off = await ready(beads, "");
    expect(await off.store.waitingSince()).toEqual({ since: {} });
    expect(off.backend.labelAddLoads).toEqual([]);
  });

  test("results are cached until the bead's updated_at changes", async () => {
    const { backend, store } = await ready();
    backend.labelAdds.set("proj-1", [{ label: "waiting:sam", at: "2026-11-10T10:00:00Z" }]);
    await store.waitingSince();
    await store.waitingSince();
    expect(backend.labelAddLoads).toEqual(["proj-1"]);
    backend.beads.set(
      "proj-1",
      bead("proj-1", { labels: ["b-work", "waiting:sam"], updated_at: "2026-11-16T00:00:00Z" }),
    );
    backend.touch();
    await store.idle();
    await store.waitingSince();
    expect(backend.labelAddLoads).toEqual(["proj-1", "proj-1"]);
  });

  test("a bead whose history cannot be read is left out, and retried next time", async () => {
    const { backend, store } = await ready();
    let fail = true;
    backend.loadLabelAdds = async (id) => {
      backend.labelAddLoads.push(id);
      if (fail) throw new Error("bd history failed");
      return [{ label: "waiting:sam", at: "2026-11-10T10:00:00Z" }];
    };
    expect(await store.waitingSince()).toEqual({ since: {} });
    fail = false;
    expect(await store.waitingSince()).toEqual({ since: { "proj-1": { "waiting:sam": "2026-11-10T10:00:00Z" } } });
  });

  test("GET /api/waiting serves it", async () => {
    const { backend, store } = await ready();
    backend.labelAdds.set("proj-1", [{ label: "waiting:sam", at: "2026-11-10T10:00:00Z" }]);
    const rt = fakeRuntime();
    const app = createApp({ runtime: rt, loaded: await loadConfig(rt), store });
    const res = await app.request("/api/waiting");
    expect(res.status).toBe(200);
    expect((await res.json()) as WaitingResponse).toEqual({
      since: { "proj-1": { "waiting:sam": "2026-11-10T10:00:00Z" } },
    });
  });
});
