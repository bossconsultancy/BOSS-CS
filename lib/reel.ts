/**
 * Reel Script Writer: types, options and helpers, shared by the page (components/ReelWriter.tsx)
 * and the API route (app/api/reel/route.ts). Scripts follow the BOSS Reel Scriptwriter skill (lib/reelSkill.ts):
 * one continuous spoken script, natural Sri Lankan Tamil with familiar English words as they are.
 */

import { baminiToTamil, tamilToBamini } from "./bamini";

export type Lang = "ta" | "en";
export type Register = "polished" | "conversational";

export interface ReelInput {
  topic: string;
  department: string;
  sourceText: string;
  audience: string;
  /** short | standard | long */
  duration: string;
  language: Lang;
  register: Register;
  /** message | call | consult | share */
  cta: string;
  contact: string;
  hookFamily: string;
}

export interface Hook {
  text: string;
  family: string;
  /** Ticked: printed and saved in the TXT file as a hook to try when shooting. */
  include?: boolean;
}

export interface ReelScript {
  title: string;
  /** The first spoken line. paragraphs[0] starts with it. */
  hook: Hook;
  /** 3 other hooks to swap in. */
  hookOptions: Hook[];
  /** The spoken script, one paragraph per breath group / beat. */
  paragraphs: string[];
  /** Facts to confirm before posting (kept out of the spoken script). */
  verifyNotes: string[];
}

export interface ReelDoc {
  id: string;
  name: string;
  updatedAt: number;
  input: ReelInput;
  script: ReelScript | null;
  /** Web research used for this script (kept so changes use the same background). */
  research?: string;
  sources?: { title: string; url: string }[];
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const DEFAULT_INPUT: ReelInput = {
  topic: "",
  department: "education",
  sourceText: "",
  audience: "",
  duration: "standard",
  language: "ta",
  register: "polished",
  cta: "message",
  contact: "",
  hookFamily: "auto",
};

export function blankDoc(): ReelDoc {
  return { id: uid(), name: "Untitled reel script", updatedAt: Date.now(), input: { ...DEFAULT_INPUT }, script: null };
}

export type Opt = { value: string; label: string; color?: string };

/** BOSS departments, with the department colours used in BOSS news. */
export const DEPARTMENTS: Opt[] = [
  { value: "immigration", label: "Immigration", color: "#AB1E11" },
  { value: "education", label: "Education", color: "#234C8B" },
  { value: "employment", label: "Employment", color: "#EE7124" },
  { value: "legal", label: "Legal & Documents", color: "#442D7D" },
  { value: "accounting", label: "Accounting & Tax", color: "#02763A" },
  { value: "investment", label: "Investment", color: "#D65598" },
  { value: "business", label: "Business Operations", color: "#F1BE2A" },
  { value: "technology", label: "Technology", color: "#7A4A2E" },
  { value: "travel", label: "Travel & Tourism", color: "#2E4454" },
  { value: "brand", label: "Referral / brand", color: "#304656" },
];

export const DURATIONS: Opt[] = [
  { value: "short", label: "15 to 25 sec" },
  { value: "standard", label: "40 to 55 sec" },
  { value: "long", label: "60 to 90 sec" },
];

export const CTAS: Opt[] = [
  { value: "message", label: "Send a message" },
  { value: "call", label: "Call" },
  { value: "consult", label: "Book a consultation" },
  { value: "share", label: "Share with someone" },
];

export const HOOK_FAMILIES: Opt[] = [
  { value: "auto", label: "Let AI pick" },
  { value: "aspiration", label: "Aspiration" },
  { value: "barrier", label: "Barrier" },
  { value: "practical_opportunity", label: "Practical opportunity" },
  { value: "everyday_frustration", label: "Everyday frustration" },
  { value: "knowledge_gap", label: "Knowledge gap" },
  { value: "relevant_moment", label: "Relevant moment" },
  { value: "specific_audience", label: "Specific audience" },
  { value: "real_life_scenario", label: "Real-life scenario" },
  { value: "curiosity", label: "Curiosity with payoff" },
  { value: "referral", label: "Personal connection" },
];

export const familyLabel = (v: string) => HOOK_FAMILIES.find((h) => h.value === v)?.label || (v || "").replace(/_/g, " ");

/** Target seconds (middle of each range) and the range text. */
export function durationRange(d: string): [number, number] {
  return d === "short" ? [15, 25] : d === "long" ? [60, 90] : [40, 55];
}

/** Spoken pace: Tamil words are long, so fewer words per second than English. */
export function wordsPerSecond(lang: Lang) {
  return lang === "ta" ? 1.7 : 2.5;
}

export function countWords(s: string): number {
  return (s || "").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function speakSeconds(s: string, lang: Lang): number {
  return Math.round(countWords(s) / wordsPerSecond(lang));
}

/** House rule: no long dashes. */
export function noDashes(s: string): string {
  return (s || "").replace(/\s*[—–]\s*/g, ", ").replace(/,\s*,/g, ",");
}

/** The whole spoken script as plain text. */
export function spokenText(sc: ReelScript): string {
  return sc.paragraphs.filter((p) => p.trim()).join("\n\n");
}

/** Plain text for copy, .txt download and print. */
export function scriptToText(doc: ReelDoc, withExtras = true): string {
  const sc = doc.script;
  if (!sc) return "";
  const lines = [sc.title || doc.name, "", spokenText(sc)];
  const picked = sc.hookOptions.filter((h) => h.include && h.text.trim());
  if (withExtras && picked.length) lines.push("", "Other hooks to try when shooting (each replaces the first line):", ...picked.map((h, i) => `${i + 1}. ${h.text}`));
  if (withExtras && sc.verifyNotes.length) lines.push("", "Confirm before posting:", ...sc.verifyNotes.map((n) => `- ${n}`));
  return lines.join("\n").trim() + "\n";
}

/** Older saved scripts (scene based) opened in the new layout. */
export function migrateDoc(d: ReelDoc): ReelDoc {
  const input = { ...DEFAULT_INPUT, ...(d.input || {}) } as ReelInput;
  if (!["short", "standard", "long"].includes(input.duration)) input.duration = "standard";
  if (input.register !== "conversational") input.register = "polished";
  const s = d.script as unknown as Record<string, unknown> | null;
  if (!s || Array.isArray(s.paragraphs)) return { ...d, input };
  const scenes = (s.scenes as { dialogue?: string }[]) || [];
  const hook = (s.hook as { text?: string; type?: string }) || {};
  const opts = (s.hookOptions as { text?: string; type?: string }[]) || [];
  return {
    ...d,
    input,
    script: {
      title: ((s.titles as string[]) || [])[0] || d.name,
      hook: { text: hook.text || "", family: hook.type || "" },
      hookOptions: opts.map((o) => ({ text: o.text || "", family: o.type || "" })),
      paragraphs: scenes.map((x) => x.dialogue || "").filter(Boolean),
      verifyNotes: [],
    },
  };
}

/* ---------------- Bamini typing ----------------
 * Scripts are stored in Unicode Tamil (so AI, copy and export keep working). In Bamini mode the editor shows
 * the Tamil in the Bamini font and takes Bamini keyboard typing, not phonetic. English words are shown in the
 * normal font between faint ( ) marks: to type an English word, type it inside ( ). The marks are only for
 * editing and are never saved or copied.
 * Bamini keys for punctuation: ">" is a comma and "|" a semicolon ("," is இ and ";" is the pulli).
 */

const SEG = /(\([^)]*\)?)/;
const LATIN_WORD = "[A-Za-z][A-Za-z0-9'’&/+]*(?:-[A-Za-z][A-Za-z0-9'’&/+]*)*";
const LATIN_RUN = new RegExp(`${LATIN_WORD}(?: +${LATIN_WORD})*`, "g");

function encRun(run: string) {
  const t = run.replace(/,/g, "\u0001").replace(/;/g, "\u0002");
  return tamilToBamini(t).replace(/\u0001/g, ">").replace(/\u0002/g, "|");
}
function decRun(run: string) {
  const t = run.replace(/>/g, "\u0001").replace(/\|/g, "\u0002");
  return baminiToTamil(t).replace(/\u0001/g, ",").replace(/\u0002/g, ";");
}

/** Pieces of a Unicode value as the Bamini editor shows them: Bamini text, or an English run in ( ). */
export function baminiPieces(value: string): { text: string; latin: boolean }[] {
  const out: { text: string; latin: boolean }[] = [];
  let pos = 0;
  const v = value || "";
  for (const m of v.matchAll(LATIN_RUN)) {
    if (m.index! > pos) out.push({ text: encRun(v.slice(pos, m.index)), latin: false });
    out.push({ text: `(${m[0]})`, latin: true });
    pos = m.index! + m[0].length;
  }
  if (pos < v.length) out.push({ text: encRun(v.slice(pos)), latin: false });
  return out;
}

/** What the Bamini editor shows, as plain characters. */
export function toBaminiText(value: string): string {
  return baminiPieces(value).map((p) => p.text).join("");
}

/** What was typed in the Bamini editor, back to Unicode Tamil: ( ) parts are English, kept without the marks. */
export function fromBaminiText(text: string): string {
  return (text || "")
    .split(SEG)
    .filter((p) => p !== "")
    .map((p) => (p.startsWith("(") ? p.slice(1).replace(/\)$/, "") : decRun(p)))
    .join("");
}

/** Text for design software that uses the Bamini font (Tamil in Bamini characters, English as it is). */
export function toBaminiExport(value: string): string {
  return baminiPieces(value).map((p) => (p.latin ? p.text.slice(1, -1) : p.text)).join("");
}

export function scriptToBaminiText(doc: ReelDoc): string {
  return scriptToText(doc, false).split("\n").map(toBaminiExport).join("\n");
}

/* ---------------- sample for MOCK_OPENAI=1 (local testing without a key) ---------------- */

export function mockScript(): ReelScript {
  const hook = "குழந்தைகளோடு வேலை செய்யணும் என்ற விருப்பம் உங்களுக்கு இருக்கா?";
  return {
    title: "Early Childhood Educator Assistant course",
    hook: { text: hook, family: "aspiration" },
    hookOptions: [
      { text: "வேலை செய்துகொண்டே ஒரு புதிய course படிக்கணும். ஆனால் நேரம் ஒதுக்க முடியலையா?", family: "barrier" },
      { text: "வீட்டிலிருந்தே படிக்க முடியும். ஆனால் practical experience எப்படி கிடைக்கும்?", family: "real_life_scenario" },
      { text: "குழந்தைகளோடு நேரம் செலவழிப்பது உங்களுக்குப் பிடிக்குமா? அதையே ஒரு career-ஆக மாற்ற யோசிச்சிருக்கிறீங்களா?", family: "aspiration" },
    ],
    paragraphs: [
      `${hook} ஆனால் அதற்காக நீண்ட காலம் படிக்க வேண்டுமே என்று யோசிக்கிறீங்களா?`,
      "அப்படியென்றால், இந்த மூன்று மாத Early Childhood Educator Assistant course பற்றி நீங்கள் தெரிந்துகொள்ளணும்.",
      "இதன் வகுப்புகள் முழுமையாக online-ல நடைபெறுவதால், வகுப்புகளுக்காக தினமும் பயணம் செய்ய வேண்டிய அவசியமில்லை.",
      "ஆனால் குழந்தைகளோடு வேலை செய்யும்போது practical experience-ம் முக்கியம் தானே? அதற்காக நான்கு வார practicum இந்த course-ல இருக்கு.",
      "இந்த course-க்கு நீங்கள் தகுதி பெறுகிறீங்களா என்று தெரிந்துகொள்ள BOSS-க்கு ஒரு message அனுப்புங்கள்.",
    ],
    verifyNotes: ["(mock mode: sample script, no OpenAI call)"],
  };
}
