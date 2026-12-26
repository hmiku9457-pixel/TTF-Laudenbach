import { refreshResponsiveTable } from "./table-responsive.js";
import { fetchJson } from "../core/http.js";
import { formatUhrzeit, highlightGameResult } from "../utils/game-formatters.js";
import { getSafeHttpUrl } from "../utils/safe-url.js";

let request;
export function sportData() {
    return request ??= fetchJson("/assets/data/sport.json");
}

export function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
}
export function link(text, url) {
    const node = el("a", text);
    if (getSafeHttpUrl(url)) node.href = url;
    return node;
}
export function metrics(container, values) {
    for (const [label, value] of Object.entries(values)) {
        const node = el("div");
        node.append(el("strong", value ?? "–"), el("span", label));
        container.append(node);
    }
}
export const teamLink = team => link(team.title, "/pages/aktiverSpielbetrieb/" + team.id + ".html");

function localDay() {
    return new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Berlin"}).format(new Date());
}

export function fixture(game, team, halls) {
    const home = game.heim.trim() === team.own;
    const opponent = home ? game.gast : game.heim;
    const code = String(game.spielort ?? "").trim();
    const named = /[a-zäöü]/i.test(code) ? code : "";
    const venue = game.heim.startsWith("TTF Laudenbach") ? halls[code] || named || "Spielort offen" :
        "Auswärts · " + (named || game.heim);
    const date = game.datum.replace(/.*?(\d{1,2})\.(\d{1,2})\.(\d{4}).*/, (_,d,m,y) =>
        [y,m.padStart(2,"0"),d.padStart(2,"0")].join("-"));
    const time = formatUhrzeit(game.uhrzeit);
    const score = /^(\d+)\s*:\s*(\d+)$/.exec(game.ergebnis?.trim() || "");
    const played = !!score && (+score[1] + +score[2] > 0) && game.status !== "geplant";
    const result = played ? (home ? score[1]+":"+score[2] : score[2]+":"+score[1]) : game.ergebnis || "–";
    return {game, team, home, opponent, venue, date, time, played, result, code};
}

export function resultCell(item) {
    const cell = el("td", item.result, "result");
    if (item.played) highlightGameResult(cell, "TTF Laudenbach", "", item.result);
    return cell;
}
export function venueCell(item, compact = false) {
    const cell = el("td");
    const local = item.home || item.game.heim.startsWith("TTF Laudenbach");
    if (compact && !local) {
        cell.textContent = "Auswärts";
        return cell;
    }
    const target = local && /^[12]$/.test(item.code) ? "/pages/training.html#ort-"+item.code : item.team.source;
    if (target) cell.append(link(item.venue, target));
    else cell.textContent = item.venue;
    return cell;
}

export function rowFor(item, result = true, compact = false) {
    const row = el("tr");
    const team = el("td");
    team.append(teamLink(item.team));
    row.append(el("td", item.game.datum), el("td",item.time), team,
        el("td",item.opponent), venueCell(item,compact));
    if (result) row.append(resultCell(item));
    return row;
}
export function fixtures(teams, halls) {
    const items = new Map();
    for (const team of teams) for (const game of team.games) {
        const item = fixture(game,team,halls);
        // An internal fixture occurs in two team files. Prefer the host perspective.
        const key = [team.group,item.date,item.time,game.heim,game.gast].join("|");
        if (!items.has(key) || item.home) items.set(key,item);
    }
    return [...items.values()].sort((a,b) => (a.date+a.time).localeCompare(b.date+b.time));
}

export function upcoming(items) {
    const today = localDay();
    return items.filter(i => !i.played && i.date >= today && !/abgesagt/i.test(i.game.status));
}

function tableFor(items) {
    if (!items.length) return el("p","Keine Partien eingetragen.");
    const table = el("table",null,"fixtures");
    const head = table.createTHead().insertRow();
    for (const name of ["Datum","Uhrzeit","Mannschaft","Gegner","Spielort","Ergebnis"]) head.append(el("th",name));
    const body = table.createTBody();
    items.forEach(item => body.append(rowFor(item)));
    const region = el("div",null,"table-scroll");
    region.tabIndex = 0;
    region.append(table);
    refreshResponsiveTable(table, "fixtures");
    return region;
}

function renderCalendar(items, preferredMonth) {
    const region = el("div");
    const select = el("select");
    select.setAttribute("aria-label","Kalendermonat");
    const prev = el("button","‹");
    const next = el("button","›");
    prev.setAttribute("aria-label","Voriger Monat");
    next.setAttribute("aria-label","Nächster Monat");
    const toolbar = el("div",null,"calendar-bar");
    toolbar.append(prev,select,next);
    const content = el("div");
    content.setAttribute("aria-live","polite");
    region.append(toolbar,content);
    const months = [...new Set(items.map(i => i.date.slice(0,7)))];
    if (!months.length) return el("p","Keine Partien eingetragen.");
    for (const month of months) {
        const name = new Date(month+"-01T12:00").toLocaleString("de-DE",{month:"long",year:"numeric"});
        select.add(new Option(name,month));
    }
    select.value = months.includes(preferredMonth) ? preferredMonth : months.find(m => m >= localDay().slice(0,7)) || months.at(-1);
    function draw() {
        prev.disabled = select.selectedIndex === 0;
        next.disabled = select.selectedIndex === months.length-1;
        const month = select.value;
        const [year,m] = month.split("-").map(Number);
        const grid = el("div",null,"month");
        for (const label of ["Mo","Di","Mi","Do","Fr","Sa","So"]) grid.append(el("strong",label));
        for (let d=1;d<=new Date(year,m,0).getDate();d++) {
            const date = month+"-"+String(d).padStart(2,"0");
            const games = items.filter(i => i.date === date);
            const day = el("div",null,games.length ? "match-day" : "empty");
            if (d===1) day.style.gridColumnStart = (new Date(year,m-1,1).getDay()+6)%7+1;
            day.append(el("time",new Date(year,m-1,d).toLocaleDateString("de-DE",{weekday:"short",day:"numeric",month:"numeric"})));
            for (const item of games) {
                const event = el("article");
                event.append(teamLink(item.team),el("b",item.time),el("span",item.opponent));
                event.append(...venueCell(item).childNodes);
                if (item.played) {
                    const score = resultCell(item);
                    event.append(el("strong",item.result,score.className));
                }
                day.append(event);
            }
            grid.append(day);
        }
        content.replaceChildren(grid);
    }
    prev.onclick = () => { select.selectedIndex--; draw(); };
    next.onclick = () => { select.selectedIndex++; draw(); };
    select.onchange = draw;
    draw();
    return region;
}

function schedule(data) {
    const options = document.querySelector("#team-options");
    const schedule = document.querySelector("#schedule");
    const summary = document.querySelector("#team-count");
    const buttons = document.querySelectorAll("[data-view]");
    const choices = data.teams.map(team => {
        const input = el("input");
        input.type = "checkbox";
        input.value = team.id;
        input.checked = true;
        const label = el("label");
        label.append(input, team.title);
        options.append(label);
        return {team,input};
    });
    let month;
    function show() {
        month = schedule.querySelector("select")?.value || month;
        const teams = choices.filter(c => c.input.checked).map(c => c.team);
        summary.textContent = teams.length + " von " + choices.length + " ausgewählt";
        const items = fixtures(teams,data.halls);
        const calendar = document.querySelector('[data-view="calendar"]').getAttribute("aria-pressed") === "true";
        schedule.replaceChildren(!teams.length ? el("p","Bitte mindestens eine Mannschaft auswählen.","empty-selection")
            : calendar ? renderCalendar(items,month) : tableFor(items));
    }
    document.querySelectorAll("[data-filter]").forEach(button => {
        const group = button.dataset.filter;
        button.onclick = () => {
            choices.forEach(({team,input}) => input.checked = group === "all" || team.group === group);
            show();
        };
    });
    buttons.forEach(b => b.onclick = () => {
        buttons.forEach(tab => tab.setAttribute("aria-pressed", String(tab===b)));
        show();
    });
    options.addEventListener("change",show);
    show();
}

export function summary(team) {
    const {rang,partien,punkte} = team.stats;
    return {Platz:rang,Partien:partien,Punkte:punkte};
}
function overview(data) {
    const all = fixtures(data.teams,data.halls);
    metrics(document.querySelector("#sports-kpis"), {
        Mannschaften:data.teams.length, "Gemeldete Spieler":data.players,
        "Gespielte Partien":all.filter(i=>i.played).length, Saison:data.season
    });
    for (const team of data.teams) {
        const card = el("article",null,"team");
        const title = el("h3");
        title.append(teamLink(team));
        if (team.provisional) title.append(el("small","Aufstellung vorläufig","lineup-badge"));
        const stats = el("div",null,"metrics");
        metrics(stats,summary(team));
        const recent = el("div", "Form · ", "form");
        const games = fixtures([team],data.halls).filter(i=>i.played).slice(-5);
        for (const item of games) {
            const cell = resultCell(item);
            const badge = el("span",cell.title[0],cell.className);
            badge.title = [item.game.datum,item.opponent,cell.title,item.result].join(" · ");
            badge.setAttribute("aria-label",badge.title);
            recent.append(badge);
        }
        card.append(title,el("p",team.league),stats);
        if (games.length) card.append(recent);
        document.getElementById(team.group).append(card);
    }
    document.querySelector("#next").append(tableFor(upcoming(all).slice(0,6)));
}

export async function initSport() {
    const area = document.querySelector("#sports-kpis,#schedule,.team-grid");
    try {
        const data = await sportData();
        if (area.id === "schedule") schedule(data);
        else if (area.id === "sports-kpis") overview(data);
        else {
            const team = data.teams.find(t=>t.id===area.dataset.team);
            document.querySelector("#league-name").textContent = [team.league,data.season].filter(Boolean).join(" · ");
            metrics(document.querySelector("#team-kpis"),summary(team));
        }
    } catch (error) {
        area.prepend(el("p","Die Sportübersicht ist derzeit nicht verfügbar."));
        throw error;
    }
}
