// Page "Calendrier de la saison" : les 12 mois de septembre à août, en défilant vers le bas.
// Utilise les fonctions de script.js (cartes, regroupement par jour, code des équipes).
const CM_DAYS = ["L", "M", "M", "J", "V", "S", "D"];
const fmtMonthYear = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });

let cmSeason = 0;   // année de début de saison (2026 pour 2026/2027)
let cmOpen = null;  // jour dont le détail est ouvert : { key, cell, detail }

// La saison commence en septembre : on la déduit du premier match
function seasonStartYear() {
  const first = Object.keys(BY_DAY).sort()[0];
  const d = first ? new Date(first + "T12:00") : new Date();
  return d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
}

function cmChip(m) {
  const chip = el("span", "cm-chip", teamCode(m));
  chip.title = m.date.slice(11, 16) + " · " + m.home + " – " + m.away;
  if (m.status === "played") {
    const [o, t] = ourScore(m);
    chip.classList.add(o > t ? "won" : "lost"); // liseré vert ou rouge
  }
  return chip;
}

// Clic sur un jour : le détail s'ouvre sous le mois (un seul jour ouvert à la fois)
function toggleDay(key, cell, detail) {
  const same = cmOpen && cmOpen.key === key;
  if (cmOpen) {
    cmOpen.cell.classList.remove("selected");
    cmOpen.detail.replaceChildren();
    cmOpen = null;
  }
  if (same) return;
  cell.classList.add("selected");
  appendByDay(detail, BY_DAY[key].slice(), (m) => (m.status === "played" ? resultCard(m) : upcomingCard(m, false)));
  cmOpen = { key, cell, detail };
  if (detail.scrollIntoView) detail.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// Un mois = un titre + une grille + une zone de détail
function buildMonth(index) {
  const first = new Date(cmSeason, 8 + index, 1); // 8 = septembre
  const y = first.getFullYear();
  const m = first.getMonth();

  const section = el("section", "cm-month");
  section.id = "mois-" + y + "-" + pad(m + 1);
  const detail = el("div", "cm-detail");

  const grid = el("div", "cm-grid");
  CM_DAYS.forEach((l) => grid.append(el("div", "cm-dow", l)));

  const offset = (first.getDay() + 6) % 7; // semaine du lundi au dimanche
  const dim = new Date(y, m + 1, 0).getDate();
  const rows = Math.ceil((offset + dim) / 7);
  const todayKey = dayKey(new Date());

  for (let i = 0; i < rows * 7; i++) {
    const dayNum = i - offset + 1;
    if (dayNum < 1 || dayNum > dim) { grid.append(el("div", "cm-day blank")); continue; }

    const date = new Date(y, m, dayNum);
    const key = dayKey(date);
    const matches = BY_DAY[key] || [];
    const cell = matches.length ? el("button", "cm-day has") : el("div", "cm-day");
    if (key < todayKey) cell.classList.add("past");
    if (key === todayKey) cell.classList.add("today");
    cell.append(el("span", "cm-num", dayNum));

    if (matches.length) {
      cell.type = "button";
      cell.setAttribute("aria-label", fmtDayTitle.format(date) + " : " + matches.length + (matches.length > 1 ? " matchs" : " match"));
      const chips = el("span", "cm-chips");
      matches.forEach((mm) => chips.append(cmChip(mm)));
      cell.append(chips);
      cell.addEventListener("click", () => toggleDay(key, cell, detail));
    }
    grid.append(cell);
  }

  section.append(el("h2", "cm-title", capitalize(fmtMonthYear.format(first))), grid, detail);
  return section;
}

async function calendarPage() {
  const updated = document.getElementById("updated");
  const content = document.getElementById("content");
  try {
    const res = await fetch(DATA_URL + "?t=" + Date.now());
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    updated.textContent = "Mis à jour le " + fmtUpdated.format(new Date(data.updated_at));

    indexByDay(data.matches);
    cmSeason = seasonStartYear();
    for (let i = 0; i < 12; i++) content.append(buildMonth(i));

    // On arrive directement sur le mois en cours
    const now = new Date();
    const current = document.getElementById("mois-" + now.getFullYear() + "-" + pad(now.getMonth() + 1));
    if (current && current !== content.firstElementChild && current.scrollIntoView) {
      requestAnimationFrame(() => current.scrollIntoView({ block: "start" }));
    }
  } catch (err) {
    updated.textContent = "";
    content.append(el("p", "error", "Impossible de charger les matchs (" + err.message + ")."));
  }
}

calendarPage();
