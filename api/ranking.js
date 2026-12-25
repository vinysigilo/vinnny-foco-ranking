"use strict";

function pad(n) {
  return String(n).padStart(2, "0");
}

function getBrazilNowParts() {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
  const parts = {};
  for (const p of fmt.formatToParts(new Date())) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return parts;
}

function dkeyFromYMD(y, m, d) {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function fmtAgo(isoStr) {
  const ms = Date.now() - Date.parse(isoStr || "");
  if (!Number.isFinite(ms) || ms < 0) return "Offline";
  const mins = Math.floor(ms / 60000);
  if (mins < 2) return "Online agora";
  if (mins < 60) return `Visto há ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Visto há ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `Visto há ${days}d`;
}

const MONTH_NAMES_PT = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

async function fetchRankingData() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
  const apiKey = String(process.env.SUPABASE_KEY || "").trim();
  const groupKey = String(process.env.GROUP_KEY || "").trim();

  if (!url || !apiKey) {
    throw new Error("Configuração do Supabase ausente no servidor.");
  }

  const headers = {
    apikey: apiKey,
    Accept: "application/json"
  };
  if (groupKey) headers["x-group-key"] = groupKey;

  const now = getBrazilNowParts();
  const todayUtc = new Date(Date.UTC(now.year, now.month - 1, now.day));
  const tk = dkeyFromYMD(now.year, now.month, now.day);
  const curMonthKey = `${now.year}-${pad(now.month)}`;

  const prevDate = new Date(Date.UTC(now.year, now.month - 2, 1));
  const prevY = prevDate.getUTCFullYear();
  const prevM = prevDate.getUTCMonth() + 1;
  const prevMonthKey = `${prevY}-${pad(prevM)}`;
  const minDayKey = dkeyFromYMD(prevY, prevM, 1);

  const dow = (todayUtc.getUTCDay() + 6) % 7; // Segunda = 0
  const weekStartDate = new Date(todayUtc.getTime() - dow * 86400000);
  const weekStartKey = dkeyFromYMD(
    weekStartDate.getUTCFullYear(),
    weekStartDate.getUTCMonth() + 1,
    weekStartDate.getUTCDate()
  );

  const [resM, resD] = await Promise.all([
    fetch(`${url}/rest/v1/members?select=*`, { headers }),
    fetch(`${url}/rest/v1/daily_focus?select=member_id,day,focus_mins,pomos&day=gte.${minDayKey}`, { headers })
  ]);

  if (!resM.ok) throw new Error(`Supabase members HTTP ${resM.status}`);
  if (!resD.ok) throw new Error(`Supabase daily_focus HTTP ${resD.status}`);

  const members = await resM.json();
  const daily = await resD.json();

  const byMem = {};
  for (const row of daily) {
    if (!byMem[row.member_id]) byMem[row.member_id] = {};
    byMem[row.member_id][row.day] = {
      mins: Number(row.focus_mins) || 0,
      pomos: Number(row.pomos) || 0
    };
  }

  const curDaysCount = new Date(Date.UTC(now.year, now.month, 0)).getUTCDate();
  const prevDaysCount = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
  const curStartDow = (new Date(Date.UTC(now.year, now.month - 1, 1)).getUTCDay() + 6) % 7;
  const prevStartDow = (new Date(Date.UTC(prevY, prevM - 1, 1)).getUTCDay() + 6) % 7;

  const monthsMeta = [
    {
      key: curMonthKey,
      label: `${MONTH_NAMES_PT[now.month - 1]} ${now.year}`,
      short: MONTH_NAMES_PT[now.month - 1].slice(0, 3),
      days: curDaysCount,
      startDow: curStartDow,
      today: now.day
    },
    {
      key: prevMonthKey,
      label: `${MONTH_NAMES_PT[prevM - 1]} ${prevY}`,
      short: MONTH_NAMES_PT[prevM - 1].slice(0, 3),
      days: prevDaysCount,
      startDow: prevStartDow,
      today: prevDaysCount
    }
  ];

  const out = [];
  for (const m of members) {
    const dMap = byMem[m.id] || {};
    let todayM = 0, weekM = 0, monthM = 0;
    let todayP = 0, weekP = 0, monthP = 0;

    for (const k of Object.keys(dMap)) {
      const v = dMap[k];
      if (k === tk) { todayM += v.mins; todayP += v.pomos; }
      if (k >= weekStartKey && k <= tk) { weekM += v.mins; weekP += v.pomos; }
      if (k.startsWith(curMonthKey)) { monthM += v.mins; monthP += v.pomos; }
    }

    const buildMonthArrays = (monthKey, totalDays, maxDay) => {
      const minsArr = [];
      const pomosArr = [];
      for (let d = 1; d <= totalDays; d++) {
        if (d > maxDay) { minsArr.push(null); pomosArr.push(0); continue; }
        const k = `${monthKey}-${pad(d)}`;
        const entry = dMap[k];
        minsArr.push(entry ? entry.mins : 0);
        pomosArr.push(entry ? entry.pomos : 0);
      }
      return { minsArr, pomosArr };
    };

    const curCal = buildMonthArrays(curMonthKey, curDaysCount, now.day);
    const prevCal = buildMonthArrays(prevMonthKey, prevDaysCount, prevDaysCount);

    const stale = (Date.now() - Date.parse(m.updated_at || "")) > 3 * 60 * 1000;
    const isLive = !!m.is_live && !stale;
    const live = isLive
      ? { on: true, act: m.live_act || "Focando", c: m.live_color || m.color || "#57d68d" }
      : { on: false, status: stale ? fmtAgo(m.updated_at) : (m.status_text || "Offline") };

    out.push({
      id: m.id,
      name: m.name || "Sem nome",
      init: m.initials || String(m.name || "VF").slice(0, 2).toUpperCase(),
      color: m.color || "#3f7cff",
      bg: m.bg || "#0d1836",
      streak: Number(m.streak) || 0,
      live,
      today: todayM,
      week: weekM,
      month: monthM,
      pomos: { today: todayP, week: weekP, month: monthP },
      cal: { [curMonthKey]: curCal.minsArr, [prevMonthKey]: prevCal.minsArr },
      calPomos: { [curMonthKey]: curCal.pomosArr, [prevMonthKey]: prevCal.pomosArr },
      apps: {
        today: Array.isArray(m.apps_today) ? m.apps_today : [],
        week: Array.isArray(m.apps_week) ? m.apps_week : []
      },
      socials: Array.isArray(m.socials) ? m.socials : [],
      updatedAt: m.updated_at || null
    });
  }

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    todayKey: tk,
    monthsMeta,
    members: out
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  try {
    const data = await fetchRankingData();
    res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=30");
    return res.status(200).json(data);
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err && err.message ? err.message : "Erro ao consultar ranking"
    });
  }
};
