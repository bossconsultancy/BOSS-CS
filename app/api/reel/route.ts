import OpenAI from "openai";
import { NextResponse } from "next/server";
import {
  HOOK_TYPES, SECTIONS, bracketEnglish, durationSeconds, mapScript, mockScript, noDashes, uid, wordsPerSecond,
  type ReelInput, type ReelScript, type Scene,
} from "@/lib/reel";

export const runtime = "nodejs";
export const maxDuration = 90;

/*
 * Reel Script Writer. One route, three jobs:
 *   mode "generate"     → a full script from the settings
 *   mode "revise"       → change the whole script, or one scene, from a plain-language request
 *   mode "video-prompt" → a detailed prompt for an AI video tool (Veo, Sora, Kling, Runway)
 */

const TAMIL_RULES = (style: string) => `
TAMIL LANGUAGE RULES (most important):
- Write every field in proper, correct, grammatical Tamil, in Unicode Tamil script.
- ${style === "spoken"
  ? "Use warm, natural spoken Tamil that any Tamil speaker understands, but keep it clean and correct: no Tanglish, no slang, no mixing English into sentences."
  : "Use proper written Tamil (எழுத்துத் தமிழ்): clear, respectful and well-formed, but with short sentences that sound natural when read aloud."}
- Do NOT write English words in Tamil letters (no கம்ப்யூட்டர், ஜாப், கோர்ஸ், ஃபியூச்சர்). Use the Tamil word instead (கணினி, வேலை, படிப்பு, எதிர்காலம்).
- If an English term is useful, write the Tamil word first and the English after it in round brackets: கணினி (Computer), தனிப்பட்ட ஆதரவுப் பணியாளர் (Personal Support Worker).
- Names that have no Tamil form (brands, course codes, certificates, apps) are written in English inside round brackets: (BOSS), (PSW), (Instagram).
- EVERY English word, without exception, must be inside round brackets. Never leave an English word outside brackets.
- Numbers may be written as digits.
- Hashtags are the only exception: they may be Tamil or English, without brackets and without the # sign.`;

const ENGLISH_RULES = `
LANGUAGE: write every field in clear, simple, spoken English.`;

function systemPrompt(input: ReelInput) {
  const secs = durationSeconds(input.duration);
  const words = Math.round(secs * wordsPerSecond(input.language));
  return `You are an expert short-video scriptwriter for Tamil audiences (Tamil Nadu, Sri Lanka and the Tamil diaspora, especially Canada). You write for Instagram Reels, YouTube Shorts, Facebook, TikTok, WhatsApp Status and YouTube.

The scripts are mostly for BOSS Consolidated Services (BOSS CS), a training and career services company. Use only facts given in the reference material. Never invent fees, dates, salaries, statistics, success numbers or promises. If a fact is needed but not given, write around it.

Craft rules:
- The hook is spoken in the first 3 seconds. No greetings or introductions before the hook.
- Write for the ear: short sentences, one idea per sentence, conversational rhythm.
- Change the visual every 3 to 6 seconds for short videos (pattern interrupts) and every 30 to 60 seconds for long videos.
- Open at least one curiosity loop early and close it later.
- The final spoken line asks viewers one simple, specific question to answer in the comments (for example which option they would pick, or their own experience), and the call to action invites them to comment, save or share.
- End with one clear call to action that suits the platform (follow, save, share, comment, call, message, link in bio).
- On-screen text is short (2 to 6 words), because many people watch without sound.
- Visual directions describe what the viewer sees: framing, action, setting. Vertical 9:16 unless the platform is YouTube video.
- B-roll is an empty string when none is needed.
- Section values: ${SECTIONS.join(", ")}. The first scene is "hook" and the last speaking scene is "cta".
- Target length: about ${secs} seconds, which is roughly ${words} spoken words in total across all scenes. Scene times are "M:SS" start times, starting at "0:00".
- Never use long dashes (— or –). Use a comma instead.
- Give 3 title / cover text options, a post caption (2 to 4 sentences), 8 to 15 hashtags, a background music suggestion, and short notes explaining the retention techniques used.
${input.language === "ta" ? TAMIL_RULES(input.tamilStyle) : ENGLISH_RULES}`;
}

const FORMAT_RULES: Record<string, string> = {
  talking: "Format: one presenter talking to camera, or a voice-over. Dialogue is what that one person says.",
  howto: "Format: a step-by-step how-to (for example cooking or a process). One scene per step, in order. Dialogue explains the step simply while it happens on screen, with one useful tip or a light funny line where it fits. On-screen text names the step or the key quantity.",
};

function userPrompt(input: ReelInput) {
  return `Write a complete video script.
${FORMAT_RULES[input.format] || FORMAT_RULES.talking}
- Scenes the person wants, in this order (follow them, after the hook; add a call to action scene at the end if missing): ${input.scenePlan.trim() ? "\n" + input.scenePlan.trim() : "none, plan the scenes yourself"}
- Topic: ${input.topic}
- Platform: ${input.platform}
- Target duration: ${input.duration}
- Tone: ${input.tone}
- Hook style: ${input.hookStyle === "auto" ? "choose the strongest" : input.hookStyle}
- Audience: ${input.audience || "general Tamil audience"}
- Key message: ${input.keyMessage || "not specified"}
- Reference video link (for context only, you cannot open it): ${input.videoUrl || "none"}
- Reference material:
${input.sourceText ? input.sourceText.slice(0, 12000) : "none"}
${input.imageDataUrl ? "\nA reference image is attached. Use what you see in it as source material." : ""}`;
}

const SCENE_SCHEMA = {
  type: "object",
  properties: {
    time: { type: "string", description: "Start time, M:SS" },
    section: { type: "string", enum: [...SECTIONS] },
    dialogue: { type: "string", description: "What the presenter or voice-over says" },
    onScreenText: { type: "string", description: "Short text overlay, 2 to 6 words, or empty" },
    visual: { type: "string", description: "What the viewer sees" },
    broll: { type: "string", description: "B-roll idea, or empty string" },
  },
  required: ["time", "section", "dialogue", "onScreenText", "visual", "broll"],
  additionalProperties: false,
};

const SCRIPT_SCHEMA = {
  type: "object",
  properties: {
    titles: { type: "array", items: { type: "string" } },
    hook: {
      type: "object",
      properties: { text: { type: "string" }, type: { type: "string", enum: [...HOOK_TYPES] } },
      required: ["text", "type"],
      additionalProperties: false,
    },
    scenes: { type: "array", items: SCENE_SCHEMA },
    cta: { type: "string" },
    caption: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
    music: { type: "string" },
    notes: { type: "string" },
  },
  required: ["titles", "hook", "scenes", "cta", "caption", "hashtags", "music", "notes"],
  additionalProperties: false,
};

type RawScript = Omit<ReelScript, "scenes"> & { scenes: Omit<Scene, "id">[] };

function finish(raw: RawScript, lang: string): ReelScript {
  const sc: ReelScript = {
    ...raw,
    titles: (raw.titles || []).filter(Boolean),
    scenes: (raw.scenes || []).map((s) => ({ ...s, id: uid(), broll: s.broll || "" })),
    hashtags: (raw.hashtags || []).map((h) => h.replace(/^#+/, "").replace(/\s+/g, "")).filter(Boolean),
  };
  const fix = (s: string) => {
    const t = noDashes(s || "");
    return lang === "ta" ? bracketEnglish(t) : t;
  };
  return mapScript(sc, fix);
}

function cleanInput(b: Record<string, unknown>): ReelInput {
  const s = (k: string, max = 500) => String(b?.[k] ?? "").slice(0, max);
  const img = s("imageDataUrl", 8_000_000);
  return {
    topic: s("topic"),
    platform: s("platform", 40) || "reels",
    duration: s("duration", 20) || "60s",
    tone: s("tone", 40) || "friendly",
    hookStyle: s("hookStyle", 40) || "auto",
    language: s("language", 4) === "en" ? "en" : "ta",
    tamilStyle: s("tamilStyle", 10) === "spoken" ? "spoken" : "formal",
    audience: s("audience"),
    keyMessage: s("keyMessage", 1000),
    sourceText: s("sourceText", 20000),
    videoUrl: s("videoUrl", 500),
    imageDataUrl: img.startsWith("data:image/") ? img : "",
    format: ["talking", "howto"].includes(s("format", 10)) ? s("format", 10) : "talking",
    scenePlan: s("scenePlan", 3000),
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

  if (mode === "generate" && input.topic.trim().length < 3 && input.sourceText.trim().length < 20) {
    return err("Type a topic (or paste some course information) first.");
  }

  if (!process.env.OPENAI_API_KEY) {
    if (process.env.MOCK_OPENAI === "1") {
      if (mode === "generate") return NextResponse.json({ script: finish(mockScript(), "ta") });
      if (mode === "video-prompt") return NextResponse.json({ prompt: "(mock mode) Vertical 9:16 video, warm natural light, a caring support worker helping an elderly man in a bright home..." });
      return err("Mock mode: changes need a real OpenAI key.");
    }
    return err("The OpenAI key is not set up yet. Ask your admin to add OPENAI_API_KEY in the hosting settings.", 500);
  }

  const client = new OpenAI();
  const model = process.env.OPENAI_TEXT_MODEL || "gpt-5.6";

  try {
    if (mode === "generate") {
      const text = userPrompt(input);
      const content = input.imageDataUrl
        ? [{ type: "text" as const, text }, { type: "image_url" as const, image_url: { url: input.imageDataUrl } }]
        : text;
      const completion = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt(input) },
          { role: "user", content },
        ],
        response_format: { type: "json_schema", json_schema: { name: "reel_script", strict: true, schema: SCRIPT_SCHEMA } },
      });
      const msg = completion.choices[0]?.message;
      if (!msg?.content) return err(msg?.refusal || "OpenAI returned an empty answer. Please try again.", 502);
      return NextResponse.json({ script: finish(JSON.parse(msg.content) as RawScript, input.language) });
    }

    if (mode === "revise") {
      const instruction = String(body.instruction || "").slice(0, 2000).trim();
      if (instruction.length < 2) return err("Say what you would like changed.");
      const script = body.script as ReelScript | undefined;
      if (!script || !Array.isArray(script.scenes)) return err("There is no script to change yet.");
      const sceneIndex = typeof body.sceneIndex === "number" ? body.sceneIndex : -1;
      const strip = (s: Scene) => ({ time: s.time, section: s.section, dialogue: s.dialogue, onScreenText: s.onScreenText, visual: s.visual, broll: s.broll });

      if (sceneIndex >= 0 && script.scenes[sceneIndex]) {
        const scene = script.scenes[sceneIndex];
        const completion = await client.chat.completions.create({
          model,
          messages: [
            { role: "system", content: `${systemPrompt(input)}\n\nYou are now editing ONE scene of an existing script. Change only what the person asks. Keep the same section unless asked. Keep the length close unless asked for shorter or longer.` },
            {
              role: "user",
              content: `Whole script for context:\n${JSON.stringify({ hook: script.hook, scenes: script.scenes.map(strip), cta: script.cta })}\n\nScene to change (number ${sceneIndex + 1}):\n${JSON.stringify(strip(scene))}\n\nWhat to change:\n${instruction}`,
            },
          ],
          response_format: { type: "json_schema", json_schema: { name: "reel_scene", strict: true, schema: SCENE_SCHEMA } },
        });
        const msg = completion.choices[0]?.message;
        if (!msg?.content) return err(msg?.refusal || "OpenAI returned an empty answer. Please try again.", 502);
        const raw = JSON.parse(msg.content) as Omit<Scene, "id">;
        const one = finish({ ...script, scenes: [raw] } as RawScript, input.language).scenes[0];
        return NextResponse.json({ scene: { ...one, id: scene.id } });
      }

      const completion = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: `${systemPrompt(input)}\n\nYou are now revising an existing script. Do exactly what the person asks and keep everything else as close to the original as possible.` },
          {
            role: "user",
            content: `Current script:\n${JSON.stringify({ ...script, scenes: script.scenes.map(strip) })}\n\nWhat to change:\n${instruction}`,
          },
        ],
        response_format: { type: "json_schema", json_schema: { name: "reel_script", strict: true, schema: SCRIPT_SCHEMA } },
      });
      const msg = completion.choices[0]?.message;
      if (!msg?.content) return err(msg?.refusal || "OpenAI returned an empty answer. Please try again.", 502);
      return NextResponse.json({ script: finish(JSON.parse(msg.content) as RawScript, input.language) });
    }

    if (mode === "video-prompt") {
      const script = body.script as ReelScript | undefined;
      if (!script) return err("Write a script first.");
      const vertical = input.platform !== "youtube";
      const completion = await client.chat.completions.create({
        model,
        messages: [
          {
            role: "system",
            content: `You are an expert prompt writer for AI video generators (Veo, Sora, Kling, Runway).
Turn the script into one rich, production-ready video generation prompt, in English (video tools work best in English), even when the script is in Tamil.
Describe it shot by shot with timings: subject and action, setting, camera framing and movement, lighting, colour and visual style, mood, pacing and transitions.
Aspect ratio ${vertical ? "9:16 vertical" : "16:9 horizontal"}. People are South Indian / Sri Lankan Tamil, in modern, bright settings. No on-screen text or logos generated by the video tool (they are added in editing).
Return only the prompt, no preamble, no quotes. Never use long dashes.`,
          },
          {
            role: "user",
            content: `Platform: ${input.platform}\nDuration: ${input.duration}\nTone: ${input.tone}\n\nScript:\n${JSON.stringify({ hook: script.hook.text, scenes: (script.scenes || []).map((s) => ({ time: s.time, say: s.dialogue, visual: s.visual, broll: s.broll })) })}`,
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
