// Mot présent dans le nom de ton club (identique à club_keyword dans config.json)
const CLUB = "LANNOY";
const DATA_URL = "data/matches.json";

const fmtDate = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", //définie le style de la date exemple : lundi 1 janvier 00:00
});
const fmtUpdated = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" });

const isUs = (name) => name.toUpperCase().includes(CLUB);

// ---------- Outils ----------
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function whenLine(m, withDate = true) {
  const journee = m.journee ? " · Journée " + m.journee : "";
  if (withDate) return el("div", "when", fmtDate.format(new Date(m.date)) + journee);
  const line = el("div", "when");
  line.append(el("span", "code", teamCode(m)), document.createTextNode(" " + m.date.slice(11, 16) + journee));
  return line;
}

function teamsLine(m) {
  const line = el("div", "teams");
  line.append(
    el("span", isUs(m.home) ? "us" : "", m.home),
    document.createTextNode(" – "),
    el("span", isUs(m.away) ? "us" : "", m.away)
  );
  return line;
}

// ---------- Cartes ----------
function upcomingCard(m, isNext) {
  const card = el("div", "card" + (isNext ? " next" : ""));
  if (isNext) card.append(el("div", "label", "À L'AFFICHE"));
  card.append(whenLine(m, false), teamsLine(m));
  if (m.venue) card.append(el("div", "venue", m.venue));
  return card;
}

function resultCard(m) {
  const card = el("div", "card row");

  const left = el("div");
  left.append(whenLine(m, false), teamsLine(m));

  const ourSets = isUs(m.home) ? m.score_home : m.score_away;
  const theirSets = isUs(m.home) ? m.score_away : m.score_home;
  const right = el("div", "score " + (ourSets > theirSets ? "win" : "loss"), m.score_home + " – " + m.score_away);
  right.append(el("small", "", m.sets.map((s) => s[0] + "-" + s[1]).join("  ")));

  card.append(left, right);
  return card;
}

// ---------- Semaine ----------
// Code affiché dans la pastille, selon le "label" de l'équipe dans config.json
const TEAM_CODES = {
  "Pré-Nationale M": "SGA",
  // "M21": "M21F",
};
const fmtDM = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const WEEK_SHORT = ["L", "M", "M", "J", "V", "S", "D"];
let BY_DAY = {};      // { "2026-12-19": [match, match], ... }
let weekStart = null; // le lundi de la semaine affichée

const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());

function ourScore(m) {
  return isUs(m.home) ? [m.score_home, m.score_away] : [m.score_away, m.score_home];
}

function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // recule jusqu'au lundi
  return x;
}

// Semaine de départ : la semaine en cours si elle a un match, sinon celle du prochain match
function initialWeek(matches) {
  const all = matches.slice().sort((a, b) => a.date.localeCompare(b.date));
  const now = new Date();
  const mon = mondayOf(now);
  const from = dayKey(mon);
  const to = dayKey(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6));
  if (all.some((m) => m.date.slice(0, 10) >= from && m.date.slice(0, 10) <= to)) return mon;
  const t = all.find((m) => m.date.slice(0, 10) >= dayKey(now)) || all[all.length - 1];
  return t ? mondayOf(new Date(t.date.slice(0, 10) + "T12:00")) : mon;
}

function weekButton(label, aria, onClick) {
  const b = el("button", "sem-btn", label);
  b.type = "button";
  b.setAttribute("aria-label", aria);
  b.addEventListener("click", onClick);
  return b;
}

// Un match = pastille du niveau + heure (le détail s'affiche au survol)
function weekMatch(m) {
  const box = el("div", "sem-match");
  const top = el("div", "sem-top");
  top.append(el("span", "sem-chip", m.short || TEAM_CODES[m.team] || m.team || "Match"), el("span", "sem-time", m.date.slice(11, 16)));
  box.append(top);
  if (m.status === "played") {
    const [o, t] = ourScore(m);
    box.classList.add(o > t ? "won" : "lost"); // liseré vert ou rouge
  }
  box.title = m.home + " – " + m.away;
  return box;
}

// Titre de la semaine : le mois, ou les deux mois séparés d'un tiret si la semaine est à cheval
const fmtMonthName = new Intl.DateTimeFormat("fr-FR", { month: "long" });
function weekTitle(days) {
  const a = fmtMonthName.format(days[0]);
  const b = fmtMonthName.format(days[6]);
  return [...new Set([a, b])].map((n) => n.charAt(0).toUpperCase() + n.slice(1)).join(" – ");
}

function showWeek(wrap) {
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
  const todayKey = dayKey(new Date());
  const move = (n) => {
    weekStart = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + n);
    showWeek(wrap);
  };

  const head = el("div", "sem-head");
  head.append(
    el("h2", "sem-title", weekTitle(days)),
    weekButton("Aujourd’hui", "Revenir à la semaine en cours", () => { weekStart = mondayOf(new Date()); showWeek(wrap); }),
    weekButton("‹", "Semaine précédente", () => move(-7)),
    weekButton("›", "Semaine suivante", () => move(7))
  );

  const grid = el("div", "sem-grid");
  days.forEach((d, i) => {
    const key = dayKey(d);
    const matches = BY_DAY[key] || [];
    const col = el("div", "sem-day" + (key < todayKey ? " past" : "") + (key === todayKey ? " today" : ""));

    const h = el("div", "sem-dayhead");
    h.append(el("span", "", WEEK_SHORT[i]), el("span", "sem-num", d.getDate()));

    const body = el("div", "sem-body");
    if (matches.length) matches.forEach((m) => body.append(weekMatch(m)));
    else body.append(el("div", "sem-none", "Pas de match"));

    col.append(h, body);
    grid.append(col);
  });

  wrap.replaceChildren(head, grid);
}

// Range les matchs par jour : { "2026-12-19": [match, match], ... }
function indexByDay(matches) {
  BY_DAY = {};
  matches.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach((m) => {
    const key = m.date.slice(0, 10); // "2026-12-19T20:00" -> "2026-12-19"
    (BY_DAY[key] = BY_DAY[key] || []).push(m);
  });
}

function renderWeek(matches, container) {
  indexByDay(matches);
  weekStart = initialWeek(matches);

  const wrap = el("section", "sem");
  container.append(wrap);
  showWeek(wrap);
}

// ---------- Affichage ----------
// ---------- Barre de navigation (en haut de toutes les pages) ----------
// À gauche : logo + nom de la page (ACCUEIL ou CALENDRIER), non cliquable.
// À droite : sur l'accueil, l'icône calendrier ; sur le calendrier, une flèche pour revenir.
const LOGO_URL = "image/edm-logo.png"; // ← chemin de ton logo
const SVG_ATTR = 'viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const ICON_CALENDAR = "<svg " + SVG_ATTR + '><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
const ICON_BACK = "<svg " + SVG_ATTR + '><path d="M15 5l-7 7 7 7"/></svg>';

function buildNav(page) { // page = "home" ou "calendar"
  if (document.querySelector(".site-nav")) return;

  // Gauche : logo + titre de la page (pas un lien)
  const logo = document.createElement("img");
  logo.className = "nav-logo";
  logo.src = LOGO_URL;
  logo.alt = "";
  logo.addEventListener("error", () => logo.remove()); // pas de logo trouvé : il reste le titre

  const brand = el("div", "nav-brand");
  brand.style.cssText = "display:flex;align-items:center;gap:10px"; // mise en page de secours
  brand.append(logo, el("span", "nav-brand-text", page === "calendar" ? "CALENDRIER" : "ACCUEIL"));

  // Droite : icône calendrier (accueil) ou flèche de retour (calendrier)
  const btn = document.createElement("a");
  btn.className = "nav-cal";
  if (page === "calendar") {
    btn.href = "index.html";
    btn.title = "Retour à l’accueil";
    btn.setAttribute("aria-label", "Retour à l’accueil");
    btn.innerHTML = ICON_BACK;
  } else {
    btn.href = "calendrier.html";
    btn.title = "Calendrier de la saison";
    btn.setAttribute("aria-label", "Ouvrir le calendrier de la saison");
    btn.innerHTML = ICON_CALENDAR;
  }
  btn.style.cssText = "width:38px;height:38px;display:grid;place-items:center;color:inherit;text-decoration:none";

  const inner = el("div", "site-nav-inner");
  inner.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px";
  inner.append(brand, btn);

  const nav = el("nav", "site-nav");
  nav.setAttribute("aria-label", "Navigation principale");
  nav.append(inner);
  document.body.prepend(nav);
}

// ---------- Regroupement par jour ----------
const fmtDayTitle = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const capitalize = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const teamCode = (m) => m.short || TEAM_CODES[m.team] || m.team || "Match";

// items est déjà trié par jour ; à l'intérieur d'un jour, les matchs sont classés par heure
function appendByDay(list, items, makeCard) {
  const groups = [];
  items.forEach((m) => {
    const key = m.date.slice(0, 10);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(m);
    else groups.push({ key, items: [m] });
  });
  groups.forEach((g) => {
    list.append(el("h3", "day-title", capitalize(fmtDayTitle.format(new Date(g.key + "T12:00")))));
    g.items.sort((a, b) => a.date.localeCompare(b.date)).forEach((m) => list.append(makeCard(m)));
  });
}

function render(matches, container) {
  renderWeek(matches, container); // la semaine s'affiche au-dessus des listes

  const upcoming = matches.filter((m) => m.status === "upcoming").sort((a, b) => a.date.localeCompare(b.date));
  const played = matches.filter((m) => m.status === "played").sort((a, b) => b.date.localeCompare(a.date));

  // Deux onglets : "À venir" (par défaut) et "Passés"
  const tabs = el("div", "list-tabs");
  const list = el("div", "list");
  const buttons = {};

  function showList(which) {
    Object.entries(buttons).forEach(([key, b]) => {
      b.classList.toggle("active", key === which);
      b.setAttribute("aria-pressed", key === which);
    });
    list.replaceChildren();
    if (which === "upcoming") {
      if (!upcoming.length) list.append(el("p", "empty", "Aucun match à venir."));
      appendByDay(list, upcoming, (m) => upcomingCard(m, m === upcoming[0]));
    } else {
      if (!played.length) list.append(el("p", "empty", "Aucun match joué pour le moment."));
      appendByDay(list, played, resultCard);
    }
  }

  [["upcoming", "À venir"], ["played", "Passés"]].forEach(([key, label]) => {
    const b = el("button", "list-tab", label);
    b.type = "button";
    b.addEventListener("click", () => showList(key));
    buttons[key] = b;
    tabs.append(b);
  });

  container.append(tabs, list);
  showList(upcoming.length || !played.length ? "upcoming" : "played");
}

async function main() {
  const updated = document.getElementById("updated");
  const content = document.getElementById("content");
  try {
    const res = await fetch(DATA_URL + "?t=" + Date.now());
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();

    updated.textContent = "Mis à jour le " + fmtUpdated.format(new Date(data.updated_at));
    render(data.matches, content);
  } catch (err) {
    updated.textContent = "";
    content.append(el("p", "error", "Impossible de charger les matchs (" + err.message + ")."));
  }
}

buildNav(window.PAGE === "calendar" ? "calendar" : "home");
if (window.PAGE !== "calendar") main(); // la page calendrier a son propre démarrage (calendrier.js)

