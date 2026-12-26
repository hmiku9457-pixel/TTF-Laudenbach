import { el, fixtures, rowFor, sportData, teamLink, upcoming } from "./sport.js";

function fill(body, items, past) {
    body.replaceChildren(...items.map(item => rowFor(item,past,true)));
    if (!items.length) {
        const cell = body.insertRow().insertCell();
        cell.colSpan = past ? 6 : 5;
        cell.textContent = past ? "Noch keine Ergebnisse vorhanden." : "Derzeit stehen keine Spiele an.";
    }
}

// Measure real rows, including wrapped names. Only the natural right column and
// the slider set the available space. Neither depends on the number of rows.
function syncHeight() {
    const right = document.querySelector(".home-right");
    const news = document.querySelector(".home-news");
    const card = document.querySelector(".gamecard");
    const narrow = matchMedia("(max-width: 850px)");
    const more = card.querySelector(".more");
    function fit() {
        const table = card.querySelector(".home-games > div:not([hidden]) table");
        const rows = [...table.tBodies[0].rows];
        rows.forEach((row,index) => row.hidden = narrow.matches && index >= 8);
        if (narrow.matches || !rows.length) return;
        const style = getComputedStyle(card);
        const limit = right.getBoundingClientRect().bottom - parseFloat(style.paddingBottom)
            - parseFloat(style.borderBottomWidth) - more.getBoundingClientRect().height - 2;
        const bottoms = rows.map(row => row.getBoundingClientRect().bottom);
        rows.forEach((row,index) => row.hidden = index > 0 && bottoms[index] > limit);
        // Hiding the widest team name may change column widths.
        while (table.offsetHeight && table.getBoundingClientRect().bottom > limit) {
            const last = rows.findLast(row => !row.hidden);
            if (!last || last===rows[0]) break;
            last.hidden = true;
        }
    }
    const observer = new ResizeObserver(() => requestAnimationFrame(fit));
    [news,right,more].forEach(target => observer.observe(target));
    narrow.addEventListener("change",fit);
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
    const fit = syncHeight();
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
