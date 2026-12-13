import OpenAI from "openai";
import { NextResponse } from "next/server";
import {
  HOOK_TYPES, bracketEnglish, durationSeconds, mapScript, mockScript, noDashes, uid, wordsPerSecond,
  type ReelInput, type ReelQA, type ReelScript, type Scene,
} from "@/lib/reel";

export const runtime = "nodejs";
export const maxDuration = 180;

/*
 * Reel Script Writer, built on the "reels-scripting" method:
 *   1. (optional) analyse a reference Reel: transcript, hook, language patterns, structure, key insight
 *   2. write Hook (0 to 3s) + 2 points + CTA, 30 to 45 seconds, in the team's voice, from the source content
 *   3. QA loop: score out of 100 (source 30, voice 25, hook and structure 20, duration 15, caption/CTA 10),
 *      fix real violations and re-score, up to 3 passes, gate 95. Below the gate it is reported as a draft.
 *
 * Modes: "generate", "review" (run the QA loop again), "revise" (whole script or one scene), "video-prompt".
 */

const SECTIONS_USED = ["hook", "point", "cta"] as const;

const TAMIL_RULES = (style: string) => `
TAMIL (the team's own rules, they override nothing above but apply to every word you write):
- Write in correct Tamil, in Unicode Tamil script. ${style === "formal"
  ? "Proper written Tamil, but with short sentences that sound natural read aloud."
  : "Warm, natural spoken Tamil, the way a trusted Tamil creator talks to camera. Clean and correct: no Tanglish, no slang."}
- Talk to the viewer as நீங்கள். Use everyday Tamil words people actually say. Never coin rare or bookish Tamil words for trade, job or technical terms that Tamil people know by their English name.
- Every English word goes inside round brackets, without exception: (Drywall), (Framing), (Blueprint), (Ontario), (BOSS). Put a short common Tamil word before it only when one exists and people use it: தச்சுப் பயிற்சியாளர் (Carpentry Apprentice).
- Do not write English words in Tamil letters (no கோர்ஸ், ஜாப், கமெண்ட்).
- Numbers may be digits. Hashtags may be Tamil or English, without brackets and without the # sign.
- The hook never opens with நான் or நாங்கள் (the Tamil "I" / "we"). It starts with the question or the fact.`;

const ENGLISH_RULES = `
LANGUAGE: British English.`;

function systemPrompt(input: ReelInput, voice: string) {
  const secs = durationSeconds(input.duration);
  const words = Math.round(secs * wordsPerSecond(input.language));
  return `You write Instagram Reel scripts using the reels-scripting method. Follow these rules exactly. They are non-negotiable.

WHO YOU WRITE FOR (the voice file, match it):
${voice.trim() || "BOSS Consolidated Services (BOSS CS), a Canadian training, career and settlement services company for the Tamil community. Warm, trustworthy, practical."}

SOURCES:
- Use only facts from the source content and the voice file. Never invent facts, first-person experience, metrics, fees, dates, salaries, demand claims or promises.
- If a reference Reel is given, it is a format reference only. Never copy its facts or claim its performance.

HOOK (0 to 3 seconds):
- The hook ALWAYS starts with either a question or a shocking fact. Nothing else: no greeting, no "this", no "I".
- A question: specific and about the viewer, one they want answered (not a yes/no question with an obvious answer).
- A shocking fact: a surprising, concrete fact or number taken from the source content only. Never invent a fact or statistic. If the source has no surprising fact, use a question.${input.hookStyle === "question" ? "\n- Use a question for the main hook." : input.hookStyle === "shocking_fact" ? "\n- Use a shocking fact for the main hook (if the source has one)." : ""}
- It creates curiosity or a pattern interrupt within 3 seconds.
- If a reference analysis exists, mirror the reference hook's word count and structure.
- Also give "hookOptions": 3 OTHER strong hooks for the same script, different from the main hook and from each other, each one a question or a shocking fact, each one that could replace the first spoken line as it is. Mix both types where the source allows.

BODY:
- Short sentences. No long dashes (— or –). No semicolons.
- Use "you" conversationally, and "just" where it fits naturally ("you just ...").
- Never write three or more short staccato fragments in a row. Combine them into one flowing sentence.
- Never state the conclusion. Let the facts do the work.
- 2 key points maximum, never 3. Pick the 2 that matter most to the viewer. Do not list everything in the source.

CTA:
${input.commentReady && input.commentWord.trim() && input.commentGives.trim()
  ? `- The team has a working comment automation. Use the comment trigger "${input.commentWord.trim().toUpperCase()}" (single caps word, no quotes, no "below", no trailing punctuation) and promise exactly this: ${input.commentGives.trim()}.
- Form: "Comment ${input.commentWord.trim().toUpperCase()} and we'll send you [that thing]". Short. No padding.`
  : `- There is NO working comment automation. Do not use a comment trigger and promise no delivery. Use one relevant next action with no delivery promise (for example call, message, visit, follow). commentTrigger is "".`}

DURATION AND STRUCTURE:
- Target ${secs} seconds read aloud (the method's range is 30 to 45 seconds), about ${words} spoken words in total.
- Exactly 4 scenes in this order: section "hook" (0:00 to 0:03), "point", "point", "cta". Scene times are "M:SS" start times.
- Caption mirrors the script, formatted for Instagram (short lines). If the script changes, the caption changes with it.
- Visual notes: cuts, B-roll ideas and text overlays. Put per-scene visuals in each scene's visual, broll and onScreenText (2 to 6 words), and overall notes in "notes".
- Give 3 title / cover text options and 5 to 10 hashtags. "music" is an empty string.
${input.language === "ta" ? TAMIL_RULES(input.tamilStyle) : ENGLISH_RULES}`;
}

function sourceBlock(input: ReelInput) {
  return `Topic: ${input.topic || "(see source content)"}
Source content (repurpose this; the only source of facts):
${input.sourceText ? input.sourceText.slice(0, 12000) : "(none beyond the topic)"}
Reference Reel link: ${input.videoUrl || "none"}
Reference Reel transcript / description:
${input.refTranscript ? input.refTranscript.slice(0, 8000) : "none"}`;
}

const ANALYSIS_PROMPT = `If a reference Reel transcript or description is given, first write "referenceAnalysis" in English, in this shape:
## Hook
- Exact first words spoken
- Word count of the hook
- What makes it stop the scroll?
## Language patterns
- Average sentence length
- You/your vs I/me ratio
- Transitions between points
## Structure
- Total duration
- Section breakdown with timings
- What's the before/after moment?
- What's the CTA?
## One key insight
- The single most important technique to learn from this Reel
Say plainly that it is based on the supplied transcript, not on watching the video. If no reference is given, referenceAnalysis is "".
Then write the new script applying those patterns.`;

const SCENE_SCHEMA = {
  type: "object",
  properties: {
    time: { type: "string", description: "Start time, M:SS" },
    section: { type: "string", enum: [...SECTIONS_USED] },
    dialogue: { type: "string", description: "Exact words spoken" },
    onScreenText: { type: "string", description: "Text overlay, 2 to 6 words, or empty" },
    visual: { type: "string", description: "What the viewer sees, cuts" },
    broll: { type: "string", description: "B-roll idea, or empty string" },
  },
  required: ["time", "section", "dialogue", "onScreenText", "visual", "broll"],
  additionalProperties: false,
};

const SCRIPT_PROPS = {
  referenceAnalysis: { type: "string" },
  titles: { type: "array", items: { type: "string" } },
  hook: {
    type: "object",
    properties: { text: { type: "string" }, type: { type: "string", enum: [...HOOK_TYPES] } },
    required: ["text", "type"],
    additionalProperties: false,
  },
  hookOptions: {
    type: "array",
    description: "3 other hooks, each a question or a shocking fact",
    items: {
      type: "object",
      properties: { text: { type: "string" }, type: { type: "string", enum: [...HOOK_TYPES] } },
      required: ["text", "type"],
      additionalProperties: false,
    },
  },
  scenes: { type: "array", items: SCENE_SCHEMA },
  cta: { type: "string" },
  commentTrigger: { type: "string", description: "Single caps word, or empty" },
  caption: { type: "string" },
  hashtags: { type: "array", items: { type: "string" } },
  music: { type: "string" },
  notes: { type: "string", description: "Visual notes: cuts, B-roll, text overlays" },
};
const SCRIPT_REQ = Object.keys(SCRIPT_PROPS);
const SCRIPT_SCHEMA = { type: "object", properties: SCRIPT_PROPS, required: SCRIPT_REQ, additionalProperties: false };

const n = { type: "integer" };
const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    scores: {
      type: "object",
      properties: { source: n, voice: n, hook: n, duration: n, caption: n },
      required: ["source", "voice", "hook", "duration", "caption"],
      additionalProperties: false,
    },
    evidence: { type: "array", items: { type: "string" }, description: "One line of evidence per score, in English" },
    issues: { type: "array", items: { type: "string" }, description: "Real violations still to fix, in English. Empty when none." },
    script: SCRIPT_SCHEMA,
  },
  required: ["scores", "evidence", "issues", "script"],
  additionalProperties: false,
};

const REVIEW_RULES = `You are the QA reviewer for a Reel script written with the reels-scripting method. Score it honestly, with evidence:
- source accuracy, out of 30 (every fact is in the source content or voice file, nothing invented)
- voice, out of 25 (matches the voice file; for Tamil, natural correct Tamil and every English word in round brackets)
- hook and structure, out of 20 (hook starts with a question or a shocking fact, exactly hook + 2 points + CTA, no stated conclusion)
- spoken duration and clarity, out of 15 (fits the target when read aloud, short sentences, no semicolons, no long dashes)
- caption / CTA consistency, out of 10 (caption mirrors the script; comment trigger only when automation is confirmed)
Check these common violations: hook does not start with a question or a shocking fact, a "shocking fact" that is not in the source, hookOptions not 3 distinct question / shocking-fact hooks, opens with "I" (or நான் / நாங்கள்), three or more staccato fragments in a row, states the conclusion, multi-word or stylised comment trigger, over the target duration when read aloud, 3 points instead of 2, caption does not mirror the script.
Then return the script with every real violation fixed (keep what already works, change nothing for the sake of it). Do not inflate scores. "issues" lists only what is still wrong after your fixes. Keep "referenceAnalysis" as it is.`;

type RawScript = Omit<ReelScript, "scenes"> & { scenes: Omit<Scene, "id">[] };

function finish(raw: RawScript, lang: string, keepIds?: Scene[]): ReelScript {
  const sc: ReelScript = {
    ...raw,
    titles: (raw.titles || []).filter(Boolean),
    hookOptions: (raw.hookOptions || []).filter((h) => h && h.text).slice(0, 3),
    scenes: (raw.scenes || []).map((s, i) => ({ ...s, id: keepIds?.[i]?.id || uid(), broll: s.broll || "" })),
    hashtags: (raw.hashtags || []).map((h) => h.replace(/^#+/, "").replace(/\s+/g, "")).filter(Boolean),
    music: raw.music || "",
    commentTrigger: (raw.commentTrigger || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase(),
    referenceAnalysis: noDashes(raw.referenceAnalysis || ""),
  };
  const fix = (s: string) => {
    const t = noDashes(s || "").replace(/;(?=\s|$)/g, ".");
    return lang === "ta" ? bracketEnglish(t) : t;
  };
  return mapScript(sc, fix);
}

function cleanInput(b: Record<string, unknown>): ReelInput {
  const s = (k: string, max = 500) => String(b?.[k] ?? "").slice(0, max);
  const img = s("imageDataUrl", 8_000_000);
  return {
    topic: s("topic"),
    platform: "reels",
    duration: s("duration", 20) === "30s" ? "30s" : "45s",
    tone: "",
    hookStyle: s("hookStyle", 40) || "auto",
    language: s("language", 4) === "en" ? "en" : "ta",
    tamilStyle: s("tamilStyle", 10) === "formal" ? "formal" : "spoken",
    audience: "",
    keyMessage: "",
    sourceText: s("sourceText", 20000),
    videoUrl: s("videoUrl", 500),
    imageDataUrl: img.startsWith("data:image/") ? img : "",
    format: "talking",
    scenePlan: "",
    refTranscript: s("refTranscript", 10000),
    commentWord: s("commentWord", 30),
    commentGives: s("commentGives", 300),
    commentReady: b?.commentReady === true,
  };
}

const err = (error: string, status = 400) => NextResponse.json({ error }, { status });

const strip = (s: Scene) => ({ time: s.time, section: s.section, dialogue: s.dialogue, onScreenText: s.onScreenText, visual: s.visual, broll: s.broll });
const forModel = (sc: ReelScript) => ({
  referenceAnalysis: sc.referenceAnalysis || "", titles: sc.titles, hook: sc.hook, hookOptions: sc.hookOptions || [], scenes: sc.scenes.map(strip), cta: sc.cta,
  commentTrigger: sc.commentTrigger || "", caption: sc.caption, hashtags: sc.hashtags, music: sc.music || "", notes: sc.notes,
});

export async function POST(req: Request) {
  const started = Date.now();
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return err("Could not read the request.");
  }
  const mode = String(body.mode || "generate");
  const input = cleanInput((body.input as Record<string, unknown>) || {});
  const voice = String(body.voice || "").slice(0, 6000);

  if (mode === "generate" && input.topic.trim().length < 3 && input.sourceText.trim().length < 20) {
    return err("Type a topic (or paste the source content) first.");
  }

  if (!process.env.OPENAI_API_KEY) {
    if (process.env.MOCK_OPENAI === "1" && mode === "generate") return NextResponse.json({ script: finish(mockScript() as RawScript, "ta") });
    if (process.env.MOCK_OPENAI === "1") return err("Mock mode: this needs a real OpenAI key.");
    return err("The OpenAI key is not set up yet. Ask your admin to add OPENAI_API_KEY in the hosting settings.", 500);
  }

  const client = new OpenAI();
  const model = process.env.OPENAI_TEXT_MODEL || "gpt-5.6";
  const sys = systemPrompt(input, voice);

  async function json<T>(name: string, schema: Record<string, unknown>, messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[]): Promise<T> {
    const completion = await client.chat.completions.create({
      model,
      messages,
      response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
    });
    const msg = completion.choices[0]?.message;
    if (!msg?.content) throw new Error(msg?.refusal || "OpenAI returned an empty answer. Please try again.");
    return JSON.parse(msg.content) as T;
  }

  /** The QA loop: score, fix, re-score, up to 3 passes, gate 95. Stops early to stay inside the time limit. */
  async function qaLoop(script: ReelScript): Promise<ReelScript> {
    let current = script;
    let qa: ReelQA | undefined;
    for (let pass = 1; pass <= 3; pass++) {
      if (pass > 1 && Date.now() - started > 100_000) break;
      const r = await json<{ scores: Omit<ReelQA, "total" | "passes" | "issues">; evidence: string[]; issues: string[]; script: RawScript }>(
        "reel_review",
        REVIEW_SCHEMA,
        [
          { role: "system", content: `${sys}\n\n${REVIEW_RULES}` },
          { role: "user", content: `${sourceBlock(input)}\n\nScript to review:\n${JSON.stringify(forModel(current))}` },
        ],
      );
      const sc = r.scores;
      const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v || 0)));
      const scores = { source: clamp(sc.source, 30), voice: clamp(sc.voice, 25), hook: clamp(sc.hook, 20), duration: clamp(sc.duration, 15), caption: clamp(sc.caption, 10) };
      const total = scores.source + scores.voice + scores.hook + scores.duration + scores.caption;
      current = finish({ ...r.script, referenceAnalysis: current.referenceAnalysis || r.script.referenceAnalysis } as RawScript, input.language, current.scenes);
      qa = { ...scores, total, passes: pass, issues: (r.issues || []).map(noDashes) };
      if (total >= 95 && !qa.issues.length) break;
    }
    return { ...current, qa };
  }

  try {
    if (mode === "generate") {
      const text = `${sourceBlock(input)}\n\n${ANALYSIS_PROMPT}`;
      const content = input.imageDataUrl
        ? [{ type: "text" as const, text }, { type: "image_url" as const, image_url: { url: input.imageDataUrl } }]
        : text;
      const raw = await json<RawScript>("reel_script", SCRIPT_SCHEMA, [
        { role: "system", content: sys },
        { role: "user", content },
      ]);
      const script = await qaLoop(finish(raw, input.language));
      return NextResponse.json({ script });
    }

    if (mode === "review") {
      const script = body.script as ReelScript | undefined;
      if (!script || !Array.isArray(script.scenes)) return err("There is no script to check yet.");
      return NextResponse.json({ script: await qaLoop(script) });
    }

    if (mode === "revise") {
      const instruction = String(body.instruction || "").slice(0, 2000).trim();
      if (instruction.length < 2) return err("Say what you would like changed.");
      const script = body.script as ReelScript | undefined;
      if (!script || !Array.isArray(script.scenes)) return err("There is no script to change yet.");
      const sceneIndex = typeof body.sceneIndex === "number" ? body.sceneIndex : -1;

      if (sceneIndex >= 0 && script.scenes[sceneIndex]) {
        const scene = script.scenes[sceneIndex];
        const raw = await json<Omit<Scene, "id">>("reel_scene", SCENE_SCHEMA, [
          { role: "system", content: `${sys}\n\nYou are editing ONE scene of an existing script. Change only what the person asks, and keep every rule above.` },
          { role: "user", content: `${sourceBlock(input)}\n\nWhole script for context:\n${JSON.stringify(forModel(script))}\n\nScene ${sceneIndex + 1} to change:\n${JSON.stringify(strip(scene))}\n\nWhat to change:\n${instruction}` },
        ]);
        const one = finish({ ...script, scenes: [raw] } as RawScript, input.language).scenes[0];
        return NextResponse.json({ scene: { ...one, id: scene.id } });
      }

      const raw = await json<RawScript>("reel_script", SCRIPT_SCHEMA, [
        { role: "system", content: `${sys}\n\nYou are revising an existing script. Do exactly what the person asks, keep every rule above, and update the caption so it still mirrors the script. Keep "referenceAnalysis" as it is.` },
        { role: "user", content: `${sourceBlock(input)}\n\nCurrent script:\n${JSON.stringify(forModel(script))}\n\nWhat to change:\n${instruction}` },
      ]);
      const out = finish(raw, input.language, script.scenes);
      return NextResponse.json({ script: { ...out, qa: undefined } });
    }

    if (mode === "video-prompt") {
      const script = body.script as ReelScript | undefined;
      if (!script) return err("Write a script first.");
      const completion = await client.chat.completions.create({
        model,
        messages: [
          {
            role: "system",
            content: `You are an expert prompt writer for AI video generators (Veo, Sora, Kling, Runway).
Turn the script into one rich, production-ready video generation prompt, in English (video tools work best in English), even when the script is in Tamil.
Describe it shot by shot with timings: subject and action, setting, camera framing and movement, lighting, colour and visual style, mood, pacing and transitions.
Aspect ratio 9:16 vertical. People are South Indian / Sri Lankan Tamil, in modern, bright settings. No on-screen text or logos generated by the video tool (they are added in editing).
Return only the prompt, no preamble, no quotes. Never use long dashes.`,
          },
          {
            role: "user",
            content: `Duration: ${input.duration}\n\nScript:\n${JSON.stringify({ hook: script.hook.text, scenes: (script.scenes || []).map((s) => ({ time: s.time, say: s.dialogue, visual: s.visual, broll: s.broll })), notes: script.notes })}`,
          },
        ],
      });
      const out = String(completion.choices[0]?.message?.content || "").trim();
      if (!out) return err("OpenAI returned no prompt. Please try again.", 502);
      return NextResponse.json({ prompt: noDashes(out) });
    }

    return err("Unknown request.");
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return err(`OpenAI error: ${message}`, 502);
  }
}
