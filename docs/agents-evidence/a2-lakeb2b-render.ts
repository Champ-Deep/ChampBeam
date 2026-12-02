// Renders the two LakeB2B evidence fixtures to docs/agents-evidence/*.html (no network, no model).
// Run from worker/: npx tsx ../docs/agents-evidence/a2-lakeb2b-render.ts
import { writeFileSync } from "node:fs";
import { MOCK_JOB_REPLIES } from "../../worker/src/services/assistant";
import type { PageContent } from "../../worker/src/services/pageTemplates/championsGroup";
import { renderLakeB2B } from "../../worker/src/services/pageTemplates/lakeB2B";

const acme: PageContent = {
  headline: "See every Acme shipment, from dock to door",
  subhead: "One live view of where each order is, so late shipments are caught before customers call.",
  pains: [
    "Orders ship late and nobody can say why.",
    "Customers ask where their order is and your team has to chase three systems for the answer.",
    "Carrier updates arrive in different formats and different inboxes.",
  ],
  how_we_help: [
    { title: "Connect your carriers", body: "We bring tracking from each carrier into one feed, in one format." },
    { title: "Flag late orders early", body: "Each shipment shows its status, and a late one is marked the moment it slips." },
    { title: "Give customers a link", body: "Customers open one page to see where their order is, without a call to your team." },
  ],
  proof: ["Built from your own brief: one view of every shipment."],
  cta_label: "Book a 20 minute data review",
};
const out = (name: string, c: PageContent, company: string) =>
  writeFileSync(`../docs/agents-evidence/a2-lakeb2b-${name}.html`, renderLakeB2B(c, { company, ctaUrl: "https://www.lakeb2b.com/contact-us" }));
out("acme", acme, "Acme Logistics");
out("mock", MOCK_JOB_REPLIES.page_from_brief as PageContent, "Acme Logistics");
