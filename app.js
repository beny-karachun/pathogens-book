// Two books, one place. book.json holds pairs of places that are the same spot in both books
// (every section, task and question). A place = page index from 0 + the part of that page above it.
import * as lib from "./vendor/pdf.min.js";
const pdf = lib.getDocument ? lib : globalThis.pdfjsLib;
pdf.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const KEY = "pathogens-book";
const frames = { a: $("#fa"), b: $("#fb") };
const docs = {};
const narrow = matchMedia("(max-width:900px)");
let data, now = "a", turn = 0;

// ---- places
const LINE = 12;   // the reader's line: a little under the top edge of the frame
function placeOf(frame) {
  const y = frame.getBoundingClientRect().top + LINE;
  const sheets = frame.children;
  let lo = 0, hi = sheets.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sheets[m].getBoundingClientRect().bottom <= y) lo = m + 1; else hi = m; }
  const box = sheets[lo]?.getBoundingClientRect();
  return box ? lo + Math.min(Math.max((y - box.top) / box.height, 0), 0.9999) : 0;
}
function goTo(frame, place) {
  const n = Math.min(Math.floor(place), frame.children.length - 1), box = frame.children[n].getBoundingClientRect();
  frame.scrollTop += box.top + (place - n) * box.height - frame.getBoundingClientRect().top - LINE;
}
function sameSpot(place, from, to) {
  const i = from === "a" ? 0 : 1, all = data.marks;
  let k = 0;
  while (k + 1 < all.length && all[k + 1][i] <= place + 0.0005) k += 1;
  const end = [data.files.a.pages, data.files.b.pages];
  const a = all[k], b = all[k + 1] || end;
  const part = Math.min(Math.max((place - a[i]) / (b[i] - a[i]), 0), 1);
  return Math.min(a[1 - i] + part * (b[1 - i] - a[1 - i]), end[1 - i] - 0.001);
}

// ---- pages
const pixels = (sheet) => Math.min(3600, Math.round(sheet.clientWidth * Math.min(Math.max(devicePixelRatio || 1, 2), 3)));
async function draw(book, sheet) {
  const px = pixels(sheet);
  if (sheet.dataset.px === String(px) || sheet.dataset.busy) return;
  sheet.dataset.busy = "1";
  try {
    const doc = await docs[book];
    const page = await doc.getPage(Number(sheet.dataset.n));
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: px / base.width });
    const canvas = el("canvas");
    canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    const links = (await page.getAnnotations()).filter((a) => a.subtype === "Link" && a.dest).map((a) => {
      const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(a.rect);
      const link = el("a"); link.href = "#"; link.setAttribute("aria-label", "מעבר לעמוד הזה בספר");
      link.onclick = async (event) => {
        event.preventDefault();
        const dest = typeof a.dest === "string" ? await doc.getDestination(a.dest) : a.dest;
        goTo(frames[book], typeof dest[0] === "number" ? dest[0] : await doc.getPageIndex(dest[0]));
      };
      const pc = (v, all) => `${(v / all) * 100}%`;
      Object.assign(link.style, { left: pc(Math.min(x1, x2), viewport.width), top: pc(Math.min(y1, y2), viewport.height), width: pc(Math.abs(x2 - x1), viewport.width), height: pc(Math.abs(y2 - y1), viewport.height) });
      return link;
    });
    if (sheet.dataset.near) { sheet.replaceChildren(canvas, ...links); sheet.dataset.px = String(px); }
  } catch (error) { console.warn(error); }
  finally { delete sheet.dataset.busy; if (sheet.dataset.near && sheet.dataset.px && sheet.dataset.px !== String(pixels(sheet))) draw(book, sheet); }
}
function layOut(book) {
  const frame = frames[book], total = data.files[book].pages;
  frame.replaceChildren(...Array.from({ length: total }, (_, i) => {
    const sheet = el("div", "sheet"); sheet.dataset.n = i + 1; sheet.setAttribute("role", "group"); sheet.setAttribute("aria-label", `עמוד ${i + 1} מתוך ${total}`); return sheet;
  }));
  const watch = new IntersectionObserver((seen) => {
    for (const { isIntersecting, target } of seen) {
      if (isIntersecting) { target.dataset.near = "1"; draw(book, target); }
      else { delete target.dataset.near; delete target.dataset.px; target.replaceChildren(); }
    }
  }, { root: frame, rootMargin: "80% 0px" });
  [...frame.children].forEach((s) => watch.observe(s));
}
// The file is read in pieces: only the pages near the screen are fetched.
const open = (book) => docs[book] ||= pdf.getDocument({ url: data.files[book].url, rangeChunkSize: 1 << 18, disableAutoFetch: true, disableStream: true, isEvalSupported: false }).promise;
const inView = (frame) => { const top = Math.floor(placeOf(frame)); return [frame.children[top], frame.children[top + 1]].filter(Boolean); };

// ---- the switch: the other book is moved to the same spot and drawn first, then shown
async function show(book) {
  if (book === now) return;
  const mine = ++turn, from = now, place = sameSpot(placeOf(frames[from]), from, book);
  now = book;
  for (const b of document.querySelectorAll(".switch button")) b.setAttribute("aria-pressed", String(b.dataset.book === book));
  goTo(frames[book], place);
  const wait = setTimeout(() => { if (mine === turn) say("רגע…"); }, 350);
  try {
    await open(book);
    const ready = inView(frames[book]);
    ready.forEach((s) => { s.dataset.near = "1"; draw(book, s); });
    for (let i = 0; i < 80 && mine === turn && ready.some((s) => !s.firstChild); i += 1) await new Promise((go) => setTimeout(go, 50));
  } catch { if (mine === turn) return clearTimeout(wait), say("הספר לא נטען. בדקו את החיבור ונסו שוב, או הורידו אותו בכפתור למעלה."); }
  finally { clearTimeout(wait); }
  if (mine !== turn) return;
  goTo(frames[book], place);
  for (const k of ["a", "b"]) { frames[k].classList.toggle("on", k === book); frames[k].tabIndex = k === book ? 0 : -1; }
  say(""); follow();
}
function say(text) { $("#note").textContent = text; $("#note").hidden = !text; }

// ---- where am I
let timer = 0, early = 0;
// while the reader rests on a page, the other book is moved to the same spot and drawn, so the switch is at once
function prepare() {
  const other = now === "a" ? "b" : "a";
  goTo(frames[other], sameSpot(placeOf(frames[now]), now, other));
}
function follow() {
  clearTimeout(early); early = setTimeout(prepare, 350);
  const i = now === "a" ? 0 : 1, place = placeOf(frames[now]);
  let mark = "", lesson = null, part = null;
  for (const l of data.lessons) for (const p of l.parts) if (p[now] <= place + 0.0005) { lesson = l; part = p; }
  for (const m of data.marks) if (m[i] <= place + 0.02) mark = part && m[i] >= part[now] ? m[2] || mark : "";
  const where = $("#where");
  where.replaceChildren();
  if (lesson) {
    where.append(el("b", "", lesson.n ? `שיעור ${lesson.n}` : lesson.title), ` · ${[lesson.n ? (part === lesson.parts[0] ? "השיעור" : "תרגול") : "", mark].filter(Boolean).join(" · ")}`);
  }
  where.append(`${lesson ? " · " : ""}עמוד ${Math.floor(place) + 1} מתוך ${data.files[now].pages}`);
  for (const b of document.querySelectorAll("#toc [data-a]")) b.setAttribute("aria-current", String(part && +b.dataset.a === part.a));
  for (const li of $("#list").children) li.classList.toggle("now", li.dataset.k === String(data.lessons.indexOf(lesson)));
  $("#save").href = data.files[now].url.split("?")[0];
  $("#save").setAttribute("aria-label", now === "a" ? "הורדת ספר הלימוד" : "הורדת ספר הפתרונות");
  $("#save").title = `PDF, ${data.files[now].mb} MB`;
  try { localStorage.setItem(KEY, JSON.stringify({ book: now, place, v: data.files[now].url })); } catch {}
}
function menu(openIt) {
  document.body.classList.toggle("closed", !openIt);
  $("#menu").setAttribute("aria-expanded", String(openIt));
}

async function start() {
  data = await (await fetch("book.json", { cache: "no-cache" })).json();
  $("#list").append(...data.lessons.map((l, k) => {
    const li = el("li"); li.dataset.k = k;
    const t = el("div", "t"); t.append(el("span", "n", l.n || "★"), el("span", "", l.title.replace(/[*$]/g, "")));
    const p = el("div", "p");
    l.parts.forEach((part, i) => {
      const b = el("button", "", l.n ? ["השיעור", "תרגול"][i] : "למבחן"); b.type = "button"; b.dataset.a = part.a;
      b.setAttribute("aria-label", `${l.n ? `שיעור ${l.n}, ` : ""}${b.textContent}`);
      b.onclick = () => { goTo(frames[now], part[now]); if (narrow.matches) menu(false); follow(); };
      p.append(b);
    });
    li.append(t, p); return li;
  }));
  menu(!narrow.matches);
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (saved?.book === "b") { now = "b"; frames.a.classList.remove("on"); frames.b.classList.add("on"); frames.a.tabIndex = -1; frames.b.tabIndex = 0; for (const b of document.querySelectorAll(".switch button")) b.setAttribute("aria-pressed", String(b.dataset.book === "b")); }
  layOut("a"); layOut("b");
  if (saved && saved.v === data.files[now].url) goTo(frames[now], saved.place);
  for (const k of ["a", "b"]) frames[k].addEventListener("scroll", () => { if (k !== now) return; clearTimeout(timer); timer = setTimeout(follow, 90); }, { passive: true });
  // a changed width (a turned tablet, the menu opened): same place, sharp pages
  let width = frames.a.clientWidth, held = null, again = 0;
  new ResizeObserver(() => {
    if (frames.a.clientWidth === width) return;
    width = frames.a.clientWidth; goTo(frames[now], held ?? 0);
    clearTimeout(again); again = setTimeout(() => { for (const k of ["a", "b"]) for (const s of frames[k].children) if (s.dataset.near) draw(k, s); }, 200);
  }).observe(frames.a);
  const hold = () => { if (frames.a.clientWidth === width) held = placeOf(frames[now]); requestAnimationFrame(hold); };
  hold();
  for (const b of document.querySelectorAll(".switch button")) b.onclick = () => show(b.dataset.book);
  $("#menu").onclick = () => menu(document.body.classList.contains("closed"));
  $("#shade").onclick = () => menu(false);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && narrow.matches) menu(false); });
  follow();
  await open(now); say("");
  open(now === "a" ? "b" : "a").catch(() => {});   // the other book is ready before the first switch
}
start().catch((error) => { console.error(error); say("הספר לא נטען. נסו לרענן את העמוד."); });
