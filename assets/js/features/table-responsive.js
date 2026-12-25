// All columns, labels and values stay in the document at every breakpoint.
export function initTableScrollContainers(configs, root = document) {
    const types = new Map(configs.map(config => [config.targetId, config.responsiveType]));
    root.querySelectorAll("table").forEach(table => {
        refreshResponsiveTable(table, types.get(table.tBodies[0]?.id));
    });
}

export function refreshResponsiveTable(table, type) {
    if (type) table.classList.add("table-" + type);
    if (table.matches(".table-schedule,.fixtures,.training,.home-games table,#teamcard table")) {
        table.classList.add("stackable");
        const labels = Array.from(table.tHead.rows[0].cells, cell => cell.textContent);
        for (const row of table.tBodies[0].rows) {
            Array.from(row.cells).forEach((cell,i) => cell.dataset.label = labels[i]);
        }
    }
    if (table.parentElement.closest(".table-scroll, .news-table-wrapper")) return;
    const wrapper = document.createElement("div");
    wrapper.className = "table-scroll";
    wrapper.tabIndex = 0;
    wrapper.setAttribute("role", "region");
    wrapper.setAttribute("aria-label", table.caption?.textContent || "Tabelle");
    table.before(wrapper);
    wrapper.append(table);
}
