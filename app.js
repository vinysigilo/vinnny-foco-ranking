(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const CROWN_SVG = `<svg width="24" height="18" viewBox="0 0 24 18" aria-hidden="true"><path d="M2 15h20v2H2zm0-2L0 4l6 4 6-6 6 6 6-4-2 9z" fill="#ffc94a" stroke="#02060f" stroke-width="1.5" stroke-linejoin="miter"/></svg>`;

  const PERIODS = [
    { id: "today", n: "Hoje", title: "Pódio de hoje", kpi: "Total (hoje)" },
    { id: "week", n: "Semana", title: "Pódio da semana", kpi: "Total (semana)" },
    { id: "month", n: "Mês", title: "Pódio do mês", kpi: "Total (mês)" }
  ];

  const state = {
    period: "week",
    query: "",
    data: null,
    openMemberId: null,
    calMonth: null,
    calDay: null,
    progRange: "today",
    loading: false
  };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pad(n) { return String(n).padStart(2, "0"); }

  function fmtMin(m) {
    const mins = Math.max(0, Math.round(Number(m) || 0));
    const h = Math.floor(mins / 60);
    const r = mins % 60;
    if (h === 0) return `${r}m`;
    if (r === 0) return `${h}h`;
    return `${h}h ${r}m`;
  }

  function applyTheme(t) {
    const valid = ["blue", "red", "purple", "green"].includes(t) ? t : "blue";
    document.documentElement.dataset.theme = valid;
    try { localStorage.setItem("vf_rank_theme", valid); } catch (_) {}
    document.querySelectorAll(".pal-btn").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.theme === valid));
    });
  }

  try {
    applyTheme(localStorage.getItem("vf_rank_theme") || "blue");
  } catch (_) {
    applyTheme("blue");
  }

  document.querySelectorAll(".pal-btn").forEach((b) => {
    b.addEventListener("click", () => applyTheme(b.dataset.theme));
  });

  function setSyncStatus(kind, txt) {
    const dot = $("#syncDot");
    dot.className = "sync-dot " + kind;
    $("#syncTxt").textContent = txt;
  }

  async function loadRanking(manual) {
    if (state.loading) return;
    state.loading = true;
    $("#refreshBtn").disabled = true;
    if (manual || !state.data) setSyncStatus("load", "Atualizando...");

    try {
      const res = await fetch("/api/ranking", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `Erro HTTP ${res.status}`);
      }
      state.data = json;
      const hh = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      setSyncStatus("ok", `Online · atualizado às ${hh}`);
      $("#stateBox").hidden = true;
      $("#contentArea").hidden = false;
      render();
      if (state.openMemberId) renderProfileModal();
    } catch (err) {
      setSyncStatus("err", "Falha ao atualizar");
      if (!state.data) {
        const box = $("#stateBox");
        box.hidden = false;
        box.className = "state-box err";
        box.innerHTML = `
          <div class="state-title">NÃO FOI POSSÍVEL CARREGAR</div>
          <div class="state-sub">${esc(err.message || "Erro de conexão com o servidor.")}</div>
          <button type="button" class="btn main-btn" id="retryBtn">Tentar novamente</button>
        `;
        $("#retryBtn").onclick = () => loadRanking(true);
      }
    } finally {
      state.loading = false;
      $("#refreshBtn").disabled = false;
    }
  }

  function render() {
    $("#periodBtns").innerHTML = PERIODS.map((p) =>
      `<button type="button" class="chip" data-per="${p.id}" aria-pressed="${state.period === p.id}">${p.n}</button>`
    ).join("");

    if (!state.data) return;
    const members = state.data.members || [];
    const pObj = PERIODS.find((p) => p.id === state.period) || PERIODS[1];

    $("#podTitle").textContent = pObj.title;
    $("#kpiTotLbl").textContent = pObj.kpi;
    $("#memberCount").textContent = members.length === 1 ? "1 integrante" : `${members.length} integrantes`;

    const sorted = [...members].sort((a, b) => (b[state.period] - a[state.period]) || (b.streak - a.streak));
    const totalMins = sorted.reduce((s, m) => s + (m[state.period] || 0), 0);
    const totalPomos = sorted.reduce((s, m) => s + ((m.pomos && m.pomos[state.period]) || 0), 0);
    const liveMembers = sorted.filter((m) => m.live && m.live.on);

    $("#kpiTotVal").textContent = fmtMin(totalMins);
    $("#kpiTotSub").textContent = `${members.length} no grupo`;
    $("#kpiLiveVal").textContent = String(liveMembers.length);
    $("#kpiLiveSub").textContent = liveMembers.length === 1 ? "pessoa focando" : "pessoas focando";
    $("#kpiPomoVal").textContent = String(totalPomos);
    $("#kpiPomoSub").textContent = pObj.n.toLowerCase();

    const podEl = $("#rkPodium");
    podEl.classList.remove("cols-1", "cols-2");
    if (sorted.length === 0) {
      podEl.innerHTML = `<div class="hint" style="grid-column:1/-1;text-align:center">Nenhum integrante sincronizado ainda.</div>`;
    } else {
      let podOrder = [];
      if (sorted.length === 1) {
        podEl.classList.add("cols-1");
        podOrder = [{ m: sorted[0], cls: "p1", lbl: "1º" }];
      } else if (sorted.length === 2) {
        podEl.classList.add("cols-2");
        podOrder = [
          { m: sorted[0], cls: "p1", lbl: "1º" },
          { m: sorted[1], cls: "p2", lbl: "2º" }
        ];
      } else {
        podOrder = [
          { m: sorted[1], cls: "p2", lbl: "2º" },
          { m: sorted[0], cls: "p1", lbl: "1º" },
          { m: sorted[2], cls: "p3", lbl: "3º" }
        ];
      }
      podEl.innerHTML = podOrder.map(({ m, cls, lbl }) => `
        <div class="rk-pod ${cls}" data-member="${esc(m.id)}" role="button" tabindex="0">
          ${cls === "p1" ? CROWN_SVG : ""}
          <span class="rk-pod-rank">${lbl}</span>
          <div class="rk-av" style="background:${esc(m.bg)};border-color:${esc(m.color)};color:${esc(m.color)}">${esc(m.init)}</div>
          <div class="rk-pod-name">${esc(m.name)}</div>
          <div class="rk-pod-time">${fmtMin(m[state.period])}</div>
          <div class="rk-pod-meta">${(m.pomos && m.pomos[state.period]) || 0} pomos · ${m.streak}d</div>
          ${m.live && m.live.on
            ? `<span class="rk-live-pill">● ${esc(m.live.act)}</span>`
            : `<span class="rk-pod-meta">${esc((m.live && m.live.status) || "Offline")}</span>`}
        </div>
      `).join("");
    }

    const grpBar = $("#rkGrpBar");
    if (totalMins > 0) {
      grpBar.innerHTML = sorted
        .filter((m) => m[state.period] > 0)
        .map((m) => `<i style="flex:${m[state.period]};background:${esc(m.color)}" title="${esc(m.name)}: ${fmtMin(m[state.period])}"></i>`)
        .join("");
    } else {
      grpBar.innerHTML = "";
    }

    const q = state.query.trim().toLowerCase();
    const maxM = Math.max(1, sorted[0] ? sorted[0][state.period] : 1);
    const filtered = sorted
      .map((m, idx) => ({ m, rank: idx + 1 }))
      .filter(({ m }) => !q || m.name.toLowerCase().includes(q));

    if (filtered.length === 0) {
      $("#rkBoard").innerHTML = `<div class="hint" style="text-align:center;margin:12px 0">Ninguém encontrado para "${esc(state.query)}".</div>`;
    } else {
      $("#rkBoard").innerHTML = filtered.map(({ m, rank }) => {
        const posCls = rank === 1 ? "g" : rank === 2 ? "s" : rank === 3 ? "b" : "";
        const pct = m[state.period] > 0 ? (m[state.period] / maxM * 100).toFixed(1) : 0;
        return `
          <div class="rk-row" data-member="${esc(m.id)}" role="button" tabindex="0">
            <span class="rk-pos ${posCls}">#${rank}</span>
            <span class="rk-av-sm" style="background:${esc(m.bg)};border-color:${esc(m.color)};color:${esc(m.color)}">${esc(m.init)}</span>
            <div class="rk-who">
              <div class="rk-who-top">${esc(m.name)}</div>
              <div class="rk-who-sub ${m.live && m.live.on ? "on" : ""}">${m.live && m.live.on ? `● Focando · ${esc(m.live.act)}` : esc((m.live && m.live.status) || "Offline")}</div>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${esc(m.color)}"></div></div>
            <span class="rk-streak">${m.streak}d</span>
            <span class="rk-hrs">${fmtMin(m[state.period])}</span>
          </div>`;
      }).join("");
    }

    $("#liveCount").textContent = `${liveMembers.length} ao vivo`;
    if (liveMembers.length === 0) {
      $("#rkLiveList").innerHTML = `<div class="hint" style="margin-top:4px">Ninguém com o Pomodoro ativo neste instante.</div>`;
    } else {
      $("#rkLiveList").innerHTML = liveMembers.map((m) => `
        <div class="rk-live-item" data-member="${esc(m.id)}" role="button" tabindex="0">
          <span class="rk-av-sm" style="background:${esc(m.bg)};border-color:${esc(m.color)};color:${esc(m.color)}">${esc(m.init)}</span>
          <div class="info">
            <div class="nm">${esc(m.name)}</div>
            <div class="act" style="color:${esc(m.live.c || "var(--grn)")}">● ${esc(m.live.act)}</div>
          </div>
          <span class="tm">${fmtMin(m.today)}</span>
        </div>
      `).join("");
    }
  }

  function openProfile(id) {
    state.openMemberId = id;
    const monthsMeta = (state.data && state.data.monthsMeta) || [];
    state.calMonth = monthsMeta[0] ? monthsMeta[0].key : null;
    state.calDay = monthsMeta[0] ? monthsMeta[0].today : 1;
    state.progRange = "today";
    $("#profBg").hidden = false;
    document.body.style.overflow = "hidden";
    renderProfileModal();
  }

  function closeProfile() {
    state.openMemberId = null;
    $("#profBg").hidden = true;
    document.body.style.overflow = "";
  }

  function renderProfileModal() {
    if (!state.data || !state.openMemberId) return;
    const m = (state.data.members || []).find((x) => x.id === state.openMemberId);
    if (!m) { closeProfile(); return; }

    const av = $("#profAv");
    av.textContent = m.init;
    av.style.background = m.bg;
    av.style.borderColor = m.color;
    av.style.color = m.color;

    $("#profName").textContent = m.name;
    $("#profSub").innerHTML = m.live && m.live.on
      ? `<span style="color:var(--grn)">● Focando agora · ${esc(m.live.act)}</span> · ${m.streak}d seguidos`
      : `${esc((m.live && m.live.status) || "Offline")} · ${m.streak}d seguidos`;

    $("#profStats").innerHTML = `
      <div class="stat-box"><div class="lbl">Hoje</div><div class="v">${fmtMin(m.today)}</div></div>
      <div class="stat-box"><div class="lbl">Semana</div><div class="v">${fmtMin(m.week)}</div></div>
      <div class="stat-box"><div class="lbl">Mês</div><div class="v">${fmtMin(m.month)}</div></div>
      <div class="stat-box"><div class="lbl">Pomos (mês)</div><div class="v">${(m.pomos && m.pomos.month) || 0}</div></div>
    `;

    const monthsMeta = state.data.monthsMeta || [];
    if (monthsMeta.length) {
      if (!monthsMeta.some((x) => x.key === state.calMonth)) state.calMonth = monthsMeta[0].key;
      $("#pcalTabs").innerHTML = monthsMeta.map((mo) =>
        `<button type="button" class="pcal-tab" data-pmo="${mo.key}" aria-pressed="${state.calMonth === mo.key}">${esc(mo.short)}</button>`
      ).join("");

      const mo = monthsMeta.find((x) => x.key === state.calMonth) || monthsMeta[0];
      const vals = (m.cal && m.cal[mo.key]) || new Array(mo.days).fill(0);
      const pVals = (m.calPomos && m.calPomos[mo.key]) || new Array(mo.days).fill(0);
      if (!state.calDay || state.calDay > mo.today) state.calDay = mo.today;

      let cells = "";
      for (let i = 0; i < mo.startDow; i++) cells += `<div class="pcal-cell empty"></div>`;
      for (let d = 1; d <= mo.days; d++) {
        const v = vals[d - 1];
        const isFut = v === null || d > mo.today;
        const lvl = isFut ? "future" : !v ? "" : v < 90 ? "l1" : v < 180 ? "l2" : v < 300 ? "l3" : "l4";
        const sel = !isFut && d === state.calDay ? "sel" : "";
        cells += `<button type="button" class="pcal-cell ${lvl} ${sel}" ${isFut ? "disabled" : `data-pday="${d}"`}>
          <span class="dn">${d}</span>
          ${!isFut && v > 0 ? `<span class="dm">${v >= 60 ? Math.floor(v / 60) + "h" : v + "m"}</span>` : ""}
        </button>`;
      }
      $("#pcalDays").innerHTML = cells;

      const selVal = vals[state.calDay - 1] || 0;
      const selPomos = pVals[state.calDay - 1] || 0;
      $("#pcalNote").innerHTML = `
        <span><b>${pad(state.calDay)} de ${esc(mo.label)}</b>: ${selVal ? fmtMin(selVal) + " de foco" : "sem foco registrado"}</span>
        <span class="lbl">${selPomos} pomodoro${selPomos === 1 ? "" : "s"}</span>
      `;
      if (monthsMeta.length >= 2) {
        $("#pcalPolicy").textContent = `Histórico online de 2 meses (${monthsMeta[1].short}–${monthsMeta[0].short}).`;
      }
    }

    $("#pprogTabs").innerHTML = `
      <button type="button" class="pcal-tab" data-ppr="today" aria-pressed="${state.progRange === "today"}">Hoje</button>
      <button type="button" class="pcal-tab" data-ppr="week" aria-pressed="${state.progRange === "week"}">Semana</button>
    `;
    const list = (m.apps && m.apps[state.progRange]) || [];
    const maxApp = Math.max(1, ...list.map((a) => a.mins || 0));
    const totalApp = list.reduce((s, a) => s + (a.mins || 0), 0);

    if (list.length === 0) {
      $("#pprogList").innerHTML = `<div class="hint" style="margin-top:0">Sem registro de programas neste período.</div>`;
    } else {
      $("#pprogList").innerHTML = list.map((a) => {
        const pct = totalApp > 0 ? (a.mins / maxApp * 100).toFixed(1) : 0;
        return `
          <div class="pprog-row">
            <div class="pprog-top">
              <span class="pprog-ic" style="background:${esc(a.bg)};border-color:${esc(a.c)};color:${esc(a.c)}">${esc(a.tag)}</span>
              <span class="pprog-name">${esc(a.name)}</span>
              <span class="pprog-hrs">${fmtMin(a.mins)}</span>
            </div>
            <div class="bar-track" style="height:8px"><div class="bar-fill" style="width:${pct}%;background:${esc(a.c)}"></div></div>
          </div>`;
      }).join("");
    }
    $("#pprogHint").textContent = `Total ativo (${state.progRange === "today" ? "hoje" : "últimos 7 dias"}): ${fmtMin(totalApp)}.`;

    const socs = m.socials || [];
    $("#profSocCard").hidden = socs.length === 0;
    $("#profSocList").innerHTML = socs.map((s) => `
      <a class="soc-link" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">
        <span class="soc-tag" style="background:${esc(s.bg)};border-color:${esc(s.c)};color:${esc(s.c)}">${esc(s.net)}</span>
        <span class="soc-handle">${esc(s.label)}</span>
        <span style="color:var(--dim)">↗</span>
      </a>
    `).join("");
  }

  document.addEventListener("click", (e) => {
    const per = e.target.closest("[data-per]");
    if (per) { state.period = per.dataset.per; render(); return; }

    const pmo = e.target.closest("[data-pmo]");
    if (pmo) { state.calMonth = pmo.dataset.pmo; state.calDay = null; renderProfileModal(); return; }

    const pday = e.target.closest("[data-pday]");
    if (pday) { state.calDay = Number(pday.dataset.pday); renderProfileModal(); return; }

    const ppr = e.target.closest("[data-ppr]");
    if (ppr) { state.progRange = ppr.dataset.ppr; renderProfileModal(); return; }

    const mem = e.target.closest("[data-member]");
    if (mem) { openProfile(mem.dataset.member); return; }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.openMemberId) closeProfile();
    if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-member]")) {
      e.preventDefault();
      openProfile(e.target.dataset.member);
    }
  });

  $("#searchInput").addEventListener("input", (e) => {
    state.query = e.target.value;
    render();
  });

  $("#refreshBtn").addEventListener("click", () => loadRanking(true));
  $("#profClose").addEventListener("click", closeProfile);
  $("#profBg").addEventListener("click", (e) => {
    if (e.target === $("#profBg")) closeProfile();
  });

  loadRanking(false);
  setInterval(() => loadRanking(false), 60000);
})();
