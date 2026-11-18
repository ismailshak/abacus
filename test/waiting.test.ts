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
    expect(waitingName("ryan")).toBe("Ryan");
    expect(waitingName("ann-marie")).toBe("Ann Marie");
    expect(waitingName("j_doe")).toBe("J Doe");
  });

  test("waitingPeople keeps waiting labels only, sorted by name, once per name", () => {
    expect(waitingPeople(["b-work", "waiting:ryan", "waiting:george", "waiting:", "waiting:Ryan", "other"])).toEqual([
      { label: "waiting:george", name: "George" },
      { label: "waiting:ryan", name: "Ryan" },
    ]);
  });

  test("chip text only for waiting labels", () => {
    expect(waitingChipText("waiting:ryan")).toBe("waiting on Ryan");
    expect(waitingChipText("b-work")).toBeNull();
    expect(waitingChipText("waiting:")).toBeNull();
  });
});

describe("normalizeLabelAdds", () => {
  test("reads label_added events (bd 1.3.4 history --events --json), skipping everything else", () => {
    expect(
      normalizeLabelAdds([
        { event_type: "label_added", comment: "Added label: waiting:ryan", created_at: "2026-11-17T21:55:48Z" },
        { event_type: "created", created_at: "2026-11-04T15:39:46Z" },
        { event_type: "label_added", comment: "Added label: b-reposite", created_at: "2026-11-04T15:39:46Z" },
        { event_type: "label_removed", comment: "Removed label: waiting:x", created_at: "2026-11-05T00:00:00Z" },
        { event_type: "label_added", comment: "Added label: bad", created_at: "nope" },
      ]),
    ).toEqual([
      { label: "waiting:ryan", at: "2026-11-17T21:55:48Z" },
      { label: "b-reposite", at: "2026-11-04T15:39:46Z" },
    ]);
    expect(normalizeLabelAdds({ not: "an array" })).toEqual([]);
  });
});

describe("BeadStore.waitingSince", () => {
  async function ready(
    beads = [
      bead("w-1", { labels: ["b-work", "waiting:ryan"] }),
      bead("w-2"),
      bead("w-3", { labels: ["waiting:x"], status: "closed" }),
    ],
  ) {
    const backend = new FakeBackend(beads);
    const store = new BeadStore({ backend, buckets: LABEL_BUCKETS, me: "" });
    await store.ready();
    return { backend, store };
  }

  test("only open beads that carry a waiting label are looked up; the latest add of each label wins", async () => {
    const { backend, store } = await ready();
    backend.labelAdds.set("w-1", [
      { label: "waiting:ryan", at: "2026-11-10T10:00:00Z" },
      { label: "waiting:ryan", at: "2026-11-15T10:00:00Z" },
      { label: "b-work", at: "2026-11-01T10:00:00Z" },
      { label: "waiting:gone", at: "2026-11-02T10:00:00Z" },
    ]);
    expect(await store.waitingSince()).toEqual({ since: { "w-1": { "waiting:ryan": "2026-11-15T10:00:00Z" } } });
    expect(backend.labelAddLoads).toEqual(["w-1"]);
  });

  test("results are cached until the bead's updated_at changes", async () => {
    const { backend, store } = await ready();
    backend.labelAdds.set("w-1", [{ label: "waiting:ryan", at: "2026-11-10T10:00:00Z" }]);
    await store.waitingSince();
    await store.waitingSince();
    expect(backend.labelAddLoads).toEqual(["w-1"]);
    backend.beads.set("w-1", bead("w-1", { labels: ["b-work", "waiting:ryan"], updated_at: "2026-11-16T00:00:00Z" }));
    backend.touch();
    await store.idle();
    await store.waitingSince();
    expect(backend.labelAddLoads).toEqual(["w-1", "w-1"]);
  });

  test("a bead whose history cannot be read is left out, and retried next time", async () => {
    const { backend, store } = await ready();
    let fail = true;
    backend.loadLabelAdds = async (id) => {
      backend.labelAddLoads.push(id);
      if (fail) throw new Error("bd history failed");
      return [{ label: "waiting:ryan", at: "2026-11-10T10:00:00Z" }];
    };
    expect(await store.waitingSince()).toEqual({ since: {} });
    fail = false;
    expect(await store.waitingSince()).toEqual({ since: { "w-1": { "waiting:ryan": "2026-11-10T10:00:00Z" } } });
  });

  test("GET /api/waiting serves it", async () => {
    const { backend, store } = await ready();
    backend.labelAdds.set("w-1", [{ label: "waiting:ryan", at: "2026-11-10T10:00:00Z" }]);
    const rt = fakeRuntime();
    const app = createApp({ runtime: rt, loaded: await loadConfig(rt), store });
    const res = await app.request("/api/waiting");
    expect(res.status).toBe(200);
    expect((await res.json()) as WaitingResponse).toEqual({
      since: { "w-1": { "waiting:ryan": "2026-11-10T10:00:00Z" } },
    });
  });
});
