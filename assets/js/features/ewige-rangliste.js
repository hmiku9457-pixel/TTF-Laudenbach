import { el, metrics } from "./sport.js";
import { fetchJson } from "../core/http.js";

const DATA_URL = "/assets/data/ewigeRangliste.json";
const SEASON_URL = "/assets/data/ewigeRanglisteSaison.json";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function germanDate(iso) {
    if (!DATE_RE.test(iso || "")) return "unbekannt";
    const [year, month, day] = iso.split("-");
    return [day, month, year].join(".");
}

function csvCell(value) {
    // Keine Excel-Formeln aus Vereinsdaten ausführen.
    let text = String(value ?? "");
    if (/^[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
}

function downloadMaster(data) {
    if (!DATE_RE.test(data.exportStichtag)) {
        throw new Error("Export-Stichtag fehlt.");
    }
    const players = [...data.spieler]
        .map(item => ({ name: item.name, spiele: item.exportSpiele }))
        .filter(item => Number.isInteger(item.spiele) && item.spiele > 0)
        .sort((a, b) => b.spiele - a.spiele || a.name.localeCompare(b.name, "de"));

    const rows = [
        ["Stand", germanDate(data.exportStichtag)],
        ["Name", "Spiele"],
        ...players.map(item => [item.name, String(item.spiele)])
    ];
    const body = "\uFEFF" + rows.map(row => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
    const blob = new Blob([body], { type: "text/csv;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = "ewige-rangliste-master-" + data.exportStichtag + ".csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}


function playerKey(name) {
    return String(name ?? "").normalize("NFKC")
        .replace(/\s+/g, " ").trim().toLocaleLowerCase("de-DE");
}

function appendCell(row, tagName, value, className) {
    const cell = document.createElement(tagName);
    if (tagName === "th") cell.scope = "row";
    if (className) cell.className = className;
    cell.textContent = value;
    row.appendChild(cell);
    return cell;
}

/** Abstand zum unmittelbar darüberstehenden Spieler; bei Gleichstand oder Spitze „–“. */
export function gapsToPreviousPlayer(players) {
    return players.map((player, index) => {
        if (index === 0) return "–";
        const gap = Number(players[index - 1].spiele) - Number(player.spiele);
        return gap > 0 ? String(gap) : "–";
    });
}

function showSeasonDetails(seasonData, gapLabel, available) {
    const registered = Boolean(seasonData?.gemeldet);
    const currentSeason = available && Number.isInteger(seasonData?.einsätze)
        ? seasonData.einsätze : (available ? 0 : null);
    const seasonLabel = currentSeason === null ? "–"
        : (!registered && currentSeason === 0 ? "–" : String(currentSeason));
    return { registered, seasonLabel, gapLabel };
}

function renderStats(data, season) {
    metrics(document.getElementById("rank-kpis"), {
        Spieler:data.spieler.length, "Einsätze gesamt":data.spieler.reduce((sum,p)=>sum+p.spiele,0).toLocaleString("de-DE"),
        "Erfasste Saisonpartien":season?.erfassteBegegnungen, Saison:season?.saison
    });
    const podium = document.getElementById("podium");
    for (const player of data.spieler.filter(p=>p.rang<=3)) {
        const card = el("div",null,"place place-"+player.rang);
        const info = season?.podium?.[player.name];
        const since = info ? (info.mindestens ? "Mindestens seit Saison " : "Seit Saison ")+info.saison : "Beginn nicht belegt";
        card.append(el("strong",player.rang),el("b",player.name),
            el("span",player.spiele+" Einsätze"),el("small",since));
        podium.append(card);
    }
    const bars = document.getElementById("season-bars");
    const leaders = (season?.spieler || []).filter(p=>p.einsätze>0)
        .sort((a,b)=>b.einsätze-a.einsätze || a.name.localeCompare(b.name,"de")).slice(0,5);
    bars.append(el("p",leaders.length ? "Meiste Einsätze in der Saison "+season.saison :
        (season ? "Noch keine Einsätze erfasst." : "Saisondaten derzeit nicht verfügbar.")));
    for (const player of leaders) {
        const label = el("div",player.name);
        label.append(el("b",player.einsätze));
        const bar = el("progress");
        bar.setAttribute("aria-label",player.name+" · Einsätze");
        bar.max = leaders[0].einsätze;
        bar.value = player.einsätze;
        bars.append(label,bar);
    }
}

function sortable(tbody) {
    const headers = [...tbody.closest("table").tHead.rows[0].cells];
    headers.forEach((head,index) => {
        const button = el("button",head.textContent);
        head.replaceChildren(button);
        button.onclick = () => {
            const desc = head.getAttribute("aria-sort")==="ascending";
            headers.forEach(h=>h.removeAttribute("aria-sort"));
            head.setAttribute("aria-sort",desc?"descending":"ascending");
            const value = row => index===1 ? row.querySelector(".ranking-player-name").textContent :
                Number(row.cells[index].textContent.replaceAll(".",""));
            const rows = [...tbody.rows].sort((a,b)=>{
                const x=value(a), y=value(b);
                if (Number.isNaN(x) || Number.isNaN(y)) return Number(Number.isNaN(x))-Number(Number.isNaN(y));
                const delta = index===1 ? x.localeCompare(y,"de") : x-y;
                return (desc ? -1 : 1)*delta;
            });
            tbody.replaceChildren(...rows);
        };
    });
}

export async function initEwigeRangliste() {
    const tbody = document.getElementById("rangliste-body");
    const status = document.getElementById("rangliste-status");
    const stand = document.getElementById("rangliste-stand");
    const button = document.getElementById("rangliste-export");
    const search = document.getElementById("searchInput");
    const seasonInfo = document.getElementById("rangliste-saisoninfo");
    if (!tbody || !status || !button || !stand) return;

    try {
        // Die Rangliste bleibt nutzbar, selbst wenn optionale Saisoninformationen fehlen.
        const [data, seasonRequest] = await Promise.all([
            fetchJson(DATA_URL, { cache: "no-cache" }),
            fetchJson(SEASON_URL, { cache: "no-cache" }).catch(error => {
                console.warn("Saisoninformationen konnten nicht geladen werden:", error);
                return null;
            })
        ]);
        const seasonData = seasonRequest && Array.isArray(seasonRequest.spieler) ? seasonRequest : null;
        const seasonIndex = new Map((seasonData?.spieler || []).map(item => [playerKey(item.name), item]));
        const available = Boolean(seasonData);
        if (!Array.isArray(data.spieler) || !DATE_RE.test(data.masterStichtag)) {
            throw new Error("Ranglistendaten haben ein ungültiges Format.");
        }
        tbody.replaceChildren();
        const fragment = document.createDocumentFragment();
        const gapLabels = gapsToPreviousPlayer(data.spieler);
        for (const [index, item] of data.spieler.entries()) {
            const row = document.createElement("tr");
            const detail = showSeasonDetails(
                seasonIndex.get(playerKey(item.name)), gapLabels[index], available
            );
            if (detail.registered) {
                row.classList.add("ranking-player--registered");
                row.title = "Für diese Saison gemeldet";
            }
            appendCell(row, "th", String(item.rang), "ranking-cell-rank");
            const name = appendCell(row, "td", "", "ranking-cell-name");
            const nameSpan = document.createElement("span");
            nameSpan.className = "ranking-player-name";
            nameSpan.textContent = item.name;
            name.append(nameSpan);
            if (detail.registered) {
                const hiddenText = document.createElement("span");
                hiddenText.className = "visually-hidden";
                hiddenText.textContent = " – für diese Saison gemeldet";
                name.append(hiddenText);
            }
            const mobile = document.createElement("small");
            mobile.className = "ranking-mobile-details";
            mobile.textContent = "Saison: " + detail.seasonLabel +
                " · Abstand: " + detail.gapLabel;
            name.append(mobile);
            appendCell(row, "td", Number(item.spiele).toLocaleString("de-DE"),
                "ranking-cell-number ranking-cell-total");
            appendCell(row, "td", detail.seasonLabel,
                "ranking-cell-number ranking-cell-season");
            appendCell(row, "td", detail.gapLabel,
                "ranking-cell-number ranking-cell-gap");
            fragment.append(row);
        }
        tbody.append(fragment);
        renderStats(data,seasonData);
        sortable(tbody);
        const filter = document.getElementById("registered");
        filter.disabled = !available;
        filter.closest(".ranking-filter").onchange = () => search.dispatchEvent(new Event("input"));
        if (seasonInfo) {
            if (seasonData) {
                seasonInfo.textContent = "Saison " + seasonData.saison + " · " +
                    Number(seasonData.erfassteBegegnungen || 0) +
                    " Begegnungen erfasst · Markierte Spieler sind aktuell für Erwachsenenmannschaften gemeldet.";
            } else {
                seasonInfo.textContent = "Saisoninformationen derzeit nicht verfügbar. Die Gesamteinsätze bleiben sichtbar.";
            }
        }
        const dateLabel = germanDate(data.exportStichtag);
        stand.textContent = "Master: " + germanDate(data.masterStichtag) +
            " · Sicherer CSV-Export bis: " + dateLabel +
            (data.zuletztGeprueft ? " · Letzte Prüfung: " +
                new Date(data.zuletztGeprueft).toLocaleString("de-DE") : "");
        const isUncertain = seasonData && typeof seasonData.fehlendeGespielteBegegnungen === "number"
            ? seasonData.fehlendeGespielteBegegnungen > 0
            : Boolean(data.unvollstaendig);
        status.classList.toggle("ranking-status--warning", isUncertain);
        status.textContent = isUncertain
            ? "Nicht alle gespielten Partien dieser Saison sind erfasst!"
            : "";
        status.hidden = !isUncertain;
        button.disabled = false;
        button.addEventListener("click", () => downloadMaster(data));
        // Die generierten Tabellenzeilen auch bei bereits eingegebenem Suchtext filtern.
        search?.dispatchEvent(new Event("input"));
    } catch (error) {
        console.error("Ewige Rangliste:", error);
        tbody.replaceChildren();
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.textContent = "Die Ewige Rangliste konnte nicht geladen werden.";
        row.append(cell);
        tbody.append(row);
        status.hidden = false;
        status.textContent = "Datenabruf fehlgeschlagen. Bitte später erneut versuchen.";
        if (seasonInfo) seasonInfo.textContent = "";
        status.classList.add("ranking-status--warning");
        button.disabled = true;
    }
}
