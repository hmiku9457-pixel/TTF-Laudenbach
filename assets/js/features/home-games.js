import { el, fixtures, rowFor, sportData, teamLink, upcoming } from "./sport.js";

function fill(body, items, past) {
    body.replaceChildren(...items.map(item => rowFor(item,past,true)));
    if (!items.length) {
        const cell = body.insertRow().insertCell();
        cell.colSpan = past ? 6 : 5;
        cell.textContent = past ? "Noch keine Ergebnisse vorhanden." : "Derzeit stehen keine Spiele an.";
    }
}

// The initial desktop count still depends on the available height and wrapped
// team names. Measure against the original navigation boundary, before paging.
function initPaging(card) {
    const narrow = matchMedia("(max-width: 850px)");
    const pager = card.querySelector(".game-pager");
    const count = pager.querySelector("[role=status]");
    const button = pager.querySelector("button");
    const links = card.querySelector(".more");
    const extra = new Map();

    function fit() {
        const panel = card.querySelector(".home-games > div:not([hidden])");
        const region = panel.querySelector(".table-scroll");
        const rows = [...region.querySelectorAll("tbody tr")];
        if (!rows.length || rows[0].cells.length === 1) {
            pager.hidden = true;
            return;
        }

        pager.hidden = false;
        button.hidden = false;
        const scroll = region.scrollTop;
        region.style.removeProperty("--game-padding");
        let initial = 8;
        if (!narrow.matches) {
            rows.forEach(row => row.hidden = false);
            const limit = links.getBoundingClientRect().top - 2;
            const offset = region.scrollTop;
            const firstOutside = rows.findIndex(row => row.getBoundingClientRect().bottom + offset > limit);
            initial = firstOutside < 0 ? rows.length : Math.max(1, firstOutside);

            // Share the space needed by the pager across the original table rows.
            // For a stacked row only its outer padding changes, never the field gaps.
            const bottom = rows[initial - 1].getBoundingClientRect().bottom + offset;
            const deficit = bottom - pager.getBoundingClientRect().top + 1;
            if (deficit > 0) {
                const stacked = getComputedStyle(rows[0]).display === "grid";
                const padding = parseFloat(getComputedStyle(stacked ? rows[0] : rows[0].cells[0]).paddingTop);
                region.style.setProperty("--game-padding", Math.max(4, padding - deficit / (2 * initial)) + "px");
            }
        }

        const shown = Math.min(rows.length, initial + (extra.get(panel) || 0));
        rows.forEach((row, i) => row.hidden = i >= shown);
        const complete = shown === rows.length;
        count.textContent = shown + " von " + rows.length + " Spielen angezeigt";
        button.hidden = rows.length <= initial;
        button.setAttribute("aria-controls", panel.id);
        button.classList.toggle("collapse", complete);
        button.textContent = complete ? "Weniger Spiele anzeigen" : "Mehr Spiele laden";
        region.scrollTop = scroll;
    }

    button.addEventListener("click", () => {
        const panel = document.getElementById(button.getAttribute("aria-controls"));
        const collapse = button.classList.contains("collapse");
        extra.set(panel, collapse ? 0 : (extra.get(panel) || 0) + 5);
        fit();
        if (collapse) {
            panel.querySelector(".table-scroll").scrollTop = 0;
            if (narrow.matches) card.scrollIntoView({block:"start"});
        }
    });
    const observer = new ResizeObserver(() => requestAnimationFrame(fit));
    [card, links, card.querySelector(".home-games-tabs")].forEach(target => observer.observe(target));
    narrow.addEventListener("change", fit);
    document.fonts.ready.then(fit);
    return fit;
}

export async function initHomeGames() {
    const next = document.getElementById("spiele-startseite");
    const past = document.getElementById("spiele-vergangen");
    const teams = document.getElementById("home-teams");
    try {
        const data = await sportData();
        const all = fixtures(data.teams,data.halls);
        fill(next,upcoming(all),false);
        fill(past,all.filter(i=>i.played).reverse(),true);
        for (const team of data.teams) {
            const row = teams.insertRow();
            row.insertCell().append(teamLink(team));
            for (const value of [team.league,team.stats.partien,team.stats.rang,team.stats.punkte])
                row.append(el("td",value || "–"));
        }
    } catch (error) {
        [next,past,teams].forEach(body => {
            const cell = body.insertRow().insertCell();
            cell.colSpan = body.closest("table").tHead.rows[0].cells.length;
            cell.textContent = "Die Sportdaten konnten nicht geladen werden.";
        });
        console.error(error);
    }
    const fit = initPaging(document.querySelector(".gamecard"));
    const buttons = [...document.querySelectorAll("[data-home-games-view]")];
    buttons.forEach(button => button.addEventListener("click", () => {
        for (const other of buttons) {
            const selected = other===button;
            other.classList.toggle("is-active",selected);
            other.setAttribute("aria-pressed",String(selected));
            document.getElementById(other.getAttribute("aria-controls")).hidden = !selected;
        }
        fit();
    }));
    fit();
}
