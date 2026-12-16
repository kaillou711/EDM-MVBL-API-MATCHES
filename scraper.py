#!/usr/bin/env python3
"""
Récupère les matchs d'une ou plusieurs poules sur le site de la FFvolley
et les enregistre dans data/matches.json, avec le classement officiel de chaque poule.

Usage :
    python scraper.py                  # télécharge les pages en ligne
    python scraper.py --file page.html # teste sur une page enregistrée (hors ligne)
"""
import argparse
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup, NavigableString

BASE_URL = "https://www.ffvbbeach.org/ffvbapp/resu/vbspo_calendrier.php"
HEADERS = {"User-Agent": "calendrier-club-volley/1.0 (projet de club, contact : ton-email@exemple.fr)"}
OUTPUT = Path("data/matches.json")
SEP = "§"  # marqueur qui remplace le ballon entre l'équipe à domicile et l'équipe visiteuse


# ---------- 1. TÉLÉCHARGER ----------
def fetch_html(team):
    # calend=COMPLET : sans ce paramètre, les poules nationales n'affichent que les 2 dernières journées
    params = {"saison": team["saison"], "codent": team["codent"], "poule": team["poule"], "calend": "COMPLET"}
    r = requests.get(BASE_URL, params=params, headers=HEADERS, timeout=30)
    r.raise_for_status()
    r.encoding = r.apparent_encoding  # évite les accents cassés
    return r.text


# ---------- 2. TRANSFORMER LE HTML EN TEXTE ----------
def html_to_text(html):
    soup = BeautifulSoup(html, "html.parser")
    # Le ballon de volley sépare les deux équipes : on le remplace par un marqueur
    for img in soup.find_all("img"):
        if "ballon_volley" in (img.get("src") or ""):
            img.replace_with(NavigableString(f" {SEP} "))
    text = soup.get_text(" ", strip=True)
    return re.sub(r"\s+", " ", text)


# ---------- 3. EXTRAIRE LES MATCHS ----------
def parse_matches(text, poule, known_teams=()):
    # Deux types de repères dans le texte : "Journée 02" et "PMB006 10/10/26 20:00"
    token = re.compile(
        r"(?P<journee>Journée\s+(?P<jn>\d+))"
        r"|(?P<code>" + re.escape(poule) + r"\d{3})\s+(?P<date>\d{2}/\d{2}/\d{2})\s+(?P<time>\d{2}:\d{2})\s+"
    )
    tokens = list(token.finditer(text))

    raw, journee = [], None
    for i, tok in enumerate(tokens):
        if tok.group("journee"):
            journee = int(tok.group("jn"))
            continue
        end = tokens[i + 1].start() if i + 1 < len(tokens) else len(text)
        body = text[tok.end():end].strip()
        if SEP not in body:
            print(f"  ! match {tok.group('code')} ignoré (format inattendu) : {body[:60]}")
            continue
        home, _, rest = body.partition(SEP)
        raw.append({"code": tok.group("code"), "date": tok.group("date"), "time": tok.group("time"),
                    "journee": journee, "home": home.strip(), "rest": rest.strip()})

    # Chaque équipe joue au moins une fois à domicile : on s'en sert pour connaître les noms exacts.
    # Cela permet de séparer "équipe visiteuse" et "gymnase / score" qui sont collés dans le texte.
    # On y ajoute les noms du classement officiel : utile si la page n'affiche qu'une partie des matchs.
    teams = sorted({m["home"] for m in raw} | set(known_teams), key=len, reverse=True)

    matches = []
    for m in raw:
        away = next((t for t in teams if m["rest"] == t or m["rest"].startswith(t + " ")), None)
        if away is None:
            print(f"  ! match {m['code']} ignoré (équipe visiteuse introuvable)")
            continue
        after = m["rest"][len(away):].strip()

        # Match joué : "3 0 25:15, 25:17, 25:21 075-053 ARBITRES"
        # Forfait    : une lettre remplace le score de l'équipe forfait : "3 F 25:0, 25:0, 25:0 075-000"
        played = re.match(r"([\dFP])\s+([\dFP])\s+((?:\d+:\d+,?\s*)+)", after)
        forfeit = False
        if played:
            sets = [[int(a), int(b)] for a, b in re.findall(r"(\d+):(\d+)", played.group(3))]
            forfeit = not (played.group(1).isdigit() and played.group(2).isdigit())
            score_home = int(played.group(1)) if played.group(1).isdigit() else 0
            score_away = int(played.group(2)) if played.group(2).isdigit() else 0
            venue, status = None, "played"
        else:  # Match à venir : il ne reste que le gymnase (éventuellement suivi des arbitres, voir strip_referees)
            sets, score_home, score_away, venue, status = [], None, None, after or None, "upcoming"

        matches.append({
            "id": m["code"],
            "poule": poule,
            "journee": m["journee"],
            "date": datetime.strptime(f"{m['date']} {m['time']}", "%d/%m/%y %H:%M").isoformat(timespec="minutes"),
            "home": m["home"], "away": away, "venue": venue, "status": status,
            "score_home": score_home, "score_away": score_away, "sets": sets, "forfeit": forfeit,
        })
    return strip_referees(matches)


def strip_referees(matches):
    """Sur un match à venir, la fédé écrit parfois le gymnase suivi des arbitres désignés :
    "GYMNASE KENNEDY DE VERA ANTHONY/VIÉ ARNAUD". On ne veut pas afficher de noms de personnes.
    On retrouve le vrai gymnase grâce aux autres matchs où il est écrit seul."""
    known = {m["venue"] for m in matches if m["venue"] and "/" not in m["venue"]}
    for m in matches:
        v = m["venue"]
        if v and "/" in v:
            candidates = [k for k in known if v.startswith(k + " ")]
            m["venue"] = max(candidates, key=len) if candidates else None  # rien plutôt que des noms d'arbitres
    return matches


# ---------- 4. FILTRER SUR LE CLUB ----------
def keep_club(matches, keyword):
    if not keyword:
        return matches
    k = keyword.upper()
    return [m for m in matches if k in m["home"].upper() or k in m["away"].upper()]


# ---------- 5. CLASSEMENT DE LA POULE ----------
def compute_standings(matches):
    """Classement calculé sur TOUS les matchs de la poule (avant le filtre sur le club).
    Barème FFvolley : victoire 3-0 ou 3-1 = 3 pts (défaite 0) ; victoire 3-2 = 2 pts (défaite 1)."""
    table = {}

    def row(name):
        return table.setdefault(name, {"team": name, "points": 0, "won": 0, "lost": 0,
                                       "sets_for": 0, "sets_against": 0})

    for m in matches:
        home, away = row(m["home"]), row(m["away"])  # une équipe sans match joué apparaît quand même
        if m["status"] != "played":
            continue
        sh, sa = m["score_home"], m["score_away"]
        winner, loser = (home, away) if sh > sa else (away, home)
        w_sets, l_sets = max(sh, sa), min(sh, sa)
        winner["won"] += 1
        loser["lost"] += 1
        winner["points"] += 3 if l_sets <= 1 else 2
        loser["points"] += 0 if l_sets <= 1 else 1
        home["sets_for"] += sh
        home["sets_against"] += sa
        away["sets_for"] += sa
        away["sets_against"] += sh

    rows = []
    for r in table.values():
        r["diff"] = r["sets_for"] - r["sets_against"]
        rows.append(r)
    # Départage : points, puis victoires, puis quotient de sets (comme la colonne "Coeff.S" de la fédé)
    rows.sort(key=lambda r: (-r["points"], -r["won"],
                             -(r["sets_for"] / r["sets_against"] if r["sets_against"] else 999), r["team"]))
    return rows


# Colonnes du classement officiel (titre affiché par la fédé -> nom dans notre fichier)
OFFICIAL_COLUMNS = {"Points": "points", "Jou.": "played", "Gag.": "won", "Per.": "lost", "F.": "forfeits",
                    "Set.P": "sets_for", "Set.C": "sets_against", "Coeff.S": "coeff_sets",
                    "Pts.P": "points_for", "Pts.C": "points_against", "Coeff.P": "coeff_points"}


def parse_official_standings(html):
    """Lit le tableau de classement de la page (celui qui a les colonnes Points, Jou., Gag., Per...).
    Les cases vides (0 victoire, 0 forfait...) sont lues comme 0. Renvoie [] si le tableau est introuvable."""
    soup = BeautifulSoup(html, "html.parser")
    for header in soup.find_all("tr"):
        titles = [c.get_text(" ", strip=True) for c in header.find_all(["th", "td"], recursive=False)]
        if "Points" not in titles or "Jou." not in titles:
            continue
        columns = {i: OFFICIAL_COLUMNS[t] for i, t in enumerate(titles) if t in OFFICIAL_COLUMNS}
        rows = []
        for tr in header.find_all_next("tr"):
            cells = [c.get_text(" ", strip=True) for c in tr.find_all(["th", "td"], recursive=False)]
            if len(cells) < 3 or not re.fullmatch(r"\d+\.?", cells[0]):
                break  # fin du tableau
            row = {"rank": int(cells[0].rstrip(".")), "team": cells[1]}
            for i, key in columns.items():
                raw = cells[i].replace(",", ".") if i < len(cells) else ""
                if key.startswith("coeff"):
                    row[key] = float(raw) if raw else 0.0
                else:
                    row[key] = int(raw) if raw.isdigit() else 0
            row["diff"] = row.get("sets_for", 0) - row.get("sets_against", 0)
            rows.append(row)
        if rows:
            return rows
    return []


def build_standings(official, matches, label):
    """Classement officiel si on a réussi à le lire ; on le compare à notre calcul pour repérer un souci."""
    computed = compute_standings(matches)
    if not official:
        print("  ! classement officiel introuvable sur la page : classement calculé à la place")
        return computed
    mine = {r["team"]: r for r in computed}
    for r in official:
        c = mine.get(r["team"])
        if not c or (c["points"], c["won"], c["lost"]) != (r["points"], r["won"], r["lost"]):
            print(f"  ! {label} : écart entre le classement officiel et le calcul pour {r['team']} "
                  "(forfait, pénalité ou page modifiée ?) - le classement officiel est conservé")
    return official


# ---------- 6. ENREGISTRER (en gardant l'historique) ----------
def load_existing():
    if OUTPUT.exists():
        data = json.loads(OUTPUT.read_text(encoding="utf-8"))
        return {m["id"]: m for m in data["matches"]}, data.get("standings", {})
    return {}, {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", help="page HTML enregistrée, pour tester sans internet")
    args = ap.parse_args()

    config = json.loads(Path("config.json").read_text(encoding="utf-8"))
    (existing, standings), errors = load_existing(), 0

    for team in config["teams"]:
        print(f"> {team['label']} ({team['codent']} / {team['poule']})")
        try:
            html = Path(args.file).read_text(encoding="utf-8") if args.file else fetch_html(team)
            official = parse_official_standings(html)
            matches = parse_matches(html_to_text(html), team["poule"], [r["team"] for r in official])
            if not matches:  # la fédé a sûrement changé sa page : on préfère échouer bruyamment
                raise ValueError("aucun match trouvé")
            standings[team["label"]] = build_standings(official, matches, team["label"])  # toute la poule, pas seulement le club
            for m in keep_club(matches, team["club_keyword"]):
                m["team"] = team["label"]
                m["short"] = team.get("short", team["label"])  # code court affiché dans les pastilles (SGA, N3F...)
                m["id"] = f"{team['codent']}-{m['id']}"  # unique même si deux ligues ont une poule du même nom
                old = existing.get(m["id"])
                if old and not m["venue"]:  # le gymnase disparaît après le match : on le garde
                    m["venue"] = old.get("venue")
                existing[m["id"]] = m
            print(f"  {len(matches)} matchs lus")
        except Exception as e:
            errors += 1
            print(f"  ERREUR : {e}")
        if not args.file:
            time.sleep(2)  # politesse envers le serveur

    OUTPUT.parent.mkdir(exist_ok=True)
    payload = {"updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
               "standings": standings,
               "matches": sorted(existing.values(), key=lambda m: m["date"])}
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK : {len(payload['matches'])} matchs dans {OUTPUT}")
    sys.exit(1 if errors else 0)  # code 1 = GitHub Actions te préviendra par mail


if __name__ == "__main__":
    main()
