/**
 * Reel Script Writer: types, options, idea templates and the Tamil helpers.
 * Shared by the page (components/ReelWriter.tsx) and the API route (app/api/reel/route.ts).
 */

import { baminiToTamil, tamilToBamini } from "./bamini";

export type Lang = "ta" | "en";
export type TamilStyle = "formal" | "spoken";

export interface ReelInput {
  topic: string;
  platform: string;
  duration: string;
  tone: string;
  hookStyle: string;
  language: Lang;
  tamilStyle: TamilStyle;
  audience: string;
  keyMessage: string;
  sourceText: string;
  videoUrl: string;
  imageDataUrl: string;
  /** talking | howto */
  format: string;
  /** Scenes the person wants, one per line, in order. */
  scenePlan: string;
  /** Transcript or description of a reference Reel to reverse-engineer. */
  refTranscript: string;
  /** Single CAPS comment word, the thing that gets sent, and whether the automation really works. */
  commentWord: string;
  commentGives: string;
  commentReady: boolean;
}

/** QA gate from the reels-scripting method: source 30, voice 25, hook and structure 20, duration 15, caption/CTA 10. */
export interface ReelQA {
  source: number;
  voice: number;
  hook: number;
  duration: number;
  caption: number;
  total: number;
  passes: number;
  issues: string[];
}

export const SECTIONS = ["hook", "intro", "point", "story", "proof", "offer", "cta", "outro"] as const;
export type SectionKind = (typeof SECTIONS)[number];

export const HOOK_TYPES = ["question", "shocking_fact"] as const;

export interface Scene {
  id: string;
  time: string;
  section: SectionKind;
  dialogue: string;
  onScreenText: string;
  visual: string;
  broll: string;
}

export interface ReelScript {
  titles: string[];
  hook: { text: string; type: string };
  /** 3 other strong hooks to swap in. */
  hookOptions?: { text: string; type: string }[];
  scenes: Scene[];
  cta: string;
  caption: string;
  hashtags: string[];
  music: string;
  notes: string;
  /** Analysis of the reference Reel (hook, word count, structure, key insight), in English for the team. */
  referenceAnalysis?: string;
  /** Single CAPS word, or "" when no working comment automation. */
  commentTrigger?: string;
  qa?: ReelQA;
}

export interface ReelDoc {
  id: string;
  name: string;
  updatedAt: number;
  input: ReelInput;
  script: ReelScript | null;
  videoPrompt: string;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const DEFAULT_INPUT: ReelInput = {
  topic: "",
  platform: "reels",
  duration: "45s",
  tone: "friendly",
  hookStyle: "auto",
  language: "ta",
  tamilStyle: "spoken",
  audience: "",
  keyMessage: "",
  sourceText: "",
  videoUrl: "",
  imageDataUrl: "",
  format: "talking",
  scenePlan: "",
  refTranscript: "",
  commentWord: "",
  commentGives: "",
  commentReady: false,
};

export function blankDoc(): ReelDoc {
  return { id: uid(), name: "Untitled reel script", updatedAt: Date.now(), input: { ...DEFAULT_INPUT }, script: null, videoPrompt: "" };
}

type Opt = { value: string; label: string; ta: string };

export const PLATFORMS: Opt[] = [
  { value: "reels", label: "Instagram Reels", ta: "இன்ஸ்டாகிராம் (Reels)" },
  { value: "shorts", label: "YouTube Shorts", ta: "யூடியூப் (Shorts)" },
  { value: "facebook", label: "Facebook Reels", ta: "ஃபேஸ்புக் (Reels)" },
  { value: "tiktok", label: "TikTok", ta: "(TikTok)" },
  { value: "whatsapp", label: "WhatsApp Status", ta: "வாட்ஸ்அப் நிலை (Status)" },
  { value: "youtube", label: "YouTube video", ta: "யூடியூப் காணொளி (Video)" },
];

export const FORMATS: Opt[] = [
  { value: "talking", label: "Talking / voice-over", ta: "நேரடிப் பேச்சு / பின்னணிக் குரல்" },
  { value: "howto", label: "How-to / cooking", ta: "செய்முறை விளக்கம் (How-to)" },
];

export const DURATIONS: Opt[] = [
  { value: "30s", label: "30s", ta: "30 விநாடி" },
  { value: "45s", label: "45s", ta: "45 விநாடி" },
];

export const TONES: Opt[] = [
  { value: "friendly", label: "Friendly", ta: "நட்பான" },
  { value: "educational", label: "Educational", ta: "கற்பிக்கும்" },
  { value: "motivational", label: "Motivational", ta: "ஊக்கமூட்டும்" },
  { value: "emotional", label: "Emotional story", ta: "உணர்ச்சிமிகு கதை" },
  { value: "promotional", label: "Promotional", ta: "விளம்பர" },
  { value: "humorous", label: "Light humour", ta: "நகைச்சுவை" },
];

export const HOOK_STYLES: Opt[] = [
  { value: "auto", label: "Let AI pick", ta: "" },
  { value: "question", label: "Question", ta: "" },
  { value: "shocking_fact", label: "Shocking fact", ta: "" },
];

export const SECTION_LABELS: Record<SectionKind, { ta: string; en: string; tone: string }> = {
  hook: { ta: "ஈர்ப்பு", en: "Hook", tone: "pink" },
  intro: { ta: "அறிமுகம்", en: "Intro", tone: "blue" },
  point: { ta: "முக்கியக் கருத்து", en: "Point", tone: "plain" },
  story: { ta: "கதை", en: "Story", tone: "purple" },
  proof: { ta: "சான்று", en: "Proof", tone: "green" },
  offer: { ta: "சலுகை", en: "Offer", tone: "yellow" },
  cta: { ta: "அழைப்பு", en: "CTA", tone: "yellow" },
  outro: { ta: "நிறைவு", en: "Outro", tone: "plain" },
};

export const HOOK_LABELS: Record<string, string> = {
  shocking_fact: "Shocking fact",
  changed_forever: "This changed… forever",
  negative_flip: "Negative flip",
  capability: "Capability statement",
  fact: "Fact",
  name_drop: "Name drop",
  question: "கேள்வி (Question)",
  shocking_stat: "வியப்பூட்டும் உண்மை (Surprising fact)",
  story: "கதை (Story)",
  pain_point: "சிக்கல் (Pain point)",
  bold_claim: "துணிச்சலான கூற்று (Bold claim)",
  myth_buster: "தவறான நம்பிக்கை (Myth buster)",
};

/** Seconds for each duration choice. */
export function durationSeconds(d: string): number {
  return { "15s": 15, "30s": 30, "45s": 45, "60s": 60, "90s": 90, "3min": 180, "5min": 300 }[d] ?? 60;
}

/** Spoken pace: Tamil words are long, so fewer words per second than English. */
export function wordsPerSecond(lang: Lang) {
  return lang === "ta" ? 1.6 : 2.4;
}

export function countWords(s: string): number {
  return (s || "").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function speakSeconds(s: string, lang: Lang): number {
  return Math.round(countWords(s) / wordsPerSecond(lang));
}

/** "0:05" or "1:20" → seconds; returns null if it does not parse. */
export function parseTime(t: string): number | null {
  const m = /^(\d+):(\d{1,2})/.exec((t || "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export function fmtTime(s: number): string {
  return `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;
}

/** Recompute every scene's start time from how long its dialogue takes to say. */
export function retime(scenes: Scene[], lang: Lang): Scene[] {
  let t = 0;
  return scenes.map((s) => {
    const out = { ...s, time: fmtTime(t) };
    t += Math.max(2, speakSeconds(s.dialogue, lang));
    return out;
  });
}

/* ---------------- Tamil: English words always in brackets ---------------- */

const LATIN = /[A-Za-z]/;
const WORDCHAR = /[A-Za-z0-9_@#/:.]/;
const RUN = /^[A-Za-z][A-Za-z0-9'’&.\/+\-]*(?:[ ]+(?=[A-Za-z0-9])[A-Za-z0-9][A-Za-z0-9'’&.\/+\-]*)*/;

/** Every run of English text that is not inside ( ) or [ ], ignoring #hashtags. */
export function unbracketed(s: string): string[] {
  const found: string[] = [];
  walk(s, (w) => {
    found.push(w);
    return w;
  });
  return found;
}

/** Wraps every English run that is outside brackets: "BOSS course" → "(BOSS course)". */
export function bracketEnglish(s: string): string {
  return walk(s, (w) => `(${w})`);
}

function walk(s: string, wrap: (w: string) => string): string {
  if (!s) return s;
  let out = "";
  let depth = 0;
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "(" || ch === "[") {
      depth++;
      out += ch;
      i++;
      continue;
    }
    if (ch === ")" || ch === "]") {
      depth = Math.max(0, depth - 1);
      out += ch;
      i++;
      continue;
    }
    const prev = s[i - 1] || "";
    if (depth === 0 && LATIN.test(ch) && !WORDCHAR.test(prev)) {
      const m = RUN.exec(s.slice(i));
      let w = m ? m[0] : ch;
      // web addresses stay as they are
      if (/^(www\.|https?:)/i.test(s.slice(i))) {
        const url = /^\S+/.exec(s.slice(i))![0];
        out += url;
        i += url.length;
        continue;
      }
      const trail = /[.\-/+&']+$/.exec(w);
      if (trail) w = w.slice(0, w.length - trail[0].length);
      out += wrap(w);
      i += w.length;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** House rule from the flyer studio: no long dashes. */
export function noDashes(s: string): string {
  return (s || "").replace(/\s*[—–]\s*/g, ", ").replace(/,\s*,/g, ",");
}

/** Apply a text function to every human-readable field of a script (hashtags excluded). */
export function mapScript(sc: ReelScript, f: (s: string) => string): ReelScript {
  return {
    ...sc,
    titles: sc.titles.map(f),
    hook: { ...sc.hook, text: f(sc.hook.text) },
    hookOptions: (sc.hookOptions || []).map((h) => ({ ...h, text: f(h.text) })),
    scenes: sc.scenes.map((s) => ({ ...s, dialogue: f(s.dialogue), onScreenText: f(s.onScreenText), visual: f(s.visual), broll: f(s.broll) })),
    cta: f(sc.cta),
    caption: f(sc.caption),
    music: f(sc.music),
    notes: f(sc.notes),
  };
}

export function scriptStrings(sc: ReelScript): string[] {
  const all: string[] = [];
  mapScript(sc, (s) => {
    all.push(s);
    return s;
  });
  return all;
}

/** Plain text of the whole script, for copy, .txt download and the teleprompter. */
export function scriptToText(doc: ReelDoc): string {
  const sc = doc.script;
  if (!sc) return "";
  const ta = doc.input.language === "ta";
  const L = (t: string, e: string) => (ta ? `${t} (${e})` : e);
  const lines: string[] = [];
  lines.push(sc.titles[0] || doc.name, "");
  lines.push(`${L("ஈர்ப்பு", "Hook")}: ${sc.hook.text}`, "");
  if (sc.hookOptions?.length) lines.push("Other hook options:", ...sc.hookOptions.map((h, i) => `${i + 1}. ${h.text}`), "");
  sc.scenes.forEach((s, i) => {
    const lab = SECTION_LABELS[s.section] || SECTION_LABELS.point;
    lines.push(`[${s.time}] ${i + 1}. ${ta ? `${lab.ta} (${lab.en})` : lab.en}`);
    lines.push(`${L("பேச்சு", "Voice")}: ${s.dialogue}`);
    if (s.onScreenText) lines.push(`${L("திரை எழுத்து", "On-screen text")}: ${s.onScreenText}`);
    if (s.visual) lines.push(`${L("காட்சி", "Visual")}: ${s.visual}`);
    if (s.broll) lines.push(`${L("துணைக் காட்சி", "B-roll")}: ${s.broll}`);
    lines.push("");
  });
  lines.push(`${L("அழைப்பு", "CTA")}: ${sc.cta}`, "");
  if (sc.caption) lines.push(`${L("பதிவு விளக்கம்", "Caption")}:`, sc.caption, "");
  if (sc.hashtags.length) lines.push(sc.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" "), "");
  if (sc.commentTrigger) lines.push(`Comment trigger: ${sc.commentTrigger}`);
  if (sc.notes) lines.push(`${L("காட்சிக் குறிப்புகள்", "Visual notes")}: ${sc.notes}`);
  if (sc.qa) lines.push(`QA: ${sc.qa.total}/100${sc.qa.total >= 95 && !sc.qa.issues.length ? " (ready)" : " (draft)"}`);
  return lines.join("\n").trim() + "\n";
}

/* ---------------- idea gallery ---------------- */

export interface Idea {
  id: string;
  emoji: string;
  colors: [string, string];
  headline: string;
  topic: string;
  audience: string;
  values: Partial<ReelInput>;
}

export const IDEAS: Idea[] = [
  {
    id: "psw",
    emoji: "🩺",
    colors: ["#2f8f83", "#3d7cc9"],
    headline: "(PSW) பணி",
    topic: "தனிப்பட்ட ஆதரவுப் பணியாளர் (Personal Support Worker) ஆவது எப்படி, ஏன் இது நல்ல வேலை வாய்ப்பு",
    audience: "கனடாவில் புதிய வேலை தேடும் தமிழர்கள்",
    values: { platform: "reels", duration: "60s", tone: "educational" },
  },
  {
    id: "career-change",
    emoji: "🚀",
    colors: ["#e0567a", "#8a5cd6"],
    headline: "புதிய தொடக்கம்",
    topic: "40 வயதிலும் புதிய தொழில் தொடங்கலாம்: ஒருவரின் உண்மைக் கதை",
    audience: "வேலை மாற விரும்பும் நடுத்தர வயதினர்",
    values: { platform: "reels", duration: "60s", tone: "emotional" },
  },
  {
    id: "myths",
    emoji: "💡",
    colors: ["#f2a23a", "#e2603f"],
    headline: "3 தவறான நம்பிக்கைகள்",
    topic: "கல்லூரிப் படிப்பு பற்றிய 3 தவறான நம்பிக்கைகள்",
    audience: "பள்ளி முடித்த மாணவர்களின் பெற்றோர்",
    values: { platform: "shorts", duration: "30s", tone: "friendly", hookStyle: "myth_buster" },
  },
  {
    id: "admission",
    emoji: "📅",
    colors: ["#304656", "#5b86a8"],
    headline: "சேர்க்கை தொடக்கம்",
    topic: "புதிய வகுப்புகளுக்கான சேர்க்கை தொடங்கியது, இடங்கள் குறைவு",
    audience: "எங்கள் படிப்புகளில் ஆர்வமுள்ளவர்கள்",
    values: { platform: "facebook", duration: "30s", tone: "promotional" },
  },
  {
    id: "interview",
    emoji: "🎯",
    colors: ["#3b9a5b", "#9cc34a"],
    headline: "நேர்காணல் குறிப்புகள்",
    topic: "முதல் வேலை நேர்காணலில் வெற்றி பெற 5 எளிய குறிப்புகள்",
    audience: "முதல் வேலை தேடும் இளைஞர்கள்",
    values: { platform: "reels", duration: "60s", tone: "motivational" },
  },
  {
    id: "day-in-life",
    emoji: "🌅",
    colors: ["#d9773a", "#c9478a"],
    headline: "ஒரு நாள்",
    topic: "ஒரு சுகாதாரப் பணியாளரின் ஒரு நாள் எப்படி இருக்கும்",
    audience: "சுகாதாரத் துறையில் ஆர்வமுள்ள மாணவர்கள்",
    values: { platform: "reels", duration: "30s", tone: "friendly", hookStyle: "story" },
  },
  {
    id: "money",
    emoji: "💰",
    colors: ["#2b7a6f", "#58b38c"],
    headline: "கட்டண உதவி",
    topic: "படிப்புக்கான நிதி உதவி பெறுவது எப்படி: எளிய விளக்கம்",
    audience: "படிக்க விரும்பும் ஆனால் செலவைப் பற்றிக் கவலைப்படுபவர்கள்",
    values: { platform: "shorts", duration: "60s", tone: "educational", hookStyle: "pain_point" },
  },
  {
    id: "testimonial",
    emoji: "🎓",
    colors: ["#5a4fcf", "#3fa3d9"],
    headline: "மாணவர் அனுபவம்",
    topic: "எங்கள் முன்னாள் மாணவர் ஒருவரின் வெற்றிக் கதை",
    audience: "படிப்பைத் தேர்ந்தெடுக்கும் தமிழ்க் குடும்பங்கள்",
    values: { platform: "youtube", duration: "3min", tone: "emotional", hookStyle: "story" },
  },
];

/* ---------------- sample for MOCK_OPENAI=1 (local testing without a key) ---------------- */

export function mockScript(): Omit<ReelScript, "scenes"> & { scenes: Omit<Scene, "id">[] } {
  return {
    titles: [
      "ஆறு மாதத்தில் புதிய தொழில்: (PSW) பயிற்சி",
      "கனடாவில் நம்பிக்கையான வேலைக்கு ஒரு வழி",
      "உங்கள் அடுத்த படி இதுவாக இருக்கலாம்",
    ],
    hook: { text: "ஆறு மாதத்தில் உங்கள் வாழ்க்கையையே மாற்றக்கூடிய ஒரு வேலை இருக்கிறது என்றால் நம்புவீர்களா?", type: "question" },
    scenes: [
      { time: "0:00", section: "hook", dialogue: "ஆறு மாதத்தில் உங்கள் வாழ்க்கையையே மாற்றக்கூடிய ஒரு வேலை இருக்கிறது என்றால் நம்புவீர்களா?", onScreenText: "6 மாதம். புதிய தொழில்.", visual: "பேசுபவர் கேமராவை நேராகப் பார்த்துக் கேட்கிறார், நெருக்கமான காட்சி (Close-up).", broll: "" },
      { time: "0:05", section: "intro", dialogue: "அதுதான் தனிப்பட்ட ஆதரவுப் பணியாளர் (Personal Support Worker) வேலை. முதியோரையும் நோயாளிகளையும் அன்புடன் கவனித்துக்கொள்ளும் பணி.", onScreenText: "(PSW) என்றால் என்ன?", visual: "பயிற்சி அறையில் மாணவர்கள் சிரித்தபடி பயிற்சி செய்கின்றனர்.", broll: "முதியவருக்கு உதவும் பணியாளரின் கைகள்" },
      { time: "0:15", section: "point", dialogue: "இந்தத் துறையில் தேவை அதிகம். மருத்துவமனைகள், முதியோர் இல்லங்கள், வீட்டுப் பராமரிப்பு என எங்கும் வாய்ப்புகள் உள்ளன.", onScreenText: "தேவை அதிகம்", visual: "மூன்று இடங்களின் விரைவான காட்சிகள்.", broll: "மருத்துவமனை நடைபாதை" },
      { time: "0:27", section: "proof", dialogue: "எங்கள் மாணவர்கள் பலர் பயிற்சி முடிந்ததும் வேலையில் சேர்ந்துள்ளனர். அடுத்தது நீங்களாக இருக்கலாம்.", onScreenText: "அடுத்தது நீங்கள்", visual: "சான்றிதழுடன் மாணவர்கள் குழுப் படம்.", broll: "" },
      { time: "0:37", section: "cta", dialogue: "மேலும் அறிய இப்போதே எங்களை அழையுங்கள். இந்தக் காணொளியைத் தேவையானவருடன் பகிருங்கள்.", onScreenText: "இன்றே அழையுங்கள்", visual: "தொலைபேசி எண்ணும் சின்னமும் (Logo) திரையில்.", broll: "" },
    ],
    cta: "மேலும் அறிய இப்போதே எங்களை அழையுங்கள்.",
    caption: "புதிய தொழில் தொடங்க நினைக்கிறீர்களா? தனிப்பட்ட ஆதரவுப் பணியாளர் (PSW) பயிற்சி உங்களுக்கான வழியாக இருக்கலாம். விவரங்களுக்கு எங்களை அழையுங்கள்.",
    hashtags: ["தமிழ்", "புதியதொழில்", "PSW", "CanadaJobs", "TamilCanada"],
    music: "மென்மையான நம்பிக்கை தரும் பின்னணி இசை, மெதுவாக உயரும்.",
    notes: "முதல் 3 விநாடிகளில் கேள்வி, ஒவ்வொரு 10 விநாடிக்கும் காட்சி மாற்றம், இறுதியில் தெளிவான அழைப்பு.",
  };
}

/* ---------------- Bamini typing ----------------
 * The script is stored in Unicode Tamil (so AI, copy and export keep working). In Bamini mode the editor
 * shows it in the Bamini font and you type with the Bamini keyboard, not phonetically. English words are
 * always inside ( ), and whatever is inside brackets is shown and kept as normal English.
 * Bamini keys for punctuation: ">" is a comma and "|" a semicolon ("," is இ and ";" is the pulli).
 */

const SEG = /(\([^)]*\)?)/;

function encRun(run: string) {
  const t = run.replace(/,/g, "\u0001").replace(/;/g, "\u0002");
  return tamilToBamini(t).replace(/\u0001/g, ">").replace(/\u0002/g, "|");
}
function decRun(run: string) {
  const t = run.replace(/>/g, "\u0001").replace(/\|/g, "\u0002");
  return baminiToTamil(t).replace(/\u0001/g, ",").replace(/\u0002/g, ";");
}

/** Pieces of a Unicode value as the Bamini editor shows them: Bamini text, or English in brackets. */
export function baminiPieces(value: string): { text: string; latin: boolean }[] {
  return (value || "").split(SEG).filter((p) => p !== "").map((p) => (p.startsWith("(") ? { text: p, latin: true } : { text: encRun(p), latin: false }));
}

/** What the Bamini editor shows, as plain characters. */
export function toBaminiText(value: string): string {
  return baminiPieces(value).map((p) => p.text).join("");
}

/** What you typed in the Bamini editor, back to Unicode Tamil (bracketed English kept as it is). */
export function fromBaminiText(text: string): string {
  return (text || "").split(SEG).filter((p) => p !== "").map((p) => (p.startsWith("(") ? p : decRun(p))).join("");
}

/** The whole script as text for Bamini design software (Photoshop, Canva, video editors with Bamini fonts). */
export function scriptToBaminiText(doc: ReelDoc): string {
  return scriptToText(doc).split("\n").map(toBaminiText).join("\n");
}
