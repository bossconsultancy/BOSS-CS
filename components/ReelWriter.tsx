"use client";

/**
 * Reel Script Writer: spoken Reel scripts for BOSS, written with the BOSS Reel Scriptwriter skill.
 * One continuous script, natural Sri Lankan Tamil (or English), 3 other hook options, online research
 * when the facts are thin, and notes of anything to confirm. Every line can be edited, in Bamini or Unicode.
 * Scripts are kept in this browser (IndexedDB). Export / Import file shares them with a teammate.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createStore, del, entries, get, set } from "idb-keyval";
import {
  ArrowDown, ArrowLeft, ArrowUp, BookOpen, Check, ClipboardCopy, Clock, Copy, FileDown, FileUp, FolderOpen, Globe,
  LayoutTemplate, Monitor, Pause, Play, Plus, Printer, Redo2, RefreshCw, Search, ShieldAlert, Sparkles, Trash2, Undo2, Wand2, X,
} from "lucide-react";
import {
  CTAS, DEPARTMENTS, DURATIONS, HOOK_FAMILIES, baminiPieces, blankDoc, durationRange, familyLabel, fromBaminiText, migrateDoc,
  scriptToBaminiText, scriptToText, speakSeconds, uid, type Hook, type Opt, type ReelDoc, type ReelInput, type ReelScript,
} from "@/lib/reel";
import { listProjects, loadProject } from "@/lib/storage";
import { getStatus, teamList, teamLoad } from "@/lib/teamApi";
import type { FlyerContent } from "@/lib/types";

const store = typeof window !== "undefined" ? createStore("boss-reel-scripts", "scripts") : undefined;
const LAST = "boss-reel-last";

/* ---------------- small building blocks ---------------- */

function Chips({ options, value, onChange }: { options: Opt[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="rs-chips">
      {options.map((o) => (
        <button key={o.value} type="button" className={`rs-chip ${value === o.value ? "on" : ""}`} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.color ? <i className="rs-dot" style={{ background: o.color }} /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Textarea that grows with its text (Unicode typing). */
function Grow({ value, onChange, placeholder, className = "", big = false, onEnter, rows = 1 }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; big?: boolean; onEnter?: () => void; rows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={rows}
      className={`input rs-grow tamil ${big ? "big" : ""} ${className}`}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (onEnter && e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          onEnter();
        }
      }}
    />
  );
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const piecesHtml = (value: string) =>
  baminiPieces(value).map((p) => (p.latin ? `<span class="lat">${esc(p.text)}</span>` : esc(p.text))).join("");

function caretOffset(el: HTMLElement): number | null {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0).cloneRange();
  r.selectNodeContents(el);
  r.setEnd(sel.anchorNode!, sel.anchorOffset);
  return r.toString().length;
}
function setCaret(el: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let left = offset;
  let node = walker.nextNode();
  let last: Node | null = null;
  while (node) {
    const len = node.nodeValue?.length || 0;
    if (left <= len) {
      const r = document.createRange();
      r.setStart(node, left);
      r.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      return;
    }
    left -= len;
    last = node;
    node = walker.nextNode();
  }
  const r = document.createRange();
  if (last) r.setStart(last, last.nodeValue?.length || 0);
  else r.setStart(el, 0);
  r.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(r);
}

/**
 * Bamini editor: shows the Tamil in the Bamini font and takes Bamini keyboard typing (not phonetic).
 * English words show in the normal font between faint ( ) marks; type new English words inside ( ).
 * The marks are only for editing. The value stays Unicode Tamil with plain English words.
 */
function BaminiField({ value, onChange, placeholder, className = "", big = false, onEnter }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; big?: boolean; onEnter?: () => void; rows?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const own = useRef<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || own.current === value) return;
    el.innerHTML = piecesHtml(value);
    own.current = value;
  }, [value]);

  const onInput = () => {
    const el = ref.current;
    if (!el) return;
    const next = fromBaminiText(el.textContent || "");
    const html = piecesHtml(next);
    if (html !== el.innerHTML) {
      const at = caretOffset(el);
      el.innerHTML = html;
      if (at !== null) setCaret(el, at);
    }
    own.current = next;
    onChange(next);
  };

  return (
    <div
      ref={ref}
      className={`input rs-grow rs-bam ${big ? "big" : ""} ${className}`}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      data-ph={placeholder || ""}
      onInput={onInput}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (onEnter && !e.shiftKey) return onEnter();
          document.execCommand("insertText", false, "\n");
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
      }}
    />
  );
}

function Lbl({ icon, children, right }: { icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return <div className="rs-lbl">{icon}{children}{right ? <span className="rs-right">{right}</span> : null}</div>;
}

function flyerToText(c: FlyerContent): string {
  const out: string[] = [];
  const add = (label: string, v?: string | string[]) => {
    if (!v || (Array.isArray(v) && !v.length)) return;
    out.push(Array.isArray(v) ? `${label}:\n- ${v.join("\n- ")}` : `${label}: ${v}`);
  };
  add("Program", c.programName);
  add("Title", c.titleLine?.replace(/\n/g, " "));
  add("Code", c.bigCode);
  add("Tagline", c.tagline);
  add("About", c.intro);
  add("Key facts", (c.facts || []).map((f) => `${f.label}: ${f.value}${f.note ? ` (${f.note})` : ""}`));
  add(c.titles?.learn || "What you will learn", c.learn);
  add(c.titles?.highlights || "Highlights", c.highlights);
  add(c.titles?.careers || "Careers", c.careers);
  add(c.titles?.admission || "Admission", c.admission);
  add(c.titles?.salary || "Salary", (c.salary || []).map((s) => `${s.label}: ${s.value}`));
  add("Financial note", c.financialNote);
  return out.join("\n\n");
}

function download(name: string, text: string, type = "text/plain;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const safeName = (s: string) => (s || "reel-script").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "reel-script";

async function api<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/reel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) throw new Error(String(data.error || `Request failed (${res.status}).`));
  return data as T;
}

/* ---------------- the page ---------------- */

export default function ReelWriter() {
  const [doc, setDoc] = useState<ReelDoc | null>(null);
  const docRef = useRef<ReelDoc | null>(null);
  const past = useRef<ReelDoc[]>([]);
  const future = useRef<ReelDoc[]>([]);
  const lastKey = useRef({ key: "", t: 0 });
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [saved, setSaved] = useState(true);
  const [library, setLibrary] = useState<ReelDoc[] | null>(null);
  const [confirmDel, setConfirmDel] = useState("");
  const [askPara, setAskPara] = useState<number | null>(null);
  const [askText, setAskText] = useState("");
  const [revise, setRevise] = useState("");
  const [prompter, setPrompter] = useState(false);
  const [flyers, setFlyers] = useState<{ id: string; name: string; cloud: boolean }[] | null>(null);
  const [research, setResearch] = useState(true);
  const [qualityPass, setQualityPass] = useState(true);
  const [bamini, setBamini] = useState(true);
  const importRef = useRef<HTMLInputElement>(null);

  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(""), 2200);
  };

  useEffect(() => {
    document.documentElement.classList.add("rs-page");
    try {
      setBamini(localStorage.getItem("boss-reel-typing") !== "unicode");
      setResearch(localStorage.getItem("boss-reel-research") !== "off");
      setQualityPass(localStorage.getItem("boss-reel-quality") !== "off");
    } catch {}
    return () => document.documentElement.classList.remove("rs-page");
  }, []);
  const setTyping = (b: boolean) => {
    setBamini(b);
    try {
      localStorage.setItem("boss-reel-typing", b ? "bamini" : "unicode");
    } catch {}
  };
  const setResearchOn = (b: boolean) => {
    setResearch(b);
    try {
      localStorage.setItem("boss-reel-research", b ? "on" : "off");
    } catch {}
  };

  /* load the last script */
  useEffect(() => {
    (async () => {
      let d: ReelDoc | undefined;
      try {
        const id = localStorage.getItem(LAST);
        if (id && store) d = (await get(id, store)) as ReelDoc | undefined;
      } catch {}
      const start = d ? migrateDoc(d) : blankDoc();
      docRef.current = start;
      setDoc(start);
    })();
  }, []);

  /* autosave */
  useEffect(() => {
    if (!doc || !store) return;
    setSaved(false);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      if (!doc.script && !doc.input.topic && !doc.input.sourceText) return setSaved(true);
      await set(doc.id, doc, store);
      try {
        localStorage.setItem(LAST, doc.id);
      } catch {}
      setSaved(true);
    }, 500);
  }, [doc]);

  /** Every edit goes through here so undo / redo works. Typing in one field counts as one step. */
  const change = useCallback((fn: (d: ReelDoc) => ReelDoc, key = "") => {
    const d = docRef.current;
    if (!d) return;
    const now = Date.now();
    if (!(key && key === lastKey.current.key && now - lastKey.current.t < 1500)) {
      past.current.push(d);
      if (past.current.length > 100) past.current.shift();
      future.current = [];
    }
    lastKey.current = { key, t: now };
    const next = { ...fn(d), updatedAt: now };
    docRef.current = next;
    setDoc(next);
  }, []);

  const replaceDoc = (d: ReelDoc) => {
    past.current = [];
    future.current = [];
    lastKey.current = { key: "", t: 0 };
    docRef.current = d;
    setDoc(d);
    setError("");
    setAskPara(null);
  };

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev || !docRef.current) return;
    future.current.push(docRef.current);
    lastKey.current = { key: "", t: 0 };
    docRef.current = prev;
    setDoc(prev);
  }, []);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next || !docRef.current) return;
    past.current.push(docRef.current);
    lastKey.current = { key: "", t: 0 };
    docRef.current = next;
    setDoc(next);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  if (!doc) return <div className="loading">Loading the reel script writer…</div>;

  const input = doc.input;
  const sc = doc.script;
  const ta = input.language === "ta";
  const bam = ta && bamini;
  const Field = bam ? BaminiField : Grow;

  const setInput = <K extends keyof ReelInput>(k: K, v: ReelInput[K]) => change((d) => ({ ...d, input: { ...d.input, [k]: v } }), `in-${k}`);
  const setScript = (fn: (s: ReelScript) => ReelScript, key = "") => change((d) => (d.script ? { ...d, script: fn(d.script) } : d), key);
  const setPara = (i: number, v: string, key = "") =>
    setScript((s) => {
      const paragraphs = s.paragraphs.map((p, j) => (j === i ? v : p));
      // keep the hook in step with the first line
      const hook = i === 0 && s.hook.text && !v.startsWith(s.hook.text) ? { ...s.hook, text: v.split(/(?<=[?.!])\s/)[0] || "" } : s.hook;
      return { ...s, paragraphs, hook };
    }, key);

  /* ---------- AI actions ---------- */

  const generate = async () => {
    setBusy("generate");
    setError("");
    try {
      const r = await api<{ script: ReelScript; research: string; sources: { title: string; url: string }[]; note?: string }>({
        mode: "generate",
        input,
        doResearch: research,
        qualityPass,
      });
      change((d) => ({ ...d, script: r.script, research: r.research, sources: r.sources, name: d.name === "Untitled reel script" || !d.script ? r.script.title || d.input.topic || d.name : d.name }));
      if (r.note) setError(r.note);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const reviseAll = async (instruction: string) => {
    if (!sc || !instruction.trim()) return;
    setBusy("revise");
    setError("");
    try {
      const { script } = await api<{ script: ReelScript }>({ mode: "revise", input, research: doc.research || "", script: sc, instruction });
      change((d) => ({ ...d, script }));
      setRevise("");
      flash("Updated");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const revisePara = async (i: number) => {
    if (!sc || !askText.trim()) return;
    setBusy(`para-${i}`);
    setError("");
    try {
      const { paragraph } = await api<{ paragraph: string }>({ mode: "revise", input, research: doc.research || "", script: sc, paragraph: i, instruction: askText });
      setPara(i, paragraph);
      setAskPara(null);
      setAskText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const moreHooks = async () => {
    if (!sc) return;
    setBusy("hooks");
    setError("");
    try {
      const { hookOptions } = await api<{ hookOptions: Hook[] }>({ mode: "hooks", input, research: doc.research || "", script: sc });
      setScript((s) => ({ ...s, hookOptions: [...s.hookOptions.filter((h) => h.include), ...hookOptions] }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  /** Swap a hook option in: it replaces the first line of the script, and the old hook goes into its place. */
  const pickHook = (k: number) =>
    setScript((s) => {
      const picked = s.hookOptions[k];
      const opts = [...s.hookOptions];
      opts[k] = { ...s.hook, include: picked.include };
      const first = s.paragraphs[0] || "";
      const rest = s.hook.text && first.startsWith(s.hook.text) ? first.slice(s.hook.text.length).trimStart() : first;
      const paragraphs = [`${picked.text}${rest ? ` ${rest}` : ""}`, ...s.paragraphs.slice(1)];
      return { ...s, hook: { text: picked.text, family: picked.family }, hookOptions: opts, paragraphs };
    });

  /* ---------- library and flyers ---------- */

  const openLibrary = async () => {
    if (!store) return;
    const all = (await entries(store)) as [string, ReelDoc][];
    setLibrary(all.map(([, d]) => migrateDoc(d)).sort((a, b) => b.updatedAt - a.updatedAt));
  };

  const loadFlyers = async () => {
    try {
      const { cloud } = await getStatus();
      if (cloud) {
        const list = await teamList();
        setFlyers(list.map((p) => ({ id: p.id, name: p.name, cloud: true })));
      } else {
        const list = await listProjects();
        setFlyers(list.map((p) => ({ id: p.id, name: p.name, cloud: false })));
      }
    } catch {
      setFlyers([]);
    }
  };

  const pickFlyer = async (id: string) => {
    const f = flyers?.find((x) => x.id === id);
    if (!f) return;
    const project = f.cloud ? (await teamLoad(id))?.project : await loadProject(id);
    if (!project) return setError("Could not open that flyer.");
    const c = project.content;
    change((d) => ({
      ...d,
      input: { ...d.input, sourceText: flyerToText(c), topic: d.input.topic || c.programName || project.name },
    }));
    flash("Flyer details added");
  };

  /* ---------- derived ---------- */

  const [lo, hi] = durationRange(input.duration);
  const spoken = sc ? sc.paragraphs.reduce((n, p) => n + speakSeconds(p, input.language), 0) : 0;
  const fits = spoken >= lo - 5 && spoken <= hi + 5;
  const text = sc ? scriptToText(doc) : "";
  const dept = DEPARTMENTS.find((d) => d.value === input.department);

  const copy = async (t: string, msg = "Copied") => {
    try {
      await navigator.clipboard.writeText(t);
      flash(msg);
    } catch {
      setError("Copy did not work in this browser. Select the text and copy it instead.");
    }
  };

  const quick: [string, string][] = [
    ["Shorter", "Make the whole script about 30% shorter. Keep the hook, the core message and the CTA, and keep every sentence linked."],
    ["Longer", "Make the script a little longer with real value or a short concrete example, not filler."],
    ["Stronger hook", "Write a stronger first line from a different hook family and fix the link into the second sentence."],
    ["More conversational", "Make the Tamil more conversational and natural for a presenter (for example அனுப்புங்கோ, இருக்கு), without slang and keeping one register."],
    ["More polished", "Make the Tamil a little more polished (for example அனுப்புங்கள், இருக்கிறது) while keeping it natural and spoken."],
    ["Simpler words", "Use simpler, everyday words and shorter breathing units, without chopping ideas into fragments."],
  ];

  return (
    <div className="app rs-app">
      <header className="topbar">
        <a className="back-link" href="/" title="Back"><ArrowLeft size={18} /></a>
        <a className="brand-mark" href="/">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-navy.svg" alt="" />
          <span>Reel Script Writer</span>
        </a>
        <input className="input name-input tamil" value={doc.name} aria-label="Script name" onChange={(e) => change((d) => ({ ...d, name: e.target.value }), "name")} />
        <span className={`save-state ${saved ? "saved local" : "local"}`}>{saved ? "Saved in this browser" : "Saving…"}</span>
        <div className="top-actions">
          <div className="undo-group">
            <button type="button" className="btn icon-only" onClick={undo} disabled={!past.current.length} title="Undo (Cmd/Ctrl + Z)" aria-label="Undo"><Undo2 size={16} /></button>
            <button type="button" className="btn icon-only" onClick={redo} disabled={!future.current.length} title="Redo (Cmd/Ctrl + Shift + Z)" aria-label="Redo"><Redo2 size={16} /></button>
          </div>
          <span className="sep" />
          <button type="button" className="btn" onClick={() => replaceDoc(blankDoc())}><Plus size={15} /> New</button>
          <button type="button" className="btn" onClick={openLibrary}><FolderOpen size={15} /> My scripts</button>
          <a className="btn" href="/flyers" title="Flyers"><LayoutTemplate size={15} /> Flyers</a>
          <a className="btn" href="/booklet" title="The company profile booklet"><BookOpen size={15} /> Booklet</a>
          <span className="sep" />
          <button type="button" className="btn primary" disabled={!sc} onClick={() => copy(sc ? `${sc.paragraphs.join("\n\n")}\n` : "")}><ClipboardCopy size={15} /> Copy script</button>
          {ta ? <button type="button" className="btn" disabled={!sc} onClick={() => copy(scriptToBaminiText(doc), "Copied in Bamini")} title="For Photoshop, Canva or video editors that use the Bamini font"><ClipboardCopy size={15} /> Copy Bamini</button> : null}
          <button type="button" className="btn" disabled={!sc} onClick={() => download(`${safeName(doc.name)}.txt`, text)} title="Plain text file"><FileDown size={15} /> TXT</button>
          <button type="button" className="btn" disabled={!sc} onClick={() => window.print()} title="Print, or Save as PDF"><Printer size={15} /> Print</button>
          <button type="button" className="btn" disabled={!sc} onClick={() => setPrompter(true)} title="Read the script while you record"><Monitor size={15} /> Teleprompter</button>
        </div>
      </header>

      <div className="workspace">
        {/* ---------------- settings ---------------- */}
        <aside className="sidebar rs-side">
          <div className="panel-scroll">
            <div className="card open">
              <div className="card-body">
                <span className="h3">What is the Reel about?</span>
                <div className="field"><span className="field-label">Department</span><Chips options={DEPARTMENTS} value={input.department} onChange={(v) => setInput("department", v)} /></div>
                <div className="field">
                  <span className="field-label">Topic</span>
                  <textarea className="input" rows={2} value={input.topic} placeholder="Type in English, e.g. Early Childhood Educator Assistant course" onChange={(e) => setInput("topic", e.target.value)} />
                </div>
                <div className="field">
                  <span className="field-label">Use a flyer</span>
                  <select className="input" value="" onFocus={() => flyers === null && loadFlyers()} onMouseDown={() => flyers === null && loadFlyers()} onChange={(e) => e.target.value && pickFlyer(e.target.value)}>
                    <option value="">{flyers === null || flyers.length ? "Choose a flyer…" : "No saved flyers yet"}</option>
                    {(flyers || []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </div>
                <label className="field">
                  <span className="field-label">Confirmed facts (optional)</span>
                  <textarea className="input tamil" rows={5} value={input.sourceText} placeholder="Course details, brochure text, prices, dates. Only these are used as BOSS's own offer." onChange={(e) => setInput("sourceText", e.target.value)} />
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={research} onChange={(e) => setResearchOn(e.target.checked)} />
                  <Globe size={14} /> Research the topic online first
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={qualityPass} onChange={(e) => { setQualityPass(e.target.checked); try { localStorage.setItem("boss-reel-quality", e.target.checked ? "on" : "off"); } catch {} }} />
                  <Check size={14} /> Second quality check
                </label>
                <span className="field-hint">Research reads current Canadian sources through your OpenAI connection, so even a one-line topic gets a good script (each web search costs about 1 cent). The second check re-reads the script against the BOSS quality rules (about double the writing cost). Research is background only: BOSS's own duration, fees, dates and placements must come from your facts, otherwise they appear as notes to confirm.</span>
              </div>
            </div>

            <div className="card open">
              <div className="card-body">
                <div className="field">
                  <span className="field-label">Language</span>
                  <div className="rs-chips">
                    <button type="button" className={`rs-chip ${ta ? "on" : ""}`} onClick={() => setInput("language", "ta")}>Tamil</button>
                    <button type="button" className={`rs-chip ${!ta ? "on" : ""}`} onClick={() => setInput("language", "en")}>English</button>
                  </div>
                  {ta ? (
                    <>
                      <div className="rs-chips">
                        <button type="button" className={`rs-chip ${input.register === "polished" ? "on" : ""}`} onClick={() => setInput("register", "polished")}>Polished</button>
                        <button type="button" className={`rs-chip ${input.register === "conversational" ? "on" : ""}`} onClick={() => setInput("register", "conversational")}>Conversational</button>
                      </div>
                      <div className="rs-chips">
                        <span className="field-label rs-inline">Typing</span>
                        <button type="button" className={`rs-chip ${bamini ? "on" : ""}`} onClick={() => setTyping(true)}>Bamini</button>
                        <button type="button" className={`rs-chip ${!bamini ? "on" : ""}`} onClick={() => setTyping(false)}>Unicode</button>
                      </div>
                      {bamini ? <span className="field-hint">In Bamini, English words show between faint ( ). To type a new English word, type it inside ( ).</span> : null}
                    </>
                  ) : null}
                </div>
                <div className="field"><span className="field-label">Length</span><Chips options={DURATIONS} value={input.duration} onChange={(v) => setInput("duration", v)} /></div>
                <div className="field"><span className="field-label">Call to action</span><Chips options={CTAS} value={input.cta} onChange={(v) => setInput("cta", v)} /></div>
                <label className="field">
                  <span className="field-label">Who is watching? (optional)</span>
                  <input className="input" value={input.audience} placeholder="e.g. parents who want to work with children" onChange={(e) => setInput("audience", e.target.value)} />
                </label>
                <label className="field">
                  <span className="field-label">Contact to mention (optional)</span>
                  <input className="input" value={input.contact} placeholder="Only if you want it spoken or shown" onChange={(e) => setInput("contact", e.target.value)} />
                </label>
                <div className="field">
                  <span className="field-label">Hook</span>
                  <select className="input" value={input.hookFamily} onChange={(e) => setInput("hookFamily", e.target.value)}>
                    {HOOK_FAMILIES.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <button type="button" className="btn primary wide" disabled={busy === "generate" || (input.topic.trim().length < 3 && input.sourceText.trim().length < 20)} onClick={generate}>
              {busy === "generate" ? <RefreshCw size={16} className="spin" /> : <Sparkles size={16} />}
              {busy === "generate" ? (research ? "Researching and writing… up to 2 minutes" : "Writing… up to a minute") : sc ? "Write a new script" : "Write the script"}
            </button>
            {sc ? <p className="note">Writing again replaces the script on the right. Undo brings the old one back.</p> : null}
          </div>
        </aside>

        {/* ---------------- the script ---------------- */}
        <main className="stage rs-stage">
          {error ? (
            <p className="note error rs-wide"><span>{error}</span><button type="button" className="icon-btn" onClick={() => setError("")} aria-label="Close"><X size={14} /></button></p>
          ) : null}

          {!sc ? (
            <div className="rs-empty rs-wide">
              <Sparkles size={34} />
              <h2>A script a presenter can record straight away</h2>
              <p>Pick the department, type what the Reel is about (one line is enough, the topic is researched online), and press <b>Write the script</b>. You get one connected spoken script in natural Sri Lankan Tamil, 3 other hooks, and a list of anything to confirm before posting. Every line can be edited.</p>
            </div>
          ) : (
            <div className="rs-doc rs-wide">
              <div className="rs-status no-print">
                {dept ? <span className="pill"><i className="rs-dot" style={{ background: dept.color }} /> {dept.label}</span> : null}
                <span className={`pill ${fits ? "ok" : "bad"}`} title="Estimated from the number of spoken words. Read it aloud to be sure.">
                  <Clock size={13} /> about {spoken}s spoken, target {lo} to {hi}s
                </span>
                {doc.sources?.length ? <span className="pill"><Search size={13} /> Researched, {doc.sources.length} sources</span> : null}
              </div>

              {sc.verifyNotes.length ? (
                <div className="note warn rs-verify">
                  <b><ShieldAlert size={14} /> Confirm before posting</b>
                  <ul>{sc.verifyNotes.map((n, k) => <li key={k}>{n}<button type="button" className="icon-btn no-print" title="Remove this note" onClick={() => setScript((s) => ({ ...s, verifyNotes: s.verifyNotes.filter((_, m) => m !== k) }))}><X size={12} /></button></li>)}</ul>
                </div>
              ) : null}

              {/* the script */}
              <section className="rs-script">
                <input className="input rs-title tamil" value={sc.title} aria-label="Title" onChange={(e) => setScript((s) => ({ ...s, title: e.target.value }), "title")} />
                {sc.paragraphs.map((p, i) => (
                  <div key={i} className="rs-para">
                    <Field big value={p} onChange={(v) => setPara(i, v, `p-${i}`)} />
                    <div className="rs-para-tools no-print">
                      <span className="rs-secs" title="Time to say this paragraph">~{speakSeconds(p, input.language)}s</span>
                      <button type="button" className="icon-btn" title="Ask AI to change this paragraph" onClick={() => { setAskPara(askPara === i ? null : i); setAskText(""); }}><Wand2 size={13} /></button>
                      <button type="button" className="icon-btn" title="Move up" disabled={i === 0} onClick={() => setScript((x) => { const a = [...x.paragraphs]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; return { ...x, paragraphs: a }; })}><ArrowUp size={13} /></button>
                      <button type="button" className="icon-btn" title="Move down" disabled={i === sc.paragraphs.length - 1} onClick={() => setScript((x) => { const a = [...x.paragraphs]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; return { ...x, paragraphs: a }; })}><ArrowDown size={13} /></button>
                      <button type="button" className="icon-btn" title="Add a paragraph after this one" onClick={() => setScript((x) => { const a = [...x.paragraphs]; a.splice(i + 1, 0, ""); return { ...x, paragraphs: a }; })}><Plus size={13} /></button>
                      <button type="button" className="icon-btn" title="Delete paragraph" onClick={() => setScript((x) => ({ ...x, paragraphs: x.paragraphs.filter((_, j) => j !== i) }))}><Trash2 size={13} /></button>
                    </div>
                    {askPara === i ? (
                      <div className="rs-ask no-print">
                        <Field className="boxed one" value={askText} placeholder={bam ? "What should change here? (Bamini)" : "What should change in this paragraph?"} onChange={setAskText} onEnter={() => revisePara(i)} />
                        <button type="button" className="btn primary" disabled={!!busy || !askText.trim()} onClick={() => revisePara(i)}>
                          {busy === `para-${i}` ? <RefreshCw size={15} className="spin" /> : <Sparkles size={15} />} Change
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
                {!sc.paragraphs.length ? <button type="button" className="btn small" onClick={() => setScript((x) => ({ ...x, paragraphs: [""] }))}><Plus size={13} /> Add a paragraph</button> : null}
              </section>

              {/* hooks */}
              <section className="rs-box no-print">
                <Lbl icon={<Sparkles size={14} />} right={
                  <>
                    {sc.hookOptions.length ? (
                      <button type="button" className="icon-btn" onClick={() => { const all = sc.hookOptions.every((h) => h.include); setScript((x) => ({ ...x, hookOptions: x.hookOptions.map((h) => ({ ...h, include: !all })) })); }}>
                        <Check size={13} /> {sc.hookOptions.every((h) => h.include) ? "Untick all" : "Tick all"}
                      </button>
                    ) : null}
                    <button type="button" className="icon-btn" disabled={!!busy} onClick={moreHooks} title="Ticked hooks are kept">{busy === "hooks" ? <RefreshCw size={13} className="spin" /> : <RefreshCw size={13} />} 3 new hooks</button>
                  </>
                }>
                  Other hooks · the script uses {familyLabel(sc.hook.family)}
                </Lbl>
                <span className="field-hint">Tick the hooks you want to try when shooting. Ticked hooks go into the TXT file, the print and the teleprompter.</span>
                {sc.hookOptions.map((h, k) => (
                  <div key={k} className={`rs-hook-opt ${h.include ? "on" : ""}`}>
                    <label className="rs-tick" title="Include in TXT, print and teleprompter">
                      <input type="checkbox" checked={!!h.include} onChange={(e) => setScript((x) => ({ ...x, hookOptions: x.hookOptions.map((o, m) => (m === k ? { ...o, include: e.target.checked } : o)) }))} />
                      <span className="pill">{familyLabel(h.family)}</span>
                    </label>
                    <Field value={h.text} onChange={(v) => setScript((x) => ({ ...x, hookOptions: x.hookOptions.map((o, m) => (m === k ? { ...o, text: v } : o)) }), `hopt-${k}`)} />
                    <button type="button" className="btn small" title="Make this the first line of the script" onClick={() => pickHook(k)}><Check size={13} /> Use this</button>
                  </div>
                ))}
              </section>

              {/* change the whole script */}
              <section className="rs-box no-print">
                <Lbl icon={<Wand2 size={14} />}>Change the whole script</Lbl>
                <div className="rs-chips">
                  {quick.map(([label, ins]) => (
                    <button key={label} type="button" className="rs-chip" disabled={!!busy} onClick={() => reviseAll(ins)}>{label}</button>
                  ))}
                </div>
                <div className="rs-ask">
                  <Field className="boxed one" value={revise} placeholder={bam ? "Say what to change (Bamini)" : "Say what to change, e.g. mention the evening classes"} onChange={setRevise} onEnter={() => reviseAll(revise)} />
                  <button type="button" className="btn primary" disabled={!!busy || !revise.trim()} onClick={() => reviseAll(revise)}>
                    {busy === "revise" ? <RefreshCw size={15} className="spin" /> : <Sparkles size={15} />} Change
                  </button>
                </div>
              </section>

              {/* research */}
              {doc.research ? (
                <details className="rs-box rs-analysis no-print">
                  <summary className="rs-lbl"><Search size={14} /> Online research used{doc.sources?.length ? ` (${doc.sources.length} sources)` : ""}</summary>
                  <pre>{doc.research}</pre>
                  {doc.sources?.length ? (
                    <ul className="rs-sources">{doc.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></li>)}</ul>
                  ) : null}
                </details>
              ) : null}
            </div>
          )}
        </main>
      </div>

      {/* ---------------- my scripts ---------------- */}
      {library ? (
        <div className="modal-backdrop" onClick={() => setLibrary(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span className="h3">My reel scripts</span>
              <button type="button" className="icon-btn" onClick={() => setLibrary(null)} aria-label="Close"><X size={15} /></button>
            </div>
            <p className="note">Saved in this browser. Use Export file to send a script to a teammate.</p>
            <div className="lib-actions">
              <button type="button" className="btn small" onClick={() => download(`${safeName(doc.name)}.reel.json`, JSON.stringify(doc, null, 2), "application/json")}><FileDown size={14} /> Export this script</button>
              <button type="button" className="btn small" onClick={() => importRef.current?.click()}><FileUp size={14} /> Import file</button>
              <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  const d = JSON.parse(await f.text()) as ReelDoc;
                  if (!d.input) throw new Error();
                  replaceDoc(migrateDoc({ ...blankDoc(), ...d, id: uid(), updatedAt: Date.now() }));
                  setLibrary(null);
                } catch {
                  setError("That file is not a reel script.");
                }
              }} />
            </div>
            <ul className="lib-list">
              {library.map((d) => {
                const dp = DEPARTMENTS.find((x) => x.value === d.input.department);
                return (
                  <li key={d.id} className={d.id === doc.id ? "current" : ""}>
                    <button type="button" className="lib-open" onClick={() => { replaceDoc(d); setLibrary(null); }}>
                      <span className="lib-swatch" style={{ background: dp?.color || "#304656" }} />
                      <span><b className="tamil">{d.name}</b><small>{new Date(d.updatedAt).toLocaleString()} · {dp?.label || ""}</small></span>
                    </button>
                    <button type="button" className="icon-btn" title="Make a copy" onClick={async () => {
                      const c = { ...d, id: uid(), name: `${d.name} (copy)`, updatedAt: Date.now() };
                      if (store) await set(c.id, c, store);
                      openLibrary();
                    }}><Copy size={14} /></button>
                    {confirmDel === d.id ? (
                      <button type="button" className="icon-btn danger" onClick={async () => {
                        if (store) await del(d.id, store);
                        setConfirmDel("");
                        if (d.id === doc.id) replaceDoc(blankDoc());
                        openLibrary();
                      }}><Trash2 size={14} /><span className="confirm-text">Delete?</span></button>
                    ) : (
                      <button type="button" className="icon-btn" title="Delete" onClick={() => setConfirmDel(d.id)}><Trash2 size={14} /></button>
                    )}
                  </li>
                );
              })}
              {!library.length ? <li className="note">No saved scripts yet.</li> : null}
            </ul>
          </div>
        </div>
      ) : null}

      {prompter && sc ? <Teleprompter paragraphs={sc.paragraphs} hooks={sc.hookOptions.filter((h) => h.include).map((h) => h.text)} onClose={() => setPrompter(false)} /> : null}
      {toast ? <div className="toast">{toast}</div> : null}

      {/* print version: the script, ready to read */}
      {sc ? (
        <div className="rs-print">
          <h1>{sc.title || doc.name}</h1>
          {sc.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          {sc.hookOptions.some((h) => h.include) ? (
            <>
              <h2>Other hooks to try when shooting</h2>
              <p className="rs-print-hint">Each one replaces the first line of the script.</p>
              <ol>{sc.hookOptions.filter((h) => h.include).map((h, k) => <li key={k}>{h.text}</li>)}</ol>
            </>
          ) : null}
          {sc.verifyNotes.length ? (
            <>
              <h2>Confirm before posting</h2>
              <ul>{sc.verifyNotes.map((n, k) => <li key={k}>{n}</li>)}</ul>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------- teleprompter ---------------- */

function Teleprompter({ paragraphs, hooks, onClose }: { paragraphs: string[]; hooks: string[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(40);
  const [size, setSize] = useState(44);
  const [mirror, setMirror] = useState(false);
  const pos = useRef(0);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const el = box.current;
      if (el) {
        pos.current = Math.min(el.scrollHeight, (pos.current || el.scrollTop) + ((t - last) / 1000) * speed);
        el.scrollTop = pos.current;
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) setPlaying(false);
      }
      last = t;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="rs-prompter">
      <div className="rs-prompter-bar">
        <button type="button" className="btn" onClick={() => setPlaying(!playing)}>{playing ? <Pause size={15} /> : <Play size={15} />} {playing ? "Pause" : "Start"}</button>
        <button type="button" className="btn" onClick={() => { pos.current = 0; if (box.current) box.current.scrollTop = 0; }}>Back to top</button>
        <label>Speed <input type="range" min={10} max={140} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} /></label>
        <label>Size <input type="range" min={24} max={84} value={size} onChange={(e) => setSize(Number(e.target.value))} /></label>
        <label><input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} /> Mirror</label>
        <span className="rs-prompter-hint">Space starts and pauses, Esc closes</span>
        <button type="button" className="btn" onClick={onClose}><X size={15} /> Close</button>
      </div>
      <div ref={box} className="rs-prompter-text tamil" style={{ fontSize: size, transform: mirror ? "scaleX(-1)" : undefined }} onWheel={() => { pos.current = 0; }}>
        <div className="rs-prompter-pad" />
        {hooks.map((h, i) => (
          <div key={`h${i}`} className="rs-prompter-hook"><small>Other hook {i + 1}</small><p>{h}</p></div>
        ))}
        {hooks.length ? <small className="rs-prompter-mark">Script</small> : null}
        {paragraphs.map((p, i) => <p key={i}>{p}</p>)}
        <div className="rs-prompter-pad" />
      </div>
      <div className="rs-prompter-line" />
    </div>
  );
}
