import { describe, expect, it } from "vitest";
import { JobQueue } from "../src/queue";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("the card's queue of jobs", () => {
  it("runs the jobs in order", async () => {
    const seen: number[] = [];
    const q = new JobQueue(() => undefined);
    for (const n of [1, 2, 3]) q.add(async () => void seen.push(n));
    await tick();
    await tick();
    expect(seen).toEqual([1, 2, 3]);
  });

  it("reports a failed job and still runs the jobs after it", async () => {
    const seen: string[] = [];
    const reported: unknown[] = [];
    const q = new JobQueue((error) => reported.push(error));
    q.add(async () => void seen.push("comment"));
    q.add(async () => {
      throw new Error("vault refused");
    });
    q.add(async () => void seen.push("colour"));
    q.add(async () => void seen.push("copy"));
    await tick();
    await tick();
    await tick();
    expect(seen).toEqual(["comment", "colour", "copy"]);
    expect(reported.map((e) => (e as Error).message)).toEqual(["vault refused"]);
  });

  it("keeps running after a job that never reports back in the same tick", async () => {
    const seen: number[] = [];
    const q = new JobQueue(() => undefined);
    q.add(() => Promise.reject(new Error("first")));
    q.add(async () => void seen.push(2));
    for (let i = 0; i < 4; i++) await tick();
    expect(seen).toEqual([2]);
  });
});
