import OpenAI from "openai";
import { NextResponse } from "next/server";
import { CTAS, DEPARTMENTS, durationRange, familyLabel, HOOK_FAMILIES, mockScript, noDashes, type Hook, type ReelInput, type ReelScript } from "@/lib/reel";
import { BOSS_REEL_SKILL } from "@/lib/reelSkill";

export const runtime = "nodejs";
export const maxDuration = 180;

/*
 * Reel Script Writer, built on the BOSS Reel Scriptwriter skill (lib/reelSkill.ts).
 *   1. Research: OpenAI web search fills in background on the topic when the facts given are thin.
 *      Researched facts are general context only. BOSS-specific offer details (duration, fees, dates,
 *      placements, funding) come only from what the team typed, otherwise they become "confirm" notes.
 *   2. Write: one continuous spoken script, plus 3 other hook options and notes to confirm.
 *   3. Quality gate: a second pass reads it aloud against the skill's final checklist and sentence-link test.
 * Modes: "generate", "revise" (whole script, or one paragraph), "hooks" (3 new hook options).
 */

const APP_RULES = `
APP OUTPUT RULES (this app's format; they come on top of the skill above):
- Answer as JSON in the given schema. Write spoken text in Unicode Tamil (or English when asked). Never Bamini.
- "title": a concise title, outside the spoken script.
- "paragraphs": the complete continuous spoken script, in clean paragraphs (one beat or breath group each), no labels, no stage directions, no headings, no visual directions, no on-screen text, no B-roll. The first paragraph starts with the hook as the actual first spoken line.
- "hook": the hook you used (its exact text, which must equal the start of the first paragraph) and its family.
- "hookOptions": always exactly 3 OTHER strong hooks from different families, each one a complete first line that could replace the hook as it is, connected to the same offer, with a payoff in the script.
- "verifyNotes": short notes, in English, of facts the team must confirm before posting, and any [confirm ...] items. Empty when nothing needs confirming. Never put these inside the spoken script.
- Never use long dashes (— or –).`;

function brief(input: ReelInput, research: string) {
  const dept = DEPARTMENTS.find((d) => d.value === input.department)?.label || input.department;
  const [a, b] = durationRange(input.duration);
  const cta = CTAS.find((c) => c.value === input.cta)?.label || "Send a message";
  const lang = input.language === "en"
    ? "Clear Canadian English, same conversational structure."
    : `Natural Sri Lankan Tamil. Register: ${input.register === "conversational" ? "conversational (அனுப்புங்கோ, இருக்கு, உங்கட where natural)" : "polished but natural (அனுப்புங்கள், இருக்கிறது)"}. Keep one register throughout.`;
  return `REQUEST
- Department: ${dept}
- Topic / what to promote: ${input.topic || "(see facts)"}
- Audience: ${input.audience || "default BOSS audience (see the skill)"}
- Language: ${lang}
- Length: about ${a} to ${b} seconds spoken
- Hook: ${input.hookFamily && input.hookFamily !== "auto" ? `use the ${familyLabel(input.hookFamily)} family for the main hook` : "write five different hook candidates silently and pick the strongest"}
- Primary CTA: ${cta}${input.cta === "share" ? " (awareness / share campaign)" : ""}
- Contact detail to use if useful: ${input.contact.trim() || "none supplied, do not invent one"}

CONFIRMED FACTS FROM THE BOSS TEAM (the only source for BOSS's own offer: duration, format, fees, dates, practicum, funding, placements, contact):
${input.sourceText.trim() ? input.sourceText.slice(0, 15000) : "(none supplied beyond the topic)"}
${research ? `
BACKGROUND RESEARCH (from a web search, general context only):
${research}

How to use the research: use it to understand the field, the audience's real questions and doubts, and general facts about the industry or process in Canada / Ontario. Do not present researched facts as BOSS's own offer. Never take course duration, fees, dates, practicum, placements, funding or outcomes for BOSS from the research. If such a detail matters and the team did not confirm it, keep the script conditional or leave it out, and add a verifyNotes item.` : ""}`;
}

const HOOK_SCHEMA = {
  type: "object",
  properties: { text: { type: "string" }, family: { type: "string", enum: HOOK_FAMILIES.filter((h) => h.value !== "auto").map((h) => h.value) } },
  required: ["text", "family"],
  additionalProperties: false,
};

const SCRIPT_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    hook: HOOK_SCHEMA,
    hookOptions: { type: "array", items: HOOK_SCHEMA },
    paragraphs: { type: "array", items: { type: "string" } },
    verifyNotes: { type: "array", items: { type: "string" } },
  },
  required: ["title", "hook", "hookOptions", "paragraphs", "verifyNotes"],
  additionalProperties: false,
};

const REVIEW = `QUALITY GATE PASS. You are given a draft script. Silently read the entire script aloud as a presenter would and apply the skill's sentence-link test and its mandatory final quality gate (section 14) to every sentence, plus every accuracy rule in section 8. Fix whatever fails: broken links between sentences, brochure-style lists, stiff or literal Tamil, repeated transition words, a hook that does not connect to the offer, unsupported claims, a CTA that is not one realistic action, length outside the requested range. Keep what already works and every confirmed fact. Make sure the hook text equals the start of the first paragraph, there are exactly 3 distinct hookOptions, and verifyNotes lists every fact that still needs confirming. Return the finished script in the same JSON schema.`;

function clean(sc: ReelScript): ReelScript {
  const c = (s: string) => noDashes(s || "").trim();
  const paragraphs = (sc.paragraphs || []).map(c).filter(Boolean);
  let hook = { text: c(sc.hook?.text || ""), family: sc.hook?.family || "" };
  if (!hook.text && paragraphs[0]) hook = { text: paragraphs[0].split(/(?<=[?.!])\s/)[0], family: hook.family };
  return {
    title: c(sc.title),
    hook,
    hookOptions: (sc.hookOptions || []).map((h) => ({ text: c(h.text), family: h.family })).filter((h) => h.text).slice(0, 3),
    paragraphs,
    verifyNotes: (sc.verifyNotes || []).map(c).filter(Boolean),
  };
}

function cleanInput(b: Record<string, unknown>): ReelInput {
  const s = (k: string, max = 500) => String(b?.[k] ?? "").slice(0, max);
  const pick = (k: string, ok: string[], d: string) => (ok.includes(s(k, 40)) ? s(k, 40) : d);
  return {
    topic: s("topic", 1000),
    department: pick("department", DEPARTMENTS.map((d) => d.value), "education"),
    sourceText: s("sourceText", 20000),
    audience: s("audience"),
    duration: pick("duration", ["short", "standard", "long"], "standard"),
    language: s("language", 4) === "en" ? "en" : "ta",
    register: s("register", 20) === "conversational" ? "conversational" : "polished",
    cta: pick("cta", CTAS.map((c) => c.value), "message"),
    contact: s("contact", 200),
    hookFamily: pick("hookFamily", HOOK_FAMILIES.map((h) => h.value), "auto"),
  };
}

const err = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return err("Could not read the request.");
  }
  const mode = String(body.mode || "generate");
  const input = cleanInput((body.input as Record<string, unknown>) || {});
  const research = String(body.research || "").slice(0, 8000);

  if (mode === "generate" && input.topic.trim().length < 3 && input.sourceText.trim().length < 20) {
    return err("Type what the Reel is about first.");
  }

  if (!process.env.OPENAI_API_KEY) {
    if (process.env.MOCK_OPENAI === "1" && mode === "generate") return NextResponse.json({ script: mockScript(), research: "", sources: [] });
    if (process.env.MOCK_OPENAI === "1") return err("Mock mode: this needs a real OpenAI key.");
    return err("The OpenAI key is not set up yet. Ask your admin to add OPENAI_API_KEY in the hosting settings.", 500);
  }

  const client = new OpenAI();
  // Cost control: the script writer and its research can use their own (cheaper) models.
  // OPENAI_REEL_MODEL writes the scripts, OPENAI_RESEARCH_MODEL does the web research. Both fall back to OPENAI_TEXT_MODEL.
  const model = process.env.OPENAI_REEL_MODEL || process.env.OPENAI_TEXT_MODEL || "gpt-5.6";
  const researchModel = process.env.OPENAI_RESEARCH_MODEL || model;
  const system = `${BOSS_REEL_SKILL}\n\n${APP_RULES}`;

  async function json<T>(name: string, schema: Record<string, unknown>, user: string, extraSystem = ""): Promise<T> {
    const completion = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: extraSystem ? `${system}\n\n${extraSystem}` : system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
    });
    const msg = completion.choices[0]?.message;
    if (!msg?.content) throw new Error(msg?.refusal || "OpenAI returned an empty answer. Please try again.");
    return JSON.parse(msg.content) as T;
  }

  /** Web research on the topic, with sources. Failure is not fatal: the script is written without it. */
  async function doResearch(): Promise<{ text: string; sources: { title: string; url: string }[] }> {
    const dept = DEPARTMENTS.find((d) => d.value === input.department)?.label || "";
    const r = await client.responses.create({
      model: researchModel,
      // each web search is billed (about $0.01), so keep it to a few searches with a small context
      tools: [{ type: "web_search", search_context_size: "low" }],
      max_tool_calls: 2,
      input: `Research this topic for a short Instagram Reel by BOSS Consultancy Services, a Toronto-area company serving Tamil-speaking people in Canada (${dept} department).

Topic: ${input.topic}
What the team already gave:
${input.sourceText.slice(0, 3000) || "(nothing)"}

Search current, trustworthy Canadian (Ontario first) sources: government sites, regulators, colleges, official program pages. In plain English bullet points, give:
1. What this is, in simple words, and who it is for.
2. The real questions, doubts and everyday situations of people considering it.
3. Useful general facts (requirements, how the process or work actually goes, typical workplaces or outcomes), each with its source. Note anything regulated (licences, registration, title differences such as assistant vs technician).
4. Things that must NOT be claimed without confirmation.
Do not invent anything. Keep it under 350 words.`,
    });
    const text = noDashes((r.output_text || "").trim());
    const sources: { title: string; url: string }[] = [];
    for (const item of r.output || []) {
      if (item.type !== "message") continue;
      for (const part of item.content || []) {
        if (part.type !== "output_text") continue;
        for (const a of part.annotations || []) {
          if (a.type === "url_citation" && !sources.some((s) => s.url === a.url)) sources.push({ title: a.title || a.url, url: a.url });
        }
      }
    }
    return { text, sources: sources.slice(0, 8) };
  }

  try {
    if (mode === "generate") {
      let found = { text: research, sources: (body.sources as { title: string; url: string }[]) || [] };
      let researchNote = "";
      const thin = input.sourceText.trim().length < 400;
      if (!found.text && (body.doResearch === true || (body.doResearch !== false && thin))) {
        try {
          found = await doResearch();
        } catch (e) {
          researchNote = `Online research did not work this time (${e instanceof Error ? e.message : "unknown error"}), so the script uses only what you typed.`;
          found = { text: "", sources: [] };
        }
      }
      const b = brief(input, found.text);
      const draft = clean(await json<ReelScript>("reel_script", SCRIPT_SCHEMA, `${b}\n\nWrite the script.`));
      if (body.qualityPass === false) return NextResponse.json({ script: draft, research: found.text, sources: found.sources, note: researchNote });
      const final = clean(await json<ReelScript>("reel_script", SCRIPT_SCHEMA, `${b}\n\nDRAFT:\n${JSON.stringify(draft)}`, REVIEW));
      return NextResponse.json({ script: final.paragraphs.length ? final : draft, research: found.text, sources: found.sources, note: researchNote });
    }

    if (mode === "revise") {
      const instruction = String(body.instruction || "").slice(0, 2000).trim();
      if (instruction.length < 2) return err("Say what you would like changed.");
      const script = body.script as ReelScript | undefined;
      if (!script || !Array.isArray(script.paragraphs)) return err("There is no script to change yet.");
      const index = typeof body.paragraph === "number" ? body.paragraph : -1;
      const b = brief(input, research);
      if (index >= 0 && script.paragraphs[index] !== undefined) {
        const r = await json<{ paragraph: string }>(
          "reel_paragraph",
          { type: "object", properties: { paragraph: { type: "string" } }, required: ["paragraph"], additionalProperties: false },
          `${b}\n\nWHOLE SCRIPT:\n${JSON.stringify(script.paragraphs)}\n\nPARAGRAPH ${index + 1} TO CHANGE:\n${script.paragraphs[index]}\n\nWHAT TO CHANGE:\n${instruction}`,
          "You are revising ONE paragraph of the script. Return only that paragraph, changed as asked, still linked to the paragraph before and after it. Follow every rule of the skill.",
        );
        return NextResponse.json({ paragraph: noDashes(r.paragraph).trim() });
      }
      const out = clean(await json<ReelScript>(
        "reel_script",
        SCRIPT_SCHEMA,
        `${b}\n\nCURRENT SCRIPT:\n${JSON.stringify(script)}\n\nWHAT TO CHANGE:\n${instruction}`,
        "You are revising the script. Keep all confirmed facts and lines the team approved unless asked to remove them, and fix the flow of the whole script, not just single words. Then apply the final quality gate silently.",
      ));
      return NextResponse.json({ script: out });
    }

    if (mode === "hooks") {
      const script = body.script as ReelScript | undefined;
      if (!script) return err("Write a script first.");
      const r = await json<{ hookOptions: Hook[] }>(
        "reel_hooks",
        { type: "object", properties: { hookOptions: { type: "array", items: HOOK_SCHEMA } }, required: ["hookOptions"], additionalProperties: false },
        `${brief(input, research)}\n\nCURRENT SCRIPT:\n${JSON.stringify(script.paragraphs)}\n\nHOOKS ALREADY SEEN (do not repeat them):\n${[script.hook, ...(script.hookOptions || [])].map((h) => h.text).join("\n")}`,
        "Write exactly 3 NEW hook options for this script, from different hook families, each a complete first spoken line that connects to the offer and has a payoff in the script.",
      );
      return NextResponse.json({ hookOptions: (r.hookOptions || []).slice(0, 3).map((h) => ({ text: noDashes(h.text).trim(), family: h.family })) });
    }

    return err("Unknown request.");
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return err(`OpenAI error: ${message}`, 502);
  }
}
