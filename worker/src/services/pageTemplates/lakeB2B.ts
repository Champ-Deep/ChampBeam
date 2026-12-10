/**
 * Lake B2B one-pager for the A2 agent job (POST /api/v1/assistant/pages), same copy JSON and structure as
 * championsGroup.ts. One self-contained document, inline <style>, no script, no image, no webfont, no
 * external URL except the CTA href, and every string HTML-escaped.
 * Tokens: lakeb2b-brand-guidelines SKILL.md. "Lake B2B" is text only, no logo image (ruling t_79fe95af).
 */
import { escapeHtml as esc } from "../../lib/accessPages";
import type { PageContent } from "./championsGroup";

const STYLE = `
/* Design direction.
   Grounds: white page, one light grey band behind How we help. Purple is the accent, never a ground.
   Navy #011A6B: h1 and headings. Purple #6D08BE: rule under h1, step numbers, list markers, CTA (white text).
   Gold #FFB703: one small tag on the top line, dark ink only. Red is not used.
   Type: Montserrat if installed, Arial otherwise (brand fallback), no webfont load.
   Rhythm: one 760px column, 44px between sections, same left edge for every block. */
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:#FFFFFF;color:#1A1230;font-family:Montserrat,Arial,sans-serif;font-size:16px;line-height:1.6;overflow-wrap:anywhere}
main{max-width:760px;margin:0 auto;padding:56px 32px 40px}
.top{margin:0 0 20px}
.tag{display:inline-block;padding:4px 12px;border-radius:4px;background:#FFB703;color:#0C0420;font-size:14px;font-weight:700;letter-spacing:0.01em}
h1{margin:0;color:#011A6B;font-size:38px;line-height:1.18;font-weight:700;letter-spacing:-0.01em;text-wrap:balance}
.rule{width:64px;height:4px;margin:20px 0 0;border:0;border-radius:2px;background:#6D08BE}
.sub{margin:20px 0 0;font-size:18px;line-height:1.55;color:#463F5C}
h2{margin:0 0 16px;color:#011A6B;font-size:20px;line-height:1.3;font-weight:700}
section{margin-top:44px}
.heard ul,.proof ul{margin:0;padding:0;list-style:none}
.heard li,.proof li{position:relative;padding:12px 0 12px 22px;border-top:1px solid #E4DEEE}
.heard li:last-child,.proof li:last-child{border-bottom:1px solid #E4DEEE}
.heard li::before{content:"";position:absolute;left:0;top:22px;width:8px;height:8px;border-radius:2px;background:#6D08BE}
.proof li::before{content:"";position:absolute;left:0;top:22px;width:8px;height:8px;border-radius:50%;border:2px solid #6D08BE}
.help{background:#F4F2F7;border-radius:16px;padding:32px}
.help ol{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:minmax(0,1fr);gap:24px}
.help li{display:flex;gap:16px;align-items:flex-start}
.num{flex:0 0 40px;width:40px;height:40px;border-radius:50%;background:#6D08BE;color:#FFFFFF;font-size:20px;font-weight:700;line-height:40px;text-align:center}
.help h3{margin:6px 0 4px;color:#011A6B;font-size:17px;line-height:1.35;font-weight:700}
.help p{margin:0;color:#463F5C}
.act{margin-top:44px}
.cta{display:inline-flex;align-items:center;min-height:48px;padding:12px 24px;border-radius:8px;background:#6D08BE;color:#FFFFFF;font-size:18px;font-weight:700;text-decoration:none;transition:background-color .15s ease}
.cta:hover{background:#56079A}
.cta:focus-visible{outline:2px solid #011A6B;outline-offset:3px}
footer{margin-top:56px;padding-top:16px;border-top:1px solid #E4DEEE;color:#5F5873;font-size:14px}
@media (max-width:639.98px){
  main{padding:32px 20px 28px}
  h1{font-size:30px}
  .sub{font-size:16px}
  .help{padding:24px 20px}
  .cta{display:flex;justify-content:center}
}
@media (prefers-reduced-motion:reduce){.cta{transition:none}}
`;

export function renderLakeB2B(content: PageContent, opts: { company: string; ctaUrl?: string | null; title?: string | null }): string {
  const company = esc(opts.company);
  const title = esc(opts.title || `${opts.company}: ${content.headline}`.slice(0, 120));
  const pains = content.pains.map((p) => `<li>${esc(p)}</li>`).join("");
  const steps = content.how_we_help
    .map((s, i) => `<li><span class="num" aria-hidden="true">${i + 1}</span><div><h3>${esc(s.title)}</h3><p>${esc(s.body)}</p></div></li>`)
    .join("");
  const proof = content.proof.length
    ? `<section class="proof"><h2>Proof</h2><ul>${content.proof.map((p) => `<li>${esc(p)}</li>`).join("")}</ul></section>`
    : "";
  const cta = opts.ctaUrl ? `<div class="act"><a class="cta" href="${esc(opts.ctaUrl)}" rel="noopener">${esc(content.cta_label)}</a></div>` : "";
  const sub = content.subhead ? `<p class="sub">${esc(content.subhead)}</p>` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<p class="top"><span class="tag">Lake B2B for ${company}</span></p>
<h1>${esc(content.headline)}</h1>
<hr class="rule">
${sub}
<section class="heard"><h2>What we heard</h2><ul>${pains}</ul></section>
<section class="help"><h2>How we help</h2><ol>${steps}</ol></section>
${proof}
${cta}
<footer>Prepared for ${company} by Lake B2B.</footer>
</main>
</body>
</html>
`;
}
