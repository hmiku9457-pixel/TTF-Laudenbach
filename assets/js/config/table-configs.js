import { fixture, resultCell, venueCell, sportData } from "../features/sport.js";

const text = value => value == null ? "" : String(value);

async function context(targetId) {
    const data = await sportData();
    return {team:data.teams.find(team => team.id === targetId.split("-")[1]), halls:data.halls};
}

function createGameConfig(targetId, url) {
    return {
        targetId, url,
        responsiveType: "schedule",
        context: () => context(targetId),
        cells: (game, {team,halls}) => {
            const item = fixture(game,team,halls);
            const meta = team.games.find(g => g.datum===game.datum && g.heim===game.heim && g.gast===game.gast);
            return [game.datum,item.time,venueCell(item),item.opponent,resultCell({...item,game:meta||game})];
        },
        emptyMessage: "Für diese Mannschaft sind aktuell keine Spiele eingetragen.",
        errorMessage: "Der Spielplan konnte nicht geladen werden."
    };
}

function createLeagueTableConfig(targetId, url) {
    return {
        targetId,
        url,
        responsiveType: "league",
        context: () => context(targetId),
        decorateRow: (item,row,{team}) => {
            if (item.mannschaft.trim() === team.own) row.classList.add("own-team");
        },
        cells: row => [
            text(row?.rang),
            text(row?.mannschaft),
            text(row?.partien),
            text(row?.siege),
            text(row?.unentschieden),
            text(row?.niederlagen),
            text(row?.spiele),
            text(row?.spieleDifferenz),
            text(row?.punkte)
        ],
        emptyMessage: "Für diese Liga sind aktuell keine Tabellendaten vorhanden.",
        errorMessage: "Die Ligatabelle konnte nicht geladen werden."
    };
}

export const spieleConfigs = [
    createGameConfig("spiele-herren1", "/assets/data/spieleHerren1.json"),
    createGameConfig("spiele-herren2", "/assets/data/spieleHerren2.json"),
    createGameConfig("spiele-herren3", "/assets/data/spieleHerren3.json"),
    createGameConfig("spiele-herren4", "/assets/data/spieleHerren4.json"),
    createGameConfig("spiele-herren5", "/assets/data/spieleHerren5.json"),
    createGameConfig("spiele-jugend1", "/assets/data/spieleJugend1.json"),
    createGameConfig("spiele-jugend2", "/assets/data/spieleJugend2.json")
];

export const tabellenConfigs = [
    createLeagueTableConfig("tabelle-herren1", "/assets/data/tabelleHerren1.json"),
    createLeagueTableConfig("tabelle-herren2", "/assets/data/tabelleHerren2.json"),
    createLeagueTableConfig("tabelle-herren3", "/assets/data/tabelleHerren3.json"),
    createLeagueTableConfig("tabelle-herren4", "/assets/data/tabelleHerren4.json"),
    createLeagueTableConfig("tabelle-herren5", "/assets/data/tabelleHerren5.json"),
    createLeagueTableConfig("tabelle-jugend1", "/assets/data/tabelleJugend1.json"),
    createLeagueTableConfig("tabelle-jugend2", "/assets/data/tabelleJugend2.json")
];
