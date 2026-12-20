// Unicode Tamil -> Bamini encoding, as runs, so English inside Tamil can stay in the Latin font.
/* eslint-disable */
const CONS: Record<string, string> = { "க": "f", "ங": "q", "ச": "r", "ஞ": "Q", "ட": "l", "ண": "z", "த": "j", "ந": "e", "ப": "g", "ம": "k", "ய": "a", "ர": "u", "ல": "y", "வ": "t", "ழ": "o", "ள": "s", "ற": "w", "ன": "d", "ஜ": "[", "ஸ": "]", "ஹ": "`", "ஷ": "\"" };
const VOW: Record<string, string> = { "அ": "m", "ஆ": "M", "இ": ",", "ஈ": "<", "உ": "c", "ஊ": "C", "எ": "v", "ஏ": "V", "ஐ": "I", "ஒ": "x", "ஓ": "X", "ஔ": "xs", "ஃ": "/" };
const U: Record<string, string> = { "க": "F", "ங": "*", "ச": "R", "ஞ": "Q", "ட": "L", "ண": "Z", "த": "J", "ந": "E", "ப": "G", "ம": "K", "ய": "A", "ர": "U", "ல": "Y", "வ": "T", "ழ": "O", "ள": "S", "ற": "W", "ன": "D" };
const UU: Record<string, string> = { "க": "$", "ச": "R}", "ட": "_", "ண": "Z}", "த": "J}", "ந": "E}", "ப": "G+", "ம": "%", "ய": "A+", "ர": "&", "ல": "Y}", "வ": "T+", "ழ": "O}", "ள": "S}", "ற": "W}", "ன": "D}" };
const PULLI = "்", SIGNS: Record<string, string> = { "ா": "a", "ி": "i", "ீ": "ii", "ு": "u", "ூ": "uu", "ெ": "e", "ே": "ee", "ை": "ai", "ொ": "o", "ோ": "oo", "ௌ": "au" };
export function toBamini(str: string): { t: string; bam: boolean }[] {
  const runs: { t: string; bam: boolean }[] = []; let cur = "", curB: boolean | null = null;
  const push = (t: string, b: boolean) => { if (curB === null) curB = b; if (b !== curB) { runs.push({ t: cur, bam: !!curB }); cur = ""; curB = b; } cur += t; };
  const ch = [...str];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (c === " ") { push(" ", curB === null ? true : curB); continue; }
    if (VOW[c]) { push(VOW[c], true); continue; }
    if (CONS[c]) {
      // ஸ்ரீ
      if (c === "ஸ" && ch[i + 1] === PULLI && ch[i + 2] === "ர" && ch[i + 3] === "ீ") { push("=", true); i += 3; continue; }
      const k = CONS[c], nx = ch[i + 1];
      if (nx === PULLI) { push(k + ";", true); i++; continue; }
      const s = SIGNS[nx];
      if (!s) { push(k, true); continue; }
      i++;
      switch (s) {
        case "a": push(k + "h", true); break;
        case "i": push(c === "ட" ? "b" : k + "p", true); break;
        case "ii": push(c === "ட" ? "B" : k + "P", true); break;
        case "u": push(U[c] || k, true); break;
        case "uu": push(UU[c] || k, true); break;
        case "e": push("n" + k, true); break;
        case "ee": push("N" + k, true); break;
        case "ai": push("i" + k, true); break;
        case "o": push("n" + k + "h", true); break;
        case "oo": push("N" + k + "h", true); break;
        case "au": push("n" + k + "s", true); break;
      }
      continue;
    }
    push(c, false); // Latin, digits, punctuation, symbols
  }
  if (cur) runs.push({ t: cur, bam: !!curB });
  return runs;
}
