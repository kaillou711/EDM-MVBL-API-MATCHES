// Version "semaine seulement" : à utiliser avec index-semaine.html et style.css
const CLUB = "LANNOY"; // identique à club_keyword dans config.json
const DATA_URL = "data/matches.json";

const fmtDM = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const fmtUpdated = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" });
const WEEK_SHORT = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];

const content = document.getElementById("content");
let BY_DAY = {};   // { "2026-12-19": [match, match], ... }
let ALL = [];
let weekStart = null; // le lundi de la semaine affichée

// ---------- Outils ----------
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const isUs = (name) => name.toUpperCase().includes(CLUB);

function ourScore(m) {
  return isUs(m.home) ? [m.score_home, m.score_away] : [m.score_away, m.score_home];
}

function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // recule jusqu'au lundi
  return x;
}

// Semaine de départ : la semaine en cours si elle a un match, sinon celle du prochain match
function initialWeek() {
  const now = new Date();
  const mon = mondayOf(now);
  const from = dayKey(mon);
  const to = dayKey(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6));
  if (ALL.some((m) => m.date.slice(0, 10) >= from && m.date.slice(0, 10) <= to)) return mon;
  const t = ALL.find((m) => m.date.slice(0, 10) >= dayKey(now)) || ALL[ALL.length - 1];
  return t ? mondayOf(new Date(t.date.slice(0, 10) + "T12:00")) : mon;
}

// ---------- Affichage ----------
function navButton(label, aria, onClick, className) {
  const b = el("button", className || "nav", label);
  b.type = "button";
  b.setAttribute("aria-label", aria);
  b.addEventListener("click", onClick);
  return b;
}

function goToWeek(deltaDays) {
  weekStart = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + deltaDays);
  showWeek();
}

// Un match = pastille du niveau + heure (le détail s'affiche au survol)
function weekMatch(m) {
  const box = el("div", "wm");
  const top = el("div", "wm-top");
  top.append(el("span", "chip", m.short || m.team || "Match"), el("span", "wm-time", m.date.slice(11, 16)));
  box.append(top);
  if (m.status === "played") {
    const [o, t] = ourScore(m);
    box.classList.add(o > t ? "won" : "lost"); // liseré vert ou rouge
  }
  box.title = m.home + " – " + m.away;
  return box;
}

function showWeek() {
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
  const todayKey = dayKey(new Date());

  const head = el("div", "cal-head");
  head.append(
    el("h2", "cal-title", "Semaine du " + fmtDM.format(days[0]) + " au " + fmtDM.format(days[6])),
    navButton("Aujourd’hui", "Revenir à la semaine en cours", () => { weekStart = mondayOf(new Date()); showWeek(); }, "nav today-btn"),
    navButton("‹", "Semaine précédente", () => goToWeek(-7)),
    navButton("›", "Semaine suivante", () => goToWeek(7))
  );

  const grid = el("div", "wk");
  days.forEach((d, i) => {
    const key = dayKey(d);
    const matches = BY_DAY[key] || [];
    const col = el("div", "wday" + (key < todayKey ? " past" : "") + (key === todayKey ? " today" : ""));

    const h = el("div", "wday-head");
    h.append(el("span", "", WEEK_SHORT[i]), el("span", "num", d.getDate()));

    const body = el("div", "wday-body");
    if (matches.length) matches.forEach((m) => body.append(weekMatch(m)));
    else body.append(el("div", "wday-none", "Pas de match"));

    col.append(h, body);
    grid.append(col);
  });

  const wrap = el("section", "cal");
  wrap.append(head, grid);
  content.replaceChildren(wrap);
}

// ---------- Démarrage ----------
async function main() {
  const updated = document.getElementById("updated");
  try {
    const res = await fetch(DATA_URL + "?t=" + Date.now());
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    updated.textContent = "Mis à jour le " + fmtUpdated.format(new Date(data.updated_at));

    ALL = data.matches.slice().sort((a, b) => a.date.localeCompare(b.date));
    ALL.forEach((m) => {
      const key = m.date.slice(0, 10); // "2026-12-19T20:00" -> "2026-12-19"
      (BY_DAY[key] = BY_DAY[key] || []).push(m);
    });

    weekStart = initialWeek();
    showWeek();
  } catch (err) {
    updated.textContent = "";
    content.append(el("p", "error", "Impossible de charger les matchs (" + err.message + ")."));
  }
}

main();
