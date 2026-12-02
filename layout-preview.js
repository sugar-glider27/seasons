"use strict";
// TEMPORARY: a switcher for comparing layouts of the paint step.
// To remove: delete this file and layout-preview.css, and their two tags in index.html.
// It reuses app.js globals (world, ring, paintRegions, paintRegion, hoverRegion, revealed, brush, drawWorld).
(() => {
    const layouts = [
        ["current", "Current"],
        ["column", "Column"],
        ["brush", "Brush size"],
        ["swipe", "Swipe row"],
        ["sticky", "Sticky map"],
        ["dropdown", "Dropdown"],
        ["menu", "Toolbar menu"],
    ];

    // Group the paint pieces so each layout can arrange them with CSS only.
    const tools = $("brushTools");
    const frame = document.querySelector("#studio .world-frame");
    const legend = document.querySelector("#studio .legend");
    const regions = document.querySelector("#studio .regionPaint");
    const row = document.createElement("div");
    row.className = "paint-row";
    const head = document.createElement("div");
    head.className = "paint-head";
    frame.before(row);
    head.append(tools, frame);
    row.append(head, legend, regions);

    // Short names for the narrow latitude strip on phones.
    const shorts = ["Arctic", "N mid", "Tropics", "S mid", "Antarc.", "Land", "Ocean"];
    $("regionChips").querySelectorAll("button").forEach((b, k) => {
        const short = document.createElement("i");
        short.className = "short";
        short.textContent = shorts[k];
        b.append(short);
    });

    // Brush size switch: Spot (normal brush), Band, Land / ocean.
    let mode = "spot", layout = "current";
    const scope = document.createElement("div");
    scope.className = "switch scope";
    scope.setAttribute("role", "group");
    scope.setAttribute("aria-label", "Brush size");
    for (const [m, text] of [["spot", "Spot"], ["band", "Band"], ["lo", "Land / ocean"]]) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.mode = m;
        b.textContent = text;
        b.onclick = () => setMode(m);
        scope.append(b);
    }
    tools.querySelector(".history").before(scope);

    const hint = document.createElement("p");
    hint.className = "brush-hint";
    hint.setAttribute("aria-live", "polite");
    head.append(hint);
    const hints = {
        spot: "Drag to paint around the cursor.",
        band: "Tap the map to paint the whole latitude band you tap.",
        lo: "Tap land to paint all land, or the sea to paint all ocean.",
    };
    function say(region, done) {
        if (!region) { hint.textContent = hints[mode]; return; }
        hint.textContent = (done ? "Painted " : "Tap to paint ") + region.name + " · " +
            Math.round(region.share * 100) + "% of Earth · " + (brush > 0 ? "+" : "−") + regionStep.toFixed(1) + "°C";
    }
    function setMode(m) {
        mode = m;
        frame.dataset.scope = m;
        scope.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === m));
        hoverRegion = null;
        drawWorld();
        say();
    }

    const active = () => layout === "brush" && mode !== "spot" && !revealed;
    function regionAt(e) {
        const [x, y] = position(e, world), i = cell(x * 360 - 180, 90 - y * 180);
        if (mode === "band") return paintRegions.slice(0, 5).find(r => r.weight[i] === 1);
        return WORLD.fraction[i] >= .5 ? paintRegions[5] : paintRegions[6];
    }
    const down = world.onpointerdown, move = world.onpointermove, leave = world.onpointerleave;
    world.onpointerdown = e => {
        if (!active()) return down(e);
        const region = regionAt(e);
        paintRegion(region);
        hoverRegion = region;
        drawWorld();
        say(region, true);
        if (e.pointerType === "touch") setTimeout(() => { hoverRegion = null; drawWorld(); }, 700);
    };
    world.onpointermove = e => {
        if (!active()) return move(e);
        ring.hidden = true;
        const region = regionAt(e);
        if (region !== hoverRegion) { hoverRegion = region; drawWorld(); }
        if (e.pointerType !== "touch") say(region);
    };
    world.onpointerleave = e => {
        if (active()) { hoverRegion = null; drawWorld(); say(); }
        if (leave) leave(e);
    };

    // Dropdown: pick a region from a menu, then press Paint. The chosen region is highlighted on the map.
    const drop = document.createElement("div");
    drop.className = "region-drop";
    drop.innerHTML = '<label for="regionSelect">Paint a whole region</label><select id="regionSelect"></select><button type="button" id="regionGo"></button>';
    head.append(drop);
    const select = drop.querySelector("select"), go = drop.querySelector("button");
    paintRegions.forEach((r, k) => select.add(new Option(r.name + " · " + Math.round(r.share * 100) + "% of Earth", k)));
    const picked = () => paintRegions[+select.value];
    const labelGo = () => { go.textContent = "Paint " + (brush > 0 ? "+" : "−") + regionStep.toFixed(1) + "°C"; go.dataset.brush = brush > 0 ? "warm" : "cool"; };
    const showPicked = on => { if (revealed) return; hoverRegion = on ? picked() : null; drawWorld(); };
    select.onchange = select.onfocus = () => showPicked(true);
    select.onblur = () => { if (document.activeElement !== go) showPicked(false); };
    go.onpointerenter = go.onfocus = () => showPicked(true);
    go.onpointerleave = () => { if (document.activeElement !== select) showPicked(false); };
    go.onblur = () => showPicked(false);
    go.onclick = () => { paintRegion(picked()); showPicked(true); };
    $("warmer").addEventListener("click", labelGo);
    $("cooler").addEventListener("click", labelGo);
    labelGo();

    // Toolbar menu: a "Paint a region" button next to the brush opens a list of regions.
    // Hovering or focusing an item highlights it on the map; clicking paints it and keeps the menu open.
    const menu = document.createElement("div");
    menu.className = "region-menu";
    menu.innerHTML = '<button type="button" class="region-menu-btn" aria-haspopup="true" aria-expanded="false">Paint a region <span aria-hidden="true">▾</span></button>' +
        '<div class="region-menu-list" role="menu" hidden><p class="region-menu-step"></p></div>';
    tools.querySelector(".switch").after(menu);
    const menuBtn = menu.querySelector(".region-menu-btn"), list = menu.querySelector(".region-menu-list"), step = menu.querySelector(".region-menu-step");
    const items = paintRegions.map((r, k) => {
        if (k === 5) list.append(Object.assign(document.createElement("hr"), { role: "separator" }));
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "menuitem");
        b.innerHTML = "<span></span><small></small>";
        b.firstChild.textContent = r.name;
        b.lastChild.textContent = (r.share < .01 ? (r.share * 100).toFixed(1) : Math.round(r.share * 100)) + "%";
        b.onclick = () => { paintRegion(r); hoverRegion = r; drawWorld(); };
        b.onpointerenter = b.onfocus = () => { hoverRegion = r; drawWorld(); };
        b.onpointerleave = () => { if (hoverRegion === r && document.activeElement !== b) { hoverRegion = null; drawWorld(); } };
        list.append(b);
        return b;
    });
    const labelStep = () => {
        step.textContent = (brush > 0 ? "+" : "−") + regionStep.toFixed(1) + "°C per click";
        list.dataset.brush = brush > 0 ? "warm" : "cool";
    };
    function openMenu(open, focusFirst) {
        list.hidden = !open;
        menuBtn.setAttribute("aria-expanded", open);
        if (open) { labelStep(); if (focusFirst) items[0].focus(); }
        else { hoverRegion = null; drawWorld(); }
    }
    menuBtn.onclick = () => openMenu(list.hidden, false);
    menuBtn.onkeydown = e => { if (e.key === "ArrowDown") { e.preventDefault(); openMenu(true, true); } };
    list.onkeydown = e => {
        const k = items.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            items[(k + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
        } else if (e.key === "Escape") { openMenu(false); menuBtn.focus(); }
    };
    document.addEventListener("pointerdown", e => { if (!list.hidden && !menu.contains(e.target)) openMenu(false); });
    $("warmer").addEventListener("click", labelStep);
    $("cooler").addEventListener("click", labelStep);

    // The floating switcher.
    const panel = document.createElement("div");
    panel.className = "layout-preview";
    panel.innerHTML = "<b>Layout</b><small>temporary preview</small>";
    for (const [key, text] of layouts) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.layout = key;
        b.textContent = text;
        b.onclick = () => setLayout(key);
        panel.append(b);
    }
    document.body.append(panel);

    function setLayout(key) {
        layout = key;
        document.body.dataset.layout = key;
        panel.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.layout === key));
        if (key !== "brush") setMode("spot");
        hoverRegion = null;
        drawWorld();
        localStorage.setItem("layoutPreview", key);
        const url = new URL(location.href);
        url.searchParams.set("layout", key);
        window.history.replaceState(null, "", url);
    }

    const start = new URLSearchParams(location.search).get("layout") || localStorage.getItem("layoutPreview");
    setMode("spot");
    setLayout(layouts.some(([k]) => k === start) ? start : "current");
})();
