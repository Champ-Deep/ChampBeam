# Opens the LakeB2B evidence pages from disk (no server), shoots PNGs, writes a2-lakeb2b-render-asserts.json.
# Run: python3 a2-lakeb2b-render-asserts.py   (needs playwright + chromium)
import json, pathlib, re
from playwright.sync_api import sync_playwright

here = pathlib.Path(__file__).parent.resolve()
BAD = ["[mock]", "{first_name}", "Champbeam", "lorem", "undefined", "null"]
res = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    for name in ("acme", "mock"):
        f = here / f"a2-lakeb2b-{name}.html"
        for w, h in ((1440, 900), (375, 812)):
            ctx = b.new_context(viewport={"width": w, "height": h}, is_mobile=w < 700, device_scale_factor=1)
            pg = ctx.new_page()
            reqs = []
            pg.on("request", lambda r: reqs.append(r.url))
            pg.goto(f.as_uri())
            pg.wait_for_load_state("networkidle")
            m = pg.evaluate("""(w) => ({
              scrollWidth: document.documentElement.scrollWidth, innerWidth: w,
              h1Color: getComputedStyle(document.querySelector('h1')).color,
              ctaBg: getComputedStyle(document.querySelector('.cta')).backgroundColor,
              ctaColor: getComputedStyle(document.querySelector('.cta')).color,
              bodyFont: getComputedStyle(document.body).fontFamily,
              scripts: document.querySelectorAll('script').length,
              imgs: document.querySelectorAll('img').length,
              text: document.body.innerText,
              offenders: [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > w + 1).length })""", w)
            pg.screenshot(path=str(here / f"a2-lakeb2b-{name}-{w}.png"), full_page=True)
            text = m.pop("text")
            m["requests"] = reqs
            m["bannedFound"] = [t for t in BAD if t in text] if name == "acme" else "n/a (mock fixture carries [mock] by design)"
            m["dashes"] = len(re.findall("[\u2013\u2014]", text))
            m["pass"] = (m["scrollWidth"] <= w and m["offenders"] == 0 and m["h1Color"] == "rgb(1, 26, 107)"
                         and m["ctaBg"] == "rgb(109, 8, 190)" and m["ctaColor"] == "rgb(255, 255, 255)"
                         and m["bodyFont"].startswith("Montserrat") and len(reqs) == 1 and m["scripts"] == 0 and m["imgs"] == 0
                         and m["dashes"] == 0 and (name == "mock" or m["bannedFound"] == []))
            res[f"{name}-{w}"] = m
            ctx.close()
    b.close()
(here / "a2-lakeb2b-render-asserts.json").write_text(json.dumps(res, indent=2) + "\n")
print({k: v["pass"] for k, v in res.items()})
print(json.dumps(res["acme-375"], indent=1))
