// Mots présents dans le nom de ton club : un par équipe (identiques aux club_keyword de config.json)
const CLUBS = ["LANNOY", "MOUVEMENT VOLLEY"];
const DATA_URL = "data/matches.json";

const fmtDate = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", //définie le style de la date exemple : lundi 1 janvier 00:00
});
const fmtUpdated = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" });

const isUs = (name) => CLUBS.some((k) => name.toUpperCase().includes(k));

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
  "Nationale 3 Féminine": "N3F",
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

// ---------- Favoris (gardés dans le navigateur, sans compte ni base de données) ----------
const FAV_KEY = "edm.favoris";        // liste des équipes cochées dans les réglages
const MODE_KEY = "edm.semaine.mode";  // dernier choix du bouton FAVORIS / TOUTES ("fav" ou "all")

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (e) {
    return fallback; // navigation privée ou stockage bloqué : on continue sans
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

const getFavs = () => { const f = readStore(FAV_KEY, []); return Array.isArray(f) ? f : []; };
const setFavs = (list) => writeStore(FAV_KEY, list);
const teamKey = (m) => m.team || teamCode(m); // identifiant d'une équipe = son "label" dans config.json

// Mode de départ : le dernier choix, sinon FAVORIS si on a des favoris, sinon TOUTES
function getWeekMode() {
  const saved = readStore(MODE_KEY, null);
  if (saved === "fav" || saved === "all") return saved;
  return getFavs().length ? "fav" : "all";
}

function weekButton(label, aria, onClick) {
  const b = el("button", "sem-btn", label);
  b.type = "button";
  b.setAttribute("aria-label", aria);
  b.addEventListener("click", onClick);
  return b;
}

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
  let mode = getWeekMode();
  let busy = false; // vrai pendant l'animation de changement de semaine
  const reduce = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // --- En-tête : mois, « Aujourd'hui » (seulement si on s'est éloigné), FAVORIS / TOUTES ---
  const title = el("h2", "sem-title");
  const todayBtn = weekButton("Aujourd’hui", "Revenir à la semaine en cours", () => {
    weekStart = mondayOf(new Date());
    fill(true);
  });

  const seg = el("div", "seg");
  seg.setAttribute("role", "group");
  seg.setAttribute("aria-label", "Équipes affichées");
  const segBtns = {};
  [["fav", "FAVORIS"], ["all", "TOUTES"]].forEach(([value, label]) => {
    const b = el("button", "seg-btn", label);
    b.type = "button";
    b.addEventListener("click", () => {
      if (mode === value) return;
      mode = value;
      writeStore(MODE_KEY, mode); // on retient ce choix, mais la liste des favoris n'est JAMAIS modifiée ici
      fill(true);
    });
    segBtns[value] = b;
    seg.append(b);
  });
  seg.prepend(el("span", "seg-pill")); // la pastille qui glisse d'un côté à l'autre

  const head = el("div", "sem-head");
  head.append(title, todayBtn, seg);

  // --- Zone des 7 jours : on peut la faire glisser à la souris ou au doigt ---
  const viewport = el("div", "sem-viewport");
  viewport.tabIndex = 0;
  viewport.setAttribute("role", "group");
  viewport.setAttribute("aria-label", "Semaine : glisse vers la gauche ou la droite, ou utilise les flèches du clavier");
  const grid = el("div", "sem-grid");
  viewport.append(grid);

  const note = el("p", "sem-note", "Aucune équipe favorite pour le moment. ");
  const noteLink = document.createElement("a");
  noteLink.href = "reglages.html";
  noteLink.textContent = "Choisis-en dans les réglages.";
  note.append(noteLink);

  function fill(fade) {
    const favs = getFavs();
    const todayKey = dayKey(new Date());
    const days = Array.from({ length: 7 }, (_, i) =>
      new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
    const show = (m) => mode === "all" || favs.includes(teamKey(m));

    title.textContent = weekTitle(days);
    todayBtn.hidden = dayKey(weekStart) === dayKey(mondayOf(new Date()));
    seg.dataset.mode = mode; // le CSS fait glisser la pastille
    Object.entries(segBtns).forEach(([v, b]) => b.setAttribute("aria-pressed", String(v === mode)));

    grid.replaceChildren(...days.map((d, i) => {
      const key = dayKey(d);
      const matches = (BY_DAY[key] || []).filter(show);
      const col = el("div", "sem-day" + (key < todayKey ? " past" : "") + (key === todayKey ? " today" : ""));

      const h = el("div", "sem-dayhead");
      h.append(el("span", "", WEEK_SHORT[i]), el("span", "sem-num", d.getDate()));

      const body = el("div", "sem-body");
      if (matches.length) matches.forEach((m) => body.append(weekMatch(m)));
      else body.append(el("div", "sem-none", "Pas de match"));

      col.append(h, body);
      return col;
    }));

    note.hidden = !(mode === "fav" && favs.length === 0);
    if (fade && !reduce() && grid.animate) grid.animate([{ opacity: .25 }, { opacity: 1 }], { duration: 200 });
  }

  function shift(dir) { // +1 = semaine suivante, -1 = semaine précédente
    weekStart = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7 * dir);
    fill(false);
  }

  // La semaine sort d'un côté, la nouvelle entre de l'autre
  function commit(dir, from) {
    if (busy) return;
    busy = true;
    grid.style.transform = "";
    const done = () => { busy = false; };
    if (reduce() || !grid.animate) { shift(dir); done(); return; }
    const w = viewport.offsetWidth;
    const out = grid.animate(
      [{ transform: "translateX(" + from + "px)", opacity: 1 }, { transform: "translateX(" + (-dir * w * 0.4) + "px)", opacity: 0 }],
      { duration: 140, easing: "ease-in", fill: "forwards" }
    );
    out.onfinish = () => {
      out.cancel();
      shift(dir);
      const incoming = grid.animate(
        [{ transform: "translateX(" + (dir * w * 0.3) + "px)", opacity: 0 }, { transform: "translateX(0)", opacity: 1 }],
        { duration: 200, easing: "ease-out" }
      );
      incoming.onfinish = done;
      incoming.oncancel = done;
    };
  }

  function snapBack() { // geste trop court : la semaine revient en place
    grid.style.transition = "transform .2s ease";
    grid.style.transform = "";
    setTimeout(() => { grid.style.transition = ""; }, 220);
  }

  // Clic maintenu + glissé (souris) ou doigt qui glisse (téléphone)
  let startX = 0, startY = 0, dx = 0, tracking = false, locked = false, pid = null;

  viewport.addEventListener("pointerdown", (e) => {
    if (busy || (e.pointerType === "mouse" && e.button !== 0)) return;
    tracking = true; locked = false; dx = 0;
    startX = e.clientX; startY = e.clientY; pid = e.pointerId;
  });

  viewport.addEventListener("pointermove", (e) => {
    if (!tracking || e.pointerId !== pid) return;
    dx = e.clientX - startX;
    if (!locked) {
      const dy = e.clientY - startY;
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return; // geste plutôt vertical : on laisse la page défiler
      locked = true;
      try { viewport.setPointerCapture(pid); } catch (err) { /* pas grave */ }
      viewport.classList.add("dragging");
    }
    grid.style.transform = "translateX(" + dx + "px)"; // la semaine suit le doigt
  });

  function release(e) {
    if (!tracking || e.pointerId !== pid) return;
    tracking = false;
    viewport.classList.remove("dragging");
    if (!locked) return;
    locked = false;
    const limit = Math.max(50, viewport.offsetWidth * 0.15); // distance minimale pour changer de semaine
    if (e.type !== "pointercancel" && Math.abs(dx) > limit) commit(dx < 0 ? 1 : -1, dx);
    else snapBack();
  }
  viewport.addEventListener("pointerup", release);
  viewport.addEventListener("pointercancel", release);
  viewport.addEventListener("dragstart", (e) => e.preventDefault());

  // Clavier : flèches gauche / droite quand la zone a le focus
  viewport.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { e.preventDefault(); commit(1, 0); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); commit(-1, 0); }
  });

  fill(false);
  wrap.replaceChildren(head, viewport, note);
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
// À gauche : logo + nom de la page (non cliquable).
// À droite : icône calendrier (ou flèche de retour hors accueil) puis engrenage des réglages.
const LOGO_URL = "image/edm-logo.png"; // ← chemin de ton logo
const SVG_ATTR = 'viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const ICON_CALENDAR = "<svg " + SVG_ATTR + '><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
const ICON_BACK = "<svg " + SVG_ATTR + '><path d="M15 5l-7 7 7 7"/></svg>';
const ICON_GEAR = "<svg " + SVG_ATTR + '><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
const NAV_TITLES = { home: "ACCUEIL", calendar: "CALENDRIER", settings: "RÉGLAGES" };

function navButton(href, label, svg, isCurrent) {
  const a = document.createElement("a");
  a.className = "nav-btn";
  a.href = href;
  a.title = label;
  a.setAttribute("aria-label", label);
  if (isCurrent) a.setAttribute("aria-current", "page");
  a.innerHTML = svg;
  a.style.cssText = "width:38px;height:38px;display:grid;place-items:center;color:inherit;text-decoration:none"; // mise en page de secours
  return a;
}

function buildNav(page) { // page = "home", "calendar" ou "settings"
  if (document.querySelector(".site-nav")) return;

  const logo = document.createElement("img");
  logo.className = "nav-logo";
  logo.src = LOGO_URL;
  logo.alt = "";
  logo.addEventListener("error", () => logo.remove()); // pas de logo trouvé : il reste le titre

  const brand = el("div", "nav-brand");
  brand.style.cssText = "display:flex;align-items:center;gap:10px";
  brand.append(logo, el("span", "nav-brand-text", NAV_TITLES[page] || NAV_TITLES.home));

  const actions = el("div", "nav-actions");
  actions.style.cssText = "display:flex;gap:8px";
  actions.append(
    page === "home"
      ? navButton("calendrier.html", "Calendrier de la saison", ICON_CALENDAR)
      : navButton("index.html", "Retour à l’accueil", ICON_BACK),
    navButton("reglages.html", "Réglages", ICON_GEAR, page === "settings")
  );

  const inner = el("div", "site-nav-inner");
  inner.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px";
  inner.append(brand, actions);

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

// ---------- Tableau : un classement par poule ----------
const STANDINGS_COLUMNS = ["Équipes", "Points", "Gagnés", "Perdus", "Diff sets"];

function standingsTable(rows) {
  const table = el("table", "standings");
  const headRow = el("tr");
  STANDINGS_COLUMNS.forEach((label) => headRow.append(el("th", "", label)));
  const thead = el("thead");
  thead.append(headRow);
  table.append(thead);

  const body = el("tbody");
  rows.forEach((r) => {
    const tr = el("tr", isUs(r.team) ? "us-row" : "");
    const diff = el("td", "num " + (r.diff > 0 ? "win" : r.diff < 0 ? "loss" : ""), (r.diff > 0 ? "+" : "") + r.diff);
    tr.append(
      el("td", "team-cell", r.team),
      el("td", "num pts", r.points),
      el("td", "num", r.won),
      el("td", "num", r.lost),
      diff
    );
    body.append(tr);
  });
  table.append(body);
  return table;
}

function appendStandings(list, standings) {
  const pools = Object.entries(standings || {});
  if (!pools.length) {
    list.append(el("p", "empty", "Aucun classement pour le moment."));
    return;
  }
  pools.forEach(([label, rows]) => {
    list.append(el("h3", "day-title", label));
    const wrap = el("div", "table-wrap");
    wrap.append(standingsTable(rows));
    list.append(wrap);
  });
}

function render(matches, container, standings) {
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
    } else if (which === "standings") {
      appendStandings(list, standings);
    } else {
      if (!played.length) list.append(el("p", "empty", "Aucun match joué pour le moment."));
      appendByDay(list, played, resultCard);
    }
  }

  [["upcoming", "À venir"], ["played", "Passés"], ["standings", "Tableau"]].forEach(([key, label]) => {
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
    render(data.matches, content, data.standings);
  } catch (err) {
    updated.textContent = "";
    content.append(el("p", "error", "Impossible de charger les matchs (" + err.message + ")."));
  }
}

buildNav(window.PAGE || "home"); // "home" par défaut ; calendrier.html et reglages.html définissent window.PAGE
if (!window.PAGE) main(); // les autres pages ont leur propre démarrage (calendrier.js, reglages.js)

