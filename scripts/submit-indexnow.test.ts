import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  INDEXNOW_KEY, SITE, buildPayload, changedUrls, previousDeployment, sitemapUrls, sourceFile, submit, waitForKey,
} from "./submit-indexnow.mjs";

const path = (file: string) => fileURLToPath(new URL(`../${file}`, import.meta.url));
const live = sitemapUrls(readFileSync(path("playground/public/sitemap.xml"), "utf8"));

describe("IndexNow key", () => {
  it("is served from the site root", () => {
    expect(INDEXNOW_KEY).toMatch(/^[a-zA-Z0-9-]{8,128}$/);
    expect(readFileSync(path(`playground/public/${INDEXNOW_KEY}.txt`), "utf8")).toBe(INDEXNOW_KEY);
  });
});

describe("sitemap pages", () => {
  it("all map to a file in the repository", () => {
    expect(live.length).toBeGreaterThan(0);
    expect(live.filter((url) => !existsSync(path(sourceFile(url))))).toEqual([]);
  });
  it("all belong to the submitted host", () => {
    expect(live.every((url) => new URL(url).host === buildPayload([]).host)).toBe(true);
  });
});

describe("changedUrls", () => {
  const squat = `${SITE}/moves/squat.html`;
  const gone = `${SITE}/moves/gone.html`;
  it("returns changed and deleted pages, without duplicates", () => {
    expect(changedUrls({
      before: [`${SITE}/`, squat, gone],
      after: [`${SITE}/`, squat],
      changedFiles: ["playground/public/moves/squat.html", "playground/public/moves/gone.html", "README.md"],
    })).toEqual([squat, gone]);
  });
  it("returns nothing when no page changed", () => {
    expect(changedUrls({ before: [squat], after: [squat], changedFiles: ["README.md", ""] })).toEqual([]);
  });
});

describe("previousDeployment", () => {
  const list = [{ id: 4 }, { id: 3 }, { id: 2 }, { id: 1 }];
  it("skips newer, current and failed deployments", async () => {
    expect(await previousDeployment(3, list, async ({ id }: { id: number }) => id !== 2)).toEqual({ id: 1 });
  });
  it("is undefined when there is none", async () => {
    expect(await previousDeployment(1, list, async () => true)).toBeUndefined();
  });
});

describe("waitForKey", () => {
  const pause = async () => {};
  it("retries until the key is live", async () => {
    const answers = [undefined, "old", `${INDEXNOW_KEY}\n`];
    let calls = 0;
    await waitForKey({ load: async () => answers[calls++], pause });
    expect(calls).toBe(3);
  });
  it("fails when the key never appears", async () => {
    await expect(waitForKey({ load: async () => undefined, attempts: 2, pause })).rejects.toThrow("does not serve");
  });
});

describe("submit", () => {
  const answer = (status: number) => async () => new Response("body", { status });
  it("accepts 200 and 202", async () => {
    expect(await submit([`${SITE}/`], answer(200))).toBe(200);
    expect(await submit([`${SITE}/`], answer(202))).toBe(202);
  });
  it("fails on a refusal", async () => {
    await expect(submit([`${SITE}/`], answer(403))).rejects.toThrow("HTTP 403");
  });
});
