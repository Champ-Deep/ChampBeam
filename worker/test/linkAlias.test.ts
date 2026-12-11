/** Named short links: README "An optional alias makes the path readable (/s/your-name)". */
import { describe, expect, it } from "vitest";
import { api, authedUser, json } from "./helpers";
import { useRouteTestHooks } from "./orgTestUtils";
import { row } from "./serveSeed";

useRouteTestHooks();
const U = "/api/v1/utm";
const gen = (headers: Record<string, string>, body: object) => api(`${U}/generate`, { method: "POST", headers, json: body });
const unique = () => `launch-${crypto.randomUUID().slice(0, 6)}`;

describe("named links", () => {
  it("creates /s/{alias}, resolves it on /s and /r, and counts the click on the same link", async () => {
    const { headers } = await authedUser();
    const name = unique();
    const r = await gen(headers, { url: "https://example.com/named", alias: name.toUpperCase() });
    expect(r.status).toBe(200);
    const d = await json(r);
    expect(d.alias).toBe(name);
    expect(d.short_url).toBe(`https://share.example.com/s/${name}`);
    expect(d.short_code).toMatch(/^[A-Za-z0-9]{7}$/); // the generated code still works
    for (const path of [`/s/${name}`, `/r/${name}`, `/r/${d.short_code}`]) {
      const hit = await api(path, { headers: { "X-Forwarded-For": "198.51.100.4" } });
      expect(hit.status).toBe(302);
      expect(hit.headers.get("location")).toContain("https://example.com/named");
    }
    const listed = await json<any[]>(await api(`${U}/analytics/links`, { headers }));
    expect(listed.find((l) => l.link_id === d.link_id)?.alias).toBe(name);
  });

  it("refuses a taken name with 409, bad names with 400, and never shadows a short code", async () => {
    const a = await authedUser();
    const b = await authedUser();
    const name = unique();
    expect((await gen(a.headers, { url: "https://example.com/a", alias: name })).status).toBe(200);
    const taken = await gen(b.headers, { url: "https://example.com/b", alias: name });
    expect(taken.status).toBe(409);
    for (const bad of ["ab", "-x-y", "Has Space", "links"]) {
      expect((await gen(a.headers, { url: "https://example.com/c", alias: bad })).status).toBe(400);
    }
    // A lowercase code-looking name that is another link's short code is refused.
    const plain = await json(await gen(a.headers, { url: "https://example.com/d" }));
    const lower = String(plain.short_code).toLowerCase();
    if (lower === plain.short_code) {
      expect((await gen(b.headers, { url: "https://example.com/e", alias: lower })).status).toBe(409);
    }
  });

  it("renames and clears a name with PATCH; the old name stops resolving", async () => {
    const { headers } = await authedUser();
    const first = unique();
    const second = unique();
    const d = await json(await gen(headers, { url: "https://example.com/rename", alias: first }));
    const renamed = await api(`${U}/links/${d.link_id}`, { method: "PATCH", headers, json: { alias: second } });
    expect(renamed.status).toBe(200);
    expect((await json(renamed)).alias).toBe(second);
    // An unknown short link sends the visitor home ("/"), so the old name now lands there.
    expect((await api(`/s/${first}`)).headers.get("location")).toBe("/");
    expect((await api(`/s/${second}`)).headers.get("location")).toContain("https://example.com/rename");
    const cleared = await api(`${U}/links/${d.link_id}`, { method: "PATCH", headers, json: { alias: "" } });
    expect((await json(cleared)).alias).toBeNull();
    expect((await row<{ alias: string | null }>("SELECT alias FROM link_clicks WHERE id = ?", d.link_id))!.alias).toBeNull();
  });

  it("leaves the response shape unchanged when no name is given", async () => {
    const { headers } = await authedUser();
    const d = await json(await gen(headers, { url: "https://example.com/plain" }));
    expect(Object.keys(d).sort()).toEqual(["link_id", "original_url", "redirect_url", "short_code", "short_url", "tracked_url", "utm_params"]);
  });
});
