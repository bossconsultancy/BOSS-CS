"use client";

/**
 * Reel Script Writer: hook-first scripts for Reels, Shorts, Facebook, TikTok, WhatsApp Status and YouTube,
 * in proper Tamil with every English word in brackets. Everything in the script can be edited.
 * Scripts are kept in this browser (IndexedDB). Export / Import file shares them with a teammate.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createStore, del, entries, get, set } from "idb-keyval";
import {
  ArrowDown, ArrowLeft, ArrowUp, BookOpen, Check, ClipboardCopy, Clock, Copy, Eye, FileDown, FileUp, Film, FolderOpen, Hash,
  ImagePlus, Lightbulb, Megaphone, Monitor, Music2, Pause, Play, Plus, Printer, Redo2, RefreshCw, Sparkles, Trash2,
  Type, Undo2, Wand2, X, LayoutTemplate,
} from "lucide-react";
import {
  DURATIONS, FORMATS, HOOK_LABELS, HOOK_STYLES, IDEAS, PLATFORMS, SECTIONS, SECTION_LABELS, TONES, blankDoc, bracketEnglish,
  durationSeconds, mapScript, retime, scriptStrings, scriptToText, baminiPieces, fromBaminiText, scriptToBaminiText, speakSeconds, unbracketed, uid,
  type Idea, type ReelDoc, type ReelInput, type ReelScript, type Scene, type SectionKind,
} from "@/lib/reel";
import { listProjects, loadProject } from "@/lib/storage";
import { getStatus, teamList, teamLoad } from "@/lib/teamApi";
import type { FlyerContent } from "@/lib/types";

const store = typeof window !== "undefined" ? createStore("boss-reel-scripts", "scripts") : undefined;
const LAST = "boss-reel-last";

/* ---------------- small building blocks ---------------- */

function Chips({ options, value, onChange, ta }: { options: { value: string; label: string; ta: string }[]; value: string; onChange: (v: string) => void; ta: boolean }) {
  return (
    <div className="rs-chips">
      {options.map((o) => (
        <button key={o.value} type="button" className={`rs-chip ${value === o.value ? "on" : ""}`} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {ta ? <span className="tamil">{o.ta}</span> : o.label}
        </button>
      ))}
    </div>
  );
}

/** Textarea that grows with its text. */
function Grow({ value, onChange, placeholder, className = "", big = false }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; big?: boolean }) {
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
      rows={1}
      className={`input rs-grow tamil ${big ? "big" : ""} ${className}`}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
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
 * Anything inside ( ) is English and stays in the normal font. The value stays Unicode Tamil.
 */
function BaminiField({ value, onChange, placeholder, className = "", big = false, onEnter, id }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; big?: boolean; onEnter?: () => void; id?: string }) {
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
      id={id}
      className={`input rs-grow rs-bam ${big ? "big" : ""} ${className}`}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      data-ph={placeholder || ""}
      onInput={onInput}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (onEnter) return onEnter();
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

function Lbl({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return <span className="rs-lbl">{icon}{children}</span>;
}

function TagsField({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [raw, setRaw] = useState(tags.map((t) => `#${t}`).join(" "));
  useEffect(() => {
    const parsed = raw.split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean);
    if (parsed.join(" ") !== tags.join(" ")) setRaw(tags.map((t) => `#${t}`).join(" "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tags]);
  return (
    <textarea
      className="input tamil"
      rows={2}
      value={raw}
      onChange={(e) => {
        setRaw(e.target.value);
        onChange(e.target.value.split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean));
      }}
    />
  );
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

async function shrinkImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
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
  const [askScene, setAskScene] = useState<number | null>(null);
  const [askText, setAskText] = useState("");
  const [revise, setRevise] = useState("");
  const [prompter, setPrompter] = useState(false);
  const [flyers, setFlyers] = useState<{ id: string; name: string; cloud: boolean }[] | null>(null);
  const [showIdeas, setShowIdeas] = useState(true);
  const [bamini, setBamini] = useState(true);
  useEffect(() => {
    try {
      setBamini(localStorage.getItem("boss-reel-typing") !== "unicode");
    } catch {}
  }, []);
  const setTyping = (b: boolean) => {
    setBamini(b);
    try {
      localStorage.setItem("boss-reel-typing", b ? "bamini" : "unicode");
    } catch {}
  };
  const importRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);

  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(""), 2200);
  };

  useEffect(() => {
    document.documentElement.classList.add("rs-page");
    return () => document.documentElement.classList.remove("rs-page");
  }, []);

  /* load the last script */
  useEffect(() => {
    (async () => {
      let d: ReelDoc | undefined;
      try {
        const id = localStorage.getItem(LAST);
        if (id && store) d = (await get(id, store)) as ReelDoc | undefined;
      } catch {}
      const start = d ? { ...d, input: { ...blankDoc().input, ...d.input } } : blankDoc();
      docRef.current = start;
      setDoc(start);
      setShowIdeas(!start.script);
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
    setAskScene(null);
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
  const L = (t: string, e: string) => (ta ? `${t} (${e})` : e);

  const setInput = <K extends keyof ReelInput>(k: K, v: ReelInput[K]) => change((d) => ({ ...d, input: { ...d.input, [k]: v } }), `in-${k}`);
  const setScript = (fn: (s: ReelScript) => ReelScript, key = "") => change((d) => (d.script ? { ...d, script: fn(d.script) } : d), key);
  const setScene = (i: number, patch: Partial<Scene>, key = "") =>
    setScript((s) => ({ ...s, scenes: s.scenes.map((x, j) => (j === i ? { ...x, ...patch } : x)) }), key);

  /* ---------- AI actions ---------- */

  const generate = async () => {
    setBusy("generate");
    setError("");
    try {
      const { script } = await api<{ script: ReelScript }>({ mode: "generate", input });
      change((d) => ({ ...d, script, videoPrompt: "", name: d.name === "Untitled reel script" || !d.script ? script.titles[0] || d.input.topic || d.name : d.name }));
      setShowIdeas(false);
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
      const { script } = await api<{ script: ReelScript }>({ mode: "revise", input: { ...input, imageDataUrl: "" }, script: sc, instruction });
      change((d) => ({ ...d, script }));
      setRevise("");
      flash("Updated");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const reviseScene = async (i: number) => {
    if (!sc || !askText.trim()) return;
    setBusy(`scene-${i}`);
    setError("");
    try {
      const { scene } = await api<{ scene: Scene }>({ mode: "revise", input: { ...input, imageDataUrl: "" }, script: sc, sceneIndex: i, instruction: askText });
      setScene(i, scene);
      setAskScene(null);
      setAskText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const buildPrompt = async () => {
    if (!sc) return;
    setBusy("prompt");
    setError("");
    try {
      const { prompt } = await api<{ prompt: string }>({ mode: "video-prompt", input: { ...input, imageDataUrl: "" }, script: sc });
      change((d) => ({ ...d, videoPrompt: prompt }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  /* ---------- library ---------- */

  const openLibrary = async () => {
    if (!store) return;
    const all = (await entries(store)) as [string, ReelDoc][];
    setLibrary(all.map(([, d]) => d).sort((a, b) => b.updatedAt - a.updatedAt));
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
      input: {
        ...d.input,
        sourceText: flyerToText(c),
        topic: d.input.topic || `${c.programName || project.name}: ${c.tagline || "படிப்பு அறிமுகம்"}`,
      },
    }));
    flash("Flyer details added");
  };

  const applyIdea = (idea: Idea) => {
    change((d) => ({ ...d, input: { ...d.input, ...idea.values, topic: idea.topic, audience: idea.audience } }));
    document.getElementById("rs-topic")?.focus();
  };

  /* ---------- derived ---------- */

  const target = durationSeconds(input.duration);
  const spoken = sc ? sc.scenes.reduce((n, s) => n + speakSeconds(s.dialogue, input.language), 0) : 0;
  const loose = sc && ta ? Array.from(new Set(scriptStrings(sc).flatMap(unbracketed))) : [];
  const text = sc ? scriptToText(doc) : "";
  const Field = ta && bamini ? BaminiField : Grow;
  const bam = ta && bamini;

  const copy = async (t: string, msg = "Copied") => {
    try {
      await navigator.clipboard.writeText(t);
      flash(msg);
    } catch {
      setError("Copy did not work in this browser. Select the text and copy it instead.");
    }
  };

  const quick = [
    ["Shorter", "Make the whole script about 30% shorter. Keep the hook and the call to action."],
    ["Longer", "Make the script about 30% longer with one more useful point."],
    ["Stronger hook", "Write a much stronger, more surprising hook for the first 3 seconds, and update the first scene."],
    ["Simpler words", ta ? "Use simpler, everyday Tamil words that anyone understands. Still proper Tamil, no Tanglish." : "Use simpler, everyday words."],
    ["More emotional", "Make it warmer and more emotional, with a short real-life moment."],
    ["Lighter", "Add light, respectful humour, suitable for families."],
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
          <button type="button" className="btn" onClick={() => { replaceDoc(blankDoc()); setShowIdeas(true); }}><Plus size={15} /> New</button>
          <button type="button" className="btn" onClick={openLibrary}><FolderOpen size={15} /> My scripts</button>
          <a className="btn" href="/flyers" title="Flyers"><LayoutTemplate size={15} /> Flyers</a>
          <a className="btn" href="/booklet" title="The 40 page Tamil company profile"><BookOpen size={15} /> Booklet</a>
          <span className="sep" />
          <button type="button" className="btn primary" disabled={!sc} onClick={() => copy(text)}><ClipboardCopy size={15} /> Copy script</button>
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
            <div className={`card ${showIdeas ? "open" : ""}`}>
              <div className="card-head">
                <button type="button" className="card-toggle" onClick={() => setShowIdeas(!showIdeas)} aria-expanded={showIdeas}>
                  <span className="chev">{showIdeas ? "▾" : "▸"}</span> Ideas to start from
                </button>
              </div>
              {showIdeas ? (
                <div className="card-body">
                  <div className="rs-ideas">
                    {IDEAS.map((idea) => (
                      <button key={idea.id} type="button" className="rs-idea" onClick={() => applyIdea(idea)} title={idea.topic}>
                        <span className="rs-idea-shot" style={{ background: `linear-gradient(135deg, ${idea.colors[0]}, ${idea.colors[1]})` }}>
                          <span className="rs-phone"><em>{idea.emoji}</em><b className="tamil">{idea.headline}</b></span>
                        </span>
                        <span className="rs-idea-title tamil">{idea.topic}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="card open">
              <div className="card-body">
                <label className="field">
                  <span className="field-label">Topic / idea <span>{ta ? <span className="tamil">தலைப்பு</span> : null}</span></span>
                  {bam ? (
                    <BaminiField id="rs-topic" className="boxed" value={input.topic} placeholder="Topic, typed in Bamini" onChange={(v) => setInput("topic", v)} />
                  ) : (
                    <textarea id="rs-topic" className="input tamil" rows={2} value={input.topic} placeholder={ta ? "எ.கா. தனிப்பட்ட ஆதரவுப் பணியாளர் (PSW) படிப்பு ஏன் நல்ல தேர்வு" : "e.g. Why the PSW course is a smart career move"} onChange={(e) => setInput("topic", e.target.value)} />
                  )}
                </label>

                <div className="field">
                  <span className="field-label">Script language</span>
                  <div className="rs-chips">
                    <button type="button" className={`rs-chip ${ta ? "on" : ""}`} onClick={() => setInput("language", "ta")}>Tamil</button>
                    <button type="button" className={`rs-chip ${!ta ? "on" : ""}`} onClick={() => setInput("language", "en")}>English</button>
                  </div>
                  {ta ? (
                    <>
                      <div className="rs-chips">
                        <button type="button" className={`rs-chip ${input.tamilStyle === "formal" ? "on" : ""}`} onClick={() => setInput("tamilStyle", "formal")}>Proper written Tamil</button>
                        <button type="button" className={`rs-chip ${input.tamilStyle === "spoken" ? "on" : ""}`} onClick={() => setInput("tamilStyle", "spoken")}>Natural spoken Tamil</button>
                      </div>
                      <div className="rs-chips">
                        <span className="field-label" style={{ alignSelf: "center" }}>Typing</span>
                        <button type="button" className={`rs-chip ${bamini ? "on" : ""}`} onClick={() => setTyping(true)}>Bamini</button>
                        <button type="button" className={`rs-chip ${!bamini ? "on" : ""}`} onClick={() => setTyping(false)}>Unicode</button>
                      </div>
                      <span className="field-hint">Proper Tamil, no Tanglish. Every English word is put in brackets, for example <span className="tamil">கணினி (Computer)</span>.</span>
                    </>
                  ) : null}
                </div>

                <div className="field"><span className="field-label">Script type</span><Chips options={FORMATS} value={input.format || "talking"} onChange={(v) => setInput("format", v)} ta={false} /></div>
                <div className="field"><span className="field-label">Platform</span><Chips options={PLATFORMS} value={input.platform} onChange={(v) => setInput("platform", v)} ta={false} /></div>
                <div className="field"><span className="field-label">Length</span><Chips options={DURATIONS} value={input.duration} onChange={(v) => setInput("duration", v)} ta={false} /></div>
                <div className="field"><span className="field-label">Tone</span><Chips options={TONES} value={input.tone} onChange={(v) => setInput("tone", v)} ta={false} /></div>
                <div className="field"><span className="field-label">Hook style</span><Chips options={HOOK_STYLES} value={input.hookStyle} onChange={(v) => setInput("hookStyle", v)} ta={false} /></div>

                <label className="field">
                  <span className="field-label">Scenes you want (optional)</span>
                  {bam ? <BaminiField className="boxed" value={input.scenePlan || ""} placeholder="One scene per line, typed in Bamini" onChange={(v) => setInput("scenePlan", v)} /> : <textarea className="input tamil" rows={4} value={input.scenePlan || ""} placeholder={ta ? "ஒரு வரிக்கு ஒரு காட்சி, எ.கா.\nமாவு பிசைதல்\nமேல் பொருட்கள் சேர்த்தல்\nஅடுப்பில் சுடுதல்\nஇறுதிக் காட்சி" : "One scene per line, e.g.\nMaking the dough\nAdding toppings\nBaking\nThe final reveal"} onChange={(e) => setInput("scenePlan", e.target.value)} />}
                  <span className="field-hint">The script follows these in order, after the hook. Leave empty and the AI plans the scenes.</span>
                </label>
                <label className="field">
                  <span className="field-label">Who is it for?</span>
                  {bam ? <BaminiField className="boxed one" value={input.audience} placeholder="Who it is for, typed in Bamini" onChange={(v) => setInput("audience", v)} /> : <input className="input tamil" value={input.audience} placeholder={ta ? "எ.கா. கனடாவில் வேலை தேடும் தமிழர்கள்" : "e.g. Tamil newcomers in Canada looking for work"} onChange={(e) => setInput("audience", e.target.value)} />}
                </label>
                <label className="field">
                  <span className="field-label">Key message</span>
                  {bam ? <BaminiField className="boxed" value={input.keyMessage} placeholder="Key message, typed in Bamini" onChange={(v) => setInput("keyMessage", v)} /> : <textarea className="input tamil" rows={2} value={input.keyMessage} placeholder={ta ? "பார்ப்பவர் நினைவில் வைக்க வேண்டிய ஒரு செய்தி" : "The one thing viewers should remember"} onChange={(e) => setInput("keyMessage", e.target.value)} />}
                </label>
              </div>
            </div>

            <div className="card open">
              <div className="card-body">
                <span className="h3">Reference material</span>
                <span className="field-hint">The script only uses facts from here. Nothing is made up.</span>
                <div className="field">
                  <span className="field-label">Use a flyer</span>
                  <select className="input" value="" onFocus={() => flyers === null && loadFlyers()} onMouseDown={() => flyers === null && loadFlyers()} onChange={(e) => e.target.value && pickFlyer(e.target.value)}>
                    <option value="">{flyers === null ? "Choose a flyer…" : flyers.length ? "Choose a flyer…" : "No saved flyers yet"}</option>
                    {(flyers || []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </div>
                <label className="field">
                  <span className="field-label">Paste course details, a web page or notes</span>
                  <textarea className="input tamil" rows={5} value={input.sourceText} onChange={(e) => setInput("sourceText", e.target.value)} />
                </label>
                <label className="field">
                  <span className="field-label">Reference video link</span>
                  <input className="input" value={input.videoUrl} placeholder="https://www.instagram.com/reel/…" onChange={(e) => setInput("videoUrl", e.target.value)} />
                  <span className="field-hint">Noted for context. The AI cannot watch the video.</span>
                </label>
                <input ref={imageRef} type="file" accept="image/*" hidden onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    setInput("imageDataUrl", await shrinkImage(f));
                  } catch {
                    setError("Could not read that image.");
                  }
                }} />
                {input.imageDataUrl ? (
                  <div className="rs-thumb">
                    <img src={input.imageDataUrl} alt="" />
                    <button type="button" className="btn small" onClick={() => setInput("imageDataUrl", "")}><X size={14} /> Remove image</button>
                  </div>
                ) : (
                  <button type="button" className="btn small" onClick={() => imageRef.current?.click()}><ImagePlus size={14} /> Add a reference image</button>
                )}
              </div>
            </div>

            <button type="button" className="btn primary wide" disabled={busy === "generate" || (input.topic.trim().length < 3 && input.sourceText.trim().length < 20)} onClick={generate}>
              {busy === "generate" ? <RefreshCw size={16} className="spin" /> : <Sparkles size={16} />}
              {busy === "generate" ? "Writing the script…" : sc ? "Write a new script" : "Write the script"}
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
              <Film size={36} />
              <h2>Hook-first scripts for Reels, Shorts and more</h2>
              <p className="tamil">தலைப்பைத் தட்டச்சு செய்யுங்கள் அல்லது ஒரு யோசனையைத் தேர்ந்தெடுங்கள். முதல் 3 விநாடியில் ஈர்ப்பு, காட்சிக்குக் காட்சி பேச்சு, திரை எழுத்து, துணைக் காட்சி (B-roll), அழைப்பு (CTA), விளக்கம் (Caption), குறிச்சொற்கள் (Hashtags) அனைத்தும் கிடைக்கும்.</p>
              <p>Pick a topic or an idea on the left and press <b>Write the script</b>. You get the hook, scene by scene voice-over, on-screen text, visuals and B-roll, the call to action, a caption and hashtags. Every line can be edited.</p>
            </div>
          ) : (
            <div className="rs-doc rs-wide">
              {/* status */}
              <div className="rs-status no-print">
                {ta ? (
                  <span className="rs-typing" title="Bamini: type with the Bamini keyboard. Unicode: type normal Unicode Tamil.">
                    Typing
                    <button type="button" className={`rs-chip ${bamini ? "on" : ""}`} onClick={() => setTyping(true)}>Bamini</button>
                    <button type="button" className={`rs-chip ${!bamini ? "on" : ""}`} onClick={() => setTyping(false)}>Unicode</button>
                  </span>
                ) : null}
                <span className="pill">{PLATFORMS.find((p) => p.value === input.platform)?.label}</span>
                <span className={`pill ${Math.abs(spoken - target) <= Math.max(5, target * 0.2) ? "ok" : "bad"}`} title="Estimated from the number of spoken words">
                  <Clock size={13} /> about {spoken}s spoken, target {target}s
                </span>
                {ta ? (
                  loose.length ? (
                    <span className="pill bad rs-loose" title={loose.join(", ")}>
                      {loose.length} English {loose.length === 1 ? "word" : "words"} outside brackets: {loose.slice(0, 3).join(", ")}{loose.length > 3 ? "…" : ""}
                      <button type="button" className="icon-btn" onClick={() => setScript((s) => mapScript(s, bracketEnglish))}>Fix</button>
                    </span>
                  ) : (
                    <span className="pill ok"><Check size={13} /> All English words are in brackets</span>
                  )
                ) : null}
              </div>

              {/* revise all */}
              <div className="card rs-revise no-print">
                <div className="card-body">
                  <span className="rs-lbl"><Wand2 size={14} /> Change the whole script</span>
                  <div className="rs-chips">
                    {quick.map(([label, ins]) => (
                      <button key={label} type="button" className="rs-chip" disabled={!!busy} onClick={() => reviseAll(ins)}>{label}</button>
                    ))}
                  </div>
                  <div className="rs-ask">
                    {bam ? <BaminiField className="boxed one" value={revise} placeholder="Say what to change, typed in Bamini" onChange={setRevise} onEnter={() => reviseAll(revise)} /> : <input className="input tamil" value={revise} placeholder={ta ? "உங்கள் மாற்றத்தை எழுதுங்கள், எ.கா. கட்டண உதவி பற்றியும் சொல்" : "Say what to change, e.g. mention the evening classes"} onChange={(e) => setRevise(e.target.value)} onKeyDown={(e) => e.key === "Enter" && reviseAll(revise)} />}
                    <button type="button" className="btn primary" disabled={!!busy || !revise.trim()} onClick={() => reviseAll(revise)}>
                      {busy === "revise" ? <RefreshCw size={15} className="spin" /> : <Sparkles size={15} />} Change
                    </button>
                  </div>
                </div>
              </div>

              {/* cover */}
              <section className="rs-cover">
                <div className="rs-lbl"><Type size={14} /> {L("தலைப்புகள்", "Titles / cover text")}</div>
                {sc.titles.map((t, i) => (
                  <div key={i} className="rs-title-row">
                    <button type="button" className={`rs-pick ${i === 0 ? "on" : ""}`} title="Use as the main title" onClick={() => setScript((s) => ({ ...s, titles: [s.titles[i], ...s.titles.filter((_, j) => j !== i)] }))}>
                      {i === 0 ? <Check size={13} /> : String(i + 1).padStart(2, "0")}
                    </button>
                    <Field value={t} big={i === 0} onChange={(v) => setScript((s) => ({ ...s, titles: s.titles.map((x, j) => (j === i ? v : x)) }), `title-${i}`)} />
                    <button type="button" className="icon-btn no-print" aria-label="Remove title" onClick={() => setScript((s) => ({ ...s, titles: s.titles.filter((_, j) => j !== i) }))}><X size={13} /></button>
                  </div>
                ))}
                <button type="button" className="btn small no-print" onClick={() => setScript((s) => ({ ...s, titles: [...s.titles, ""] }))}><Plus size={13} /> Add a title</button>

                <div className="rs-hook">
                  <div className="rs-lbl">
                    <Megaphone size={14} /> {L("ஈர்ப்பு", "Hook")} · {ta ? HOOK_LABELS[sc.hook.type] || sc.hook.type : sc.hook.type.replace("_", " ")}
                  </div>
                  <Field big value={sc.hook.text} onChange={(v) => setScript((s) => ({ ...s, hook: { ...s.hook, text: v } }), "hook")} />
                  <span className="field-hint">The first 3 seconds. The first scene below is what is actually said.</span>
                </div>
              </section>

              {/* scenes */}
              <section className="rs-scenes">
                <div className="rs-scenes-head">
                  <span className="rs-lbl"><Film size={14} /> {L("காட்சிகள்", "Scenes")} · {sc.scenes.length}</span>
                  <button type="button" className="btn small no-print" onClick={() => setScript((s) => ({ ...s, scenes: retime(s.scenes, input.language) }))} title="Set every start time from how long each line takes to say">
                    <Clock size={13} /> Re-time from speech
                  </button>
                </div>

                {sc.scenes.map((s, i) => {
                  const lab = SECTION_LABELS[s.section] || SECTION_LABELS.point;
                  return (
                    <div key={s.id} className="rs-scene">
                      <div className="rs-scene-top">
                        <span className="rs-num">{i + 1}</span>
                        <input className="input rs-time" value={s.time} aria-label="Start time" onChange={(e) => setScene(i, { time: e.target.value }, `time-${s.id}`)} />
                        <select className={`input rs-sec t-${lab.tone}`} value={s.section} onChange={(e) => setScene(i, { section: e.target.value as SectionKind })}>
                          {SECTIONS.map((k) => <option key={k} value={k}>{SECTION_LABELS[k].en}</option>)}
                        </select>
                        <span className="rs-secs" title="Time to say this line">~{speakSeconds(s.dialogue, input.language)}s</span>
                        <div className="row-actions no-print">
                          <button type="button" className="icon-btn" title="Ask AI to change this scene" onClick={() => { setAskScene(askScene === i ? null : i); setAskText(""); }}><Wand2 size={14} /></button>
                          <button type="button" className="icon-btn" title="Move up" disabled={i === 0} onClick={() => setScript((x) => { const a = [...x.scenes]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; return { ...x, scenes: a }; })}><ArrowUp size={14} /></button>
                          <button type="button" className="icon-btn" title="Move down" disabled={i === sc.scenes.length - 1} onClick={() => setScript((x) => { const a = [...x.scenes]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; return { ...x, scenes: a }; })}><ArrowDown size={14} /></button>
                          <button type="button" className="icon-btn" title="Duplicate" onClick={() => setScript((x) => { const a = [...x.scenes]; a.splice(i + 1, 0, { ...s, id: uid() }); return { ...x, scenes: a }; })}><Copy size={14} /></button>
                          <button type="button" className="icon-btn" title="Delete scene" onClick={() => setScript((x) => ({ ...x, scenes: x.scenes.filter((_, j) => j !== i) }))}><Trash2 size={14} /></button>
                        </div>
                      </div>

                      {askScene === i ? (
                        <div className="rs-ask no-print">
                          {bam ? <BaminiField className="boxed one" value={askText} placeholder="What should change in this scene? (Bamini)" onChange={setAskText} onEnter={() => reviseScene(i)} /> : <input autoFocus className="input tamil" value={askText} placeholder={ta ? "இந்தக் காட்சியில் என்ன மாற்ற வேண்டும்?" : "What should change in this scene?"} onChange={(e) => setAskText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && reviseScene(i)} />}
                          <button type="button" className="btn primary" disabled={!!busy || !askText.trim()} onClick={() => reviseScene(i)}>
                            {busy === `scene-${i}` ? <RefreshCw size={15} className="spin" /> : <Sparkles size={15} />} Change
                          </button>
                        </div>
                      ) : null}

                      <div className="rs-field"><Lbl icon={<Megaphone size={12} />}>{L("பேச்சு", "Voice-over")}</Lbl><Field big value={s.dialogue} onChange={(v) => setScene(i, { dialogue: v }, `dlg-${s.id}`)} /></div>
                      <div className="rs-grid">
                        <div className="rs-field"><Lbl icon={<Type size={12} />}>{L("திரை எழுத்து", "On-screen text")}</Lbl><Field value={s.onScreenText} onChange={(v) => setScene(i, { onScreenText: v }, `ost-${s.id}`)} /></div>
                        <div className="rs-field"><Lbl icon={<Eye size={12} />}>{L("காட்சி", "Visual")}</Lbl><Field value={s.visual} onChange={(v) => setScene(i, { visual: v }, `vis-${s.id}`)} /></div>
                        <div className="rs-field"><Lbl icon={<Film size={12} />}>{L("துணைக் காட்சி", "B-roll")}</Lbl><Field value={s.broll} placeholder="—" onChange={(v) => setScene(i, { broll: v }, `br-${s.id}`)} /></div>
                      </div>
                      <button type="button" className="rs-insert no-print" title="Add a scene here" onClick={() => setScript((x) => { const a = [...x.scenes]; a.splice(i + 1, 0, { id: uid(), time: s.time, section: "point", dialogue: "", onScreenText: "", visual: "", broll: "" }); return { ...x, scenes: a }; })}>
                        <Plus size={12} /> Add scene
                      </button>
                    </div>
                  );
                })}
                {!sc.scenes.length ? (
                  <button type="button" className="btn small" onClick={() => setScript((x) => ({ ...x, scenes: [{ id: uid(), time: "0:00", section: "hook", dialogue: "", onScreenText: "", visual: "", broll: "" }] }))}><Plus size={13} /> Add scene</button>
                ) : null}
              </section>

              {/* cta + caption + tags */}
              <section className="rs-cta">
                <div className="rs-lbl light"><Megaphone size={14} /> {L("அழைப்பு", "Call to action")}</div>
                <Field big className="on-dark" value={sc.cta} onChange={(v) => setScript((s) => ({ ...s, cta: v }), "cta")} />
              </section>

              <section className="rs-box">
                <div className="rs-lbl"><ClipboardCopy size={14} /> {L("பதிவு விளக்கம்", "Post caption")}
                  <button type="button" className="icon-btn no-print rs-right" onClick={() => copy(`${sc.caption}\n\n${sc.hashtags.map((h) => `#${h}`).join(" ")}`)}><Copy size={13} /> Copy with hashtags</button>
                </div>
                <Field value={sc.caption} onChange={(v) => setScript((s) => ({ ...s, caption: v }), "caption")} />
                <div className="rs-lbl"><Hash size={14} /> {L("குறிச்சொற்கள்", "Hashtags")}</div>
                <TagsField tags={sc.hashtags} onChange={(t) => setScript((s) => ({ ...s, hashtags: t }), "tags")} />
              </section>

              <div className="rs-two">
                <section className="rs-box">
                  <div className="rs-lbl"><Music2 size={14} /> {L("பின்னணி இசை", "Music")}</div>
                  <Field value={sc.music} onChange={(v) => setScript((s) => ({ ...s, music: v }), "music")} />
                </section>
                <section className="rs-box">
                  <div className="rs-lbl"><Lightbulb size={14} /> {L("பார்வையாளரைத் தக்கவைக்கும் உத்திகள்", "Retention notes")}</div>
                  <Field value={sc.notes} onChange={(v) => setScript((s) => ({ ...s, notes: v }), "notes")} />
                </section>
              </div>

              {/* video prompt */}
              <section className="rs-box no-print">
                <div className="rs-lbl"><Film size={14} /> AI video prompt (Veo, Sora, Kling, Runway)
                  {doc.videoPrompt ? <button type="button" className="icon-btn rs-right" onClick={() => copy(doc.videoPrompt)}><Copy size={13} /> Copy</button> : null}
                </div>
                <span className="field-hint">Turns the scenes into one detailed prompt, in English because video tools work best in English.</span>
                {doc.videoPrompt ? (
                  <textarea className="input" rows={10} value={doc.videoPrompt} onChange={(e) => change((d) => ({ ...d, videoPrompt: e.target.value }), "vp")} />
                ) : null}
                <button type="button" className="btn small" disabled={!!busy} onClick={buildPrompt}>
                  {busy === "prompt" ? <RefreshCw size={14} className="spin" /> : <Wand2 size={14} />} {doc.videoPrompt ? "Build again" : "Build the video prompt"}
                </button>
              </section>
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
                  const copyDoc = { ...blankDoc(), ...d, id: uid(), updatedAt: Date.now() };
                  replaceDoc(copyDoc);
                  setLibrary(null);
                } catch {
                  setError("That file is not a reel script.");
                }
              }} />
            </div>
            <ul className="lib-list">
              {library.map((d) => (
                <li key={d.id} className={d.id === doc.id ? "current" : ""}>
                  <button type="button" className="lib-open" onClick={() => { replaceDoc(d); setShowIdeas(!d.script); setLibrary(null); }}>
                    <span className="lib-swatch rs-swatch"><Film size={14} /></span>
                    <span><b className="tamil">{d.name}</b><small>{new Date(d.updatedAt).toLocaleString()} · {PLATFORMS.find((p) => p.value === d.input.platform)?.label} · {d.input.duration}</small></span>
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
              ))}
              {!library.length ? <li className="note">No saved scripts yet.</li> : null}
            </ul>
          </div>
        </div>
      ) : null}

      {prompter && sc ? <Teleprompter script={sc} onClose={() => setPrompter(false)} /> : null}
      {toast ? <div className="toast">{toast}</div> : null}

      {/* print version: a clean shooting sheet */}
      {sc ? (
        <div className="rs-print">
          <h1>{sc.titles[0] || doc.name}</h1>
          <p><b>{L("ஈர்ப்பு", "Hook")}:</b> {sc.hook.text}</p>
          <table>
            <thead><tr><th>#</th><th>{ta ? "நேரம்" : "Time"}</th><th>{L("பேச்சு", "Voice-over")}</th><th>{L("திரை எழுத்து", "On-screen")}</th><th>{L("காட்சி", "Visual")} / B-roll</th></tr></thead>
            <tbody>
              {sc.scenes.map((s, i) => (
                <tr key={s.id}>
                  <td>{i + 1}</td>
                  <td>{s.time}<br /><small>{ta ? SECTION_LABELS[s.section]?.ta : SECTION_LABELS[s.section]?.en}</small></td>
                  <td>{s.dialogue}</td>
                  <td>{s.onScreenText}</td>
                  <td>{s.visual}{s.broll ? <><br /><small>B-roll: {s.broll}</small></> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p><b>{L("அழைப்பு", "CTA")}:</b> {sc.cta}</p>
          <p><b>{L("பதிவு விளக்கம்", "Caption")}:</b> {sc.caption}</p>
          <p>{sc.hashtags.map((h) => `#${h}`).join(" ")}</p>
          {sc.music ? <p><b>{L("இசை", "Music")}:</b> {sc.music}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------- teleprompter ---------------- */

function Teleprompter({ script, onClose }: { script: ReelScript; onClose: () => void }) {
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
        {script.scenes.map((s) => (
          <p key={s.id}>{s.dialogue}</p>
        ))}
        <div className="rs-prompter-pad" />
      </div>
      <div className="rs-prompter-line" />
    </div>
  );
}
