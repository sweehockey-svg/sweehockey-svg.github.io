/*
  ECL 27 – Svenska lagbyggen.
  Deterministic renderer: Spring baseline + chronological events from
  ecl27-team-builds-source-enrichment.js. No MutationObserver.
*/
(function () {
  "use strict";

  let ecl27RendererReady = false;
  const ROUTE_PREFIX = "#/lagbygge";
  const isBuildsRoute = () => String(location.hash || "").split("?")[0].replace(/\/$/, "") === ROUTE_PREFIX;

  function mountSourceState(kind, title, message) {
    if (!isBuildsRoute()) return false;
    const host = document.querySelector("#teamBuildsMount");
    if (!host) return false;

    document.querySelector("#ecl27TeamBuilds")?.remove();
    let section = document.querySelector("#ecl27TeamBuildsV2");
    if (!section) {
      section = document.createElement("section");
      section.id = "ecl27TeamBuildsV2";
      section.className = "ecl27v2";
      host.append(section);
    }
    section.dataset.ecl27Loading = kind;
    section.innerHTML = `<div style="margin:28px 0 44px;padding:28px 30px;border:1px solid #172839;border-radius:18px;background:#02080e;color:#f5f1e8"><p style="margin:0 0 7px;color:#57e6dc;font-size:10px;font-weight:900;letter-spacing:.12em">${kind === "error" ? "KUNDE INTE HÄMTA DATA" : "HÄMTAR DATA"}</p><h3 style="margin:0 0 8px;font-size:28px">${title}</h3><p style="margin:0;color:#91a4b4">${message}</p></div>`;
    return true;
  }

  function scheduleLoadingState() {
    [0,80,220,500,1000,1800,3000].forEach((delay) => {
      window.setTimeout(() => {
        if (ecl27RendererReady) return;
        mountSourceState("loading", "Laddar svenska lagbyggen…", "Förbereder lagbyggena inför ECL ’27 Winter.");
      }, delay);
    });
  }

  scheduleLoadingState();

  async function startEcl27Renderer() {
    let DATA = window.SEH_ECL27_DATA;
    if (window.SEH_ECL27_DATA_READY && typeof window.SEH_ECL27_DATA_READY.then === "function") {
      try {
        DATA = await window.SEH_ECL27_DATA_READY;
      } catch (error) {
        console.error("[ECL27] source model failed", error);
      }
    }

    ecl27RendererReady = true;
    document.querySelector('#ecl27TeamBuildsV2[data-ecl27-loading="loading"]')?.remove();

    const buildsUnavailable = !DATA || !Array.isArray(DATA.springTeams) || !Array.isArray(DATA.newTeams) ||
      DATA.build === "supabase-loading" || DATA.build === "supabase-error";
    // SCL is archived. Its registered lineup must not replace a Winter work-in-progress.
    DATA = buildsUnavailable
      ? { build:"winter-registration-only", springTeams:[], newTeams:[], events:[], aliases:{} }
      : { ...DATA, officialSclTeams:[] };

  const TEAM_QUERY_PARAM = "ecl27lag";
  const DIVISION_ORDER = Object.freeze({Elite:0,Pro:1,Lite:2,Core:3,Neo:4,Nytt:5});
  const state = {search:"",division:"all",status:"all",unregistered:null};
  const $ = (selector, root=document) => root.querySelector(selector);
  const numberFormat = new Intl.NumberFormat("sv-SE");
  let directoryClient = null;
  let teamPowerPromise = null;
  const teamPowerByName = new Map();

  function norm(value) {
    return String(value || "").trim().toLocaleLowerCase("sv-SE").replace(/\s+/g, " ");
  }

  function teamMatchKey(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g,"")
      .toLocaleLowerCase("sv-SE")
      .replace(/\b(?:e[\s-]?sport|esports)\b/g," ")
      .replace(/[^a-z0-9]+/g," ")
      .replace(/\s+/g," ")
      .trim();
  }

  const registeredDisplay = new Map();
  for (const team of DATA.springTeams) {
    for (const player of team.players || []) registeredDisplay.set(norm(player), String(player));
  }
  for (const value of Object.values(DATA.aliases || {})) registeredDisplay.set(norm(value), value);

  function canonical(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    return DATA.aliases?.[norm(raw)] || registeredDisplay.get(norm(raw)) || raw;
  }

  function playerKey(value) {
    return norm(canonical(value));
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
    })[char]);
  }

  function slug(value) {
    return String(value || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("sv-SE").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  function playerUrl(name) {
    const gt = canonical(name);
    if (typeof window.SEH_playerProfileUrl === "function") {
      try { return window.SEH_playerProfileUrl("", gt); } catch (_) {}
    }
    return `#/spelare/${encodeURIComponent(slug(gt))}`;
  }

  function playerLink(name, className="") {
    const gt = canonical(name);
    return `<a${className ? ` class="${esc(className)}"` : ""} href="${esc(playerUrl(gt))}">${esc(gt)}</a>`;
  }

  const baseTeamDefs = [...DATA.springTeams, ...DATA.newTeams].map((team) => ({
    ...team,
    kind: team.division === "Nytt" ? "new" : "spring"
  }));

  const teamDefs = (() => {
    const defs = baseTeamDefs.map((team) => ({...team}));
    const byExact = new Map(defs.map((team) => [norm(team.name),team]));
    const byMatch = new Map(defs.map((team) => [teamMatchKey(team.name),team]));
    const byLocalTeamId = new Map(
      defs
        .filter((team) => Number(team.teamId) > 0)
        .map((team) => [Number(team.teamId),team])
    );

    for (const official of DATA.officialSclTeams || []) {
      const officialName = String(official.name || "").trim();
      if (!officialName) continue;

      let target =
        byLocalTeamId.get(Number(official.localTeamId) || 0) ||
        byExact.get(norm(officialName)) ||
        byMatch.get(teamMatchKey(officialName)) ||
        null;
      if (!target) {
        target = {
          name:officialName,
          division:"Nytt",
          teamId:null,
          logoName:undefined,
          players:[],
          kind:"new"
        };
        defs.push(target);
        byExact.set(norm(target.name),target);
        byMatch.set(teamMatchKey(target.name),target);
      }

      target.officialScl = true;
      target.officialName = officialName;
      target.localTeamId = Number(official.localTeamId) || Number(target.teamId) || null;
      target.sportsGamerTeamId = Number(official.sportsGamerTeamId) || null;
      target.sportsGamerLeagueId = Number(official.sportsGamerLeagueId) || Number(DATA.sclLeagueId) || 527;
      target.officialRoster = Array.isArray(official.players) ? [...official.players] : [];
      target.officialRegisteredAt = String(official.registeredAt || "");
      target.officialSyncedAt = String(official.syncedAt || DATA.sclRegistrationUpdated || "");
      target.officialLogoUrl = String(official.logoUrl || "");
    }
    return defs;
  })();

  const teamDefByName = new Map(teamDefs.map((team) => [norm(team.name), team]));
  const extraTeamIds = new Map(Object.entries(DATA.extraTeamIds || {}).map(([name,id]) => [norm(name), id]));

  function teamId(name) {
    const def = teamDefByName.get(norm(name));
    if (Number.isInteger(def?.teamId) && def.teamId > 0) return def.teamId;
    const extra = extraTeamIds.get(norm(name));
    return Number.isInteger(extra) && extra > 0 ? extra : null;
  }

  function teamUrl(name) {
    const id = teamId(name);
    return id ? `#/lag/${id}` : "";
  }

  function teamTextLink(name, className="") {
    const label = String(name || "").trim();
    const url = teamUrl(label);
    if (!url) return `<span${className ? ` class="${esc(className)}"` : ""}>${esc(label)}</span>`;
    return `<a${className ? ` class="${esc(className)}"` : ""} href="${esc(url)}">${esc(label)}</a>`;
  }

  function seasonListUrl() {
    return ROUTE_PREFIX;
  }

  function teamBuildUrl(name) {
    return `${ROUTE_PREFIX}?${new URLSearchParams({ [TEAM_QUERY_PARAM]: slug(name) })}`;
  }

  function requestedTeamSlug() {
    return new URLSearchParams(location.hash.split("?")[1] || "").get(TEAM_QUERY_PARAM) || "";
  }

  function dateOnly(at) {
    return String(at || "").slice(0, 10);
  }

  function formatDate(at) {
    const parts = dateOnly(at).split("-");
    const months = ["","jan","feb","mar","apr","maj","jun","jul","aug","sep","okt","nov","dec"];
    return parts.length === 3 ? `${Number(parts[2])} ${months[Number(parts[1])]}` : dateOnly(at);
  }

  function logoUrl(team) {
    // Official SCL registration is the current identity. Never let an older
    // local/Spring logo override it, and an empty official logo means no logo.
    if (team.officialScl) {
      return String(team.officialLogoUrl || "").trim();
    }

    const manifest = window.SEH_TEAM_LOGO_FILES || {};
    const candidates = [team.logoName, team.name, team.springName].filter(Boolean);
    for (const candidate of candidates) {
      const key = `${candidate}.png`.normalize("NFC").toLocaleLowerCase("sv-SE");
      const actual = manifest[key];
      if (actual) return `teamlogos/${encodeURIComponent(actual)}`;
    }
    if (team.officialLogoUrl) return String(team.officialLogoUrl);
    return "";
  }

  function initials(name) {
    return String(name || "?").split(/\s+/).filter(Boolean).slice(0,3).map((part) => part[0]).join("").toUpperCase();
  }

  function buildModel() {
    const teams = new Map(teamDefs.map((def) => [norm(def.name), {...def,roster:new Map(),timeline:[]}])) ;
    const owner = new Map();
    const lastKnownTeam = new Map();

    const teamState = (name) => teams.get(norm(name)) || null;
    const removeFromTeam = (name,key) => teamState(name)?.roster.delete(key);
    const addToTeam = (name,key,display) => teamState(name)?.roster.set(key, canonical(display));
    const pushTimeline = (name,row) => {
      const team = teamState(name);
      if (team) team.timeline.push({...row,team:team.name});
    };

    for (const team of DATA.springTeams) {
      for (const rawPlayer of team.players || []) {
        const player = canonical(rawPlayer);
        const key = playerKey(player);
        if (!key) continue;
        addToTeam(team.name,key,player);
        owner.set(key,team.name);
        lastKnownTeam.set(key,team.name);
      }
    }

    let seq = 0;
    const queue = [];
    for (const event of DATA.moveEvents || []) queue.push({...event,kind:"move",seq:seq++});
    for (const event of DATA.posterMemberships || []) queue.push({...event,kind:"poster",seq:seq++});
    for (const event of DATA.freeAgentEvents || []) queue.push({...event,kind:"fa",seq:seq++});
    for (const event of DATA.rosterSnapshots || []) queue.push({...event,kind:"snapshot",seq:seq++});
    queue.sort((a,b) => String(a.at).localeCompare(String(b.at)) || a.seq - b.seq);

    function moveInto(teamName, rawPlayer, event, visibleIn=true) {
      const player = canonical(rawPlayer);
      const key = playerKey(player);
      if (!key) return;
      const previous = owner.get(key) || "";

      if (previous && norm(previous) !== norm(teamName)) {
        removeFromTeam(previous,key);
        pushTimeline(previous,{
          at:event.at,seq:event.seq - 0.1,type:"out",player,
          otherTeam:teamName,derived:true
        });
      }

      addToTeam(teamName,key,player);
      owner.set(key,teamName);
      lastKnownTeam.set(key,teamName);

      if (visibleIn) {
        pushTimeline(teamName,{
          at:event.at,seq:event.seq,type:"in",player,
          otherTeam:event.otherTeam || (previous && norm(previous) !== norm(teamName) ? previous : ""),
          note:event.note || "",explicit:true
        });
      }
    }

    for (const event of queue) {
      if (event.kind === "poster") {
        moveInto(event.team,event.player,event,false);
        continue;
      }

      if (event.kind === "move") {
        const player = canonical(event.player);
        const key = playerKey(player);
        if (!key) continue;

        if (event.type === "in") {
          moveInto(event.team,player,event,true);
          continue;
        }

        const current = owner.get(key) || "";
        if (current && norm(current) === norm(event.team)) {
          removeFromTeam(event.team,key);
          owner.delete(key);
        }
        if (!current || norm(current) === norm(event.team)) lastKnownTeam.set(key,event.team);

        pushTimeline(event.team,{
          at:event.at,seq:event.seq,type:"out",player,
          otherTeam:event.otherTeam || "",note:event.note || "",explicit:true
        });
        continue;
      }

      if (event.kind === "fa") {
        const player = canonical(event.player);
        const key = playerKey(player);
        if (!key) continue;

        const current = owner.get(key) || "";
        const sourceTeam = current || lastKnownTeam.get(key) || "";
        if (current) {
          removeFromTeam(current,key);
          owner.delete(key);
        }
        if (sourceTeam) lastKnownTeam.set(key,sourceTeam);

        pushTimeline(sourceTeam,{
          at:event.at,seq:event.seq,type:"out",player,
          note:"Free Agent",freeAgent:true,explicit:true
        });
        continue;
      }

      if (event.kind === "snapshot") {
        const team = teamState(event.team);
        if (!team) continue;

        const desired = new Map();
        for (const rawPlayer of event.players || []) {
          const player = canonical(rawPlayer);
          const key = playerKey(player);
          if (key) desired.set(key,player);
        }

        for (const key of Array.from(team.roster.keys())) {
          if (desired.has(key)) continue;
          team.roster.delete(key);
          if (norm(owner.get(key)) === norm(team.name)) owner.delete(key);
        }

        for (const [key,player] of desired) {
          const previous = owner.get(key) || "";
          if (previous && norm(previous) !== norm(team.name)) {
            removeFromTeam(previous,key);
            pushTimeline(previous,{
              at:event.at,seq:event.seq - 0.1,type:"out",player,
              otherTeam:team.name,derived:true
            });
          }
          team.roster.set(key,player);
          owner.set(key,team.name);
          lastKnownTeam.set(key,team.name);
        }
      }
    }

    // SportsGamer SCL 27 registration is the highest-priority current roster.
    // Keep the historical timeline, but do not leave stale working-roster
    // players on a team once that team is officially registered.
    for (const team of teams.values()) {
      if (!team.officialScl) continue;

      const desired = new Map();
      for (const rawPlayer of team.officialRoster || []) {
        const player = canonical(rawPlayer);
        const key = playerKey(player);
        if (key) desired.set(key,player);
      }

      for (const key of Array.from(team.roster.keys())) {
        if (desired.has(key)) continue;
        team.roster.delete(key);
        if (norm(owner.get(key)) === norm(team.name)) owner.delete(key);
      }

      for (const [key,player] of desired) {
        for (const other of teams.values()) {
          if (other === team) continue;
          other.roster.delete(key);
        }
        team.roster.set(key,player);
        owner.set(key,team.name);
        lastKnownTeam.set(key,team.name);
      }
    }

    for (const team of teams.values()) {
      team.playersNow = Array.from(team.roster.values()).sort((a,b) => a.localeCompare(b,"sv",{sensitivity:"base"}));
      team.timeline.sort((a,b) => String(b.at).localeCompare(String(a.at)) || (b.seq || 0) - (a.seq || 0));

      const inPlayers = new Set();
      const outPlayers = new Set();
      for (const row of team.timeline) {
        const key = playerKey(row.player);
        if (!key) continue;
        if (row.type === "in" && row.explicit) inPlayers.add(key);
        if (row.type === "out") outPlayers.add(key);
      }
      team.inCount = inPlayers.size;
      team.outCount = outPlayers.size;
      team.recruitment = DATA.recruitment?.[team.name] || null;
    }

    return {teams:Array.from(teams.values()),owner,lastKnownTeam};
  }

  const model = buildModel();

  // Shared authoritative ECL 27 build roster.
  // Other surfaces (player profiles, For You, web app) must use the same
  // playersNow model instead of trying to reconstruct current membership
  // from only the movement log.
  const sharedBuildRoster = {
    competitionKey: 'ecl27winter',
    build: DATA.build || '',
    generatedAt: new Date().toISOString(),
    teams: model.teams.map((team) => ({
      name: team.name,
      division: team.division || '',
      teamId: teamId(team.name),
      logoName: team.logoName || '',
      logoUrl: logoUrl(team) || '',
      officialScl:Boolean(team.officialScl),
      officialName:team.officialName || '',
      sportsGamerTeamId:team.sportsGamerTeamId || null,
      sportsGamerLeagueId:team.sportsGamerLeagueId || null,
      players: [...team.playersNow]
    }))
  };

  function recruitmentNeeds(team) {
    const text = [
      team?.recruitment?.seeks,
      team?.recruitment?.target
    ].filter(Boolean).join(" ").toLocaleLowerCase("sv-SE");

    if (!text) return [];

    const needs = [];
    const add = (label) => {
      if (!needs.includes(label)) needs.push(label);
    };

    if (/\b(målvakt|malvakt|goalie|keeper)\b/i.test(text)) add("G");
    if (/\b(vänsterback|vansterback|left\s*defen[cs]e|\bld\b)\b/i.test(text)) add("LD");
    if (/\b(högerback|hogerback|right\s*defen[cs]e|\brd\b)\b/i.test(text)) add("RD");
    if (!needs.includes("LD") && !needs.includes("RD") &&
        /\b(back|backar|defender|defenders|defence|defense)\b/i.test(text)) add("D");
    if (/\b(center|centre|\bc\b)\b/i.test(text)) add("C");
    if (/\b(vänsterforward|vansterforward|left\s*wing|\blw\b)\b/i.test(text)) add("LW");
    if (/\b(högerforward|hogerforward|right\s*wing|\brw\b)\b/i.test(text)) add("RW");
    if (!needs.some((role) => ["C","LW","RW"].includes(role)) &&
        /\b(forward|forwards|fw)\b/i.test(text)) add("F");

    return needs;
  }

  function statusFor(team) {
    const count = team.playersNow.length;
    const activeRecruitment = Boolean(team.recruitment);
    const needs = recruitmentNeeds(team);

    if (activeRecruitment) {
      const needLabel = needs.length ? ` · söker ${needs.join(" + ")}` : " · söker spelare";
      const tone = count >= 5 ? "yellow" : count >= 3 ? "orange" : "red";
      return {
        key: count >= 5 ? "building" : count >= 3 ? "thin" : "rebuild",
        label: `Ej färdig${needLabel}`,
        tone
      };
    }

    if (team.kind === "new") {
      if (count >= 7) return {key:"ready",label:"Nytt lag · ser färdigt ut",tone:"green"};
      if (count >= 5) return {key:"building",label:"Nytt lag · på god väg",tone:"yellow"};
      if (count >= 3) return {key:"thin",label:"Nytt lag · bygger",tone:"orange"};
      return {key:"rebuild",label:"Nytt lag · tidigt bygge",tone:"red"};
    }
    if (count >= 7) return {key:"ready",label:"Ser färdigt ut",tone:"green"};
    if (count >= 5) return {key:"building",label:"På god väg",tone:"yellow"};
    if (count >= 3) return {key:"thin",label:"Tunt",tone:"orange"};
    return {key:"rebuild",label:"Kraftigt ombyggt",tone:"red"};
  }

  function renderOtherTeam(row) {
    if (row.freeAgent) return `<small>Free Agent</small>`;
    const other = String(row.otherTeam || "").trim();
    if (other) {
      const prefix = row.type === "in" ? "från " : "→ ";
      return `<small>${prefix}${teamTextLink(other,"ecl27v2-inline-team")}</small>`;
    }
    return row.note ? `<small>${esc(row.note)}</small>` : "";
  }

  function renderMove(row) {
    return `<div class="ecl27v2-move ecl27v2-move--${row.type}${row.freeAgent ? " is-fa" : ""}">
      <span>${row.type === "in" ? "IN" : "UT"}</span>
      ${playerLink(row.player,"ecl27v2-player")}
      ${renderOtherTeam(row)}
      <time datetime="${esc(dateOnly(row.at))}">${esc(formatDate(row.at))}</time>
    </div>`;
  }

  function renderRecruitment(team, detail=false) {
    const item = team.recruitment;
    if (!item) return "";
    const parts = [];
    if (item.seeks) parts.push(item.seeks);
    if (item.target) parts.push(`Mål: ${item.target}`);
    return `<section class="ecl27v2-recruit${detail ? " ecl27v2-detail-recruit" : ""}"><label>LAGET SÖKER</label><div>${esc(parts.join(" · "))}</div><time datetime="${esc(item.date)}">${esc(formatDate(item.date))}</time></section>`;
  }

  function sportsGamerTeamUrl(team) {
    const leagueId = Number(team?.sportsGamerLeagueId) || Number(DATA.sclLeagueId) || 527;
    const teamId = Number(team?.sportsGamerTeamId);
    return teamId > 0 ? `https://sportsgamer.gg/leagues/${leagueId}/teams/${teamId}` : "";
  }

  function officialSclBadge(team) {
    return team?.officialScl ? '<b class="is-official">OFFICIELLT SCL-LAG</b>' : "";
  }

  function renderTeamHeader(team,logo,status) {
    const displayName = team.officialScl && team.officialName
      ? String(team.officialName)
      : String(team.name || "");
    const url = team.winterRegistration
      ? (Number(team.localTeamId)>0 ? `#/lag/${Number(team.localTeamId)}` : "")
      : teamUrl(team.name);
    const logoInner = logo ? `<img src="${logo}" alt="${esc(displayName)}">` : `<span>${esc(initials(displayName))}</span>`;
    const logoMarkup = url ? `<a class="ecl27v2-logo" href="${esc(url)}">${logoInner}</a>` : `<div class="ecl27v2-logo">${logoInner}</div>`;
    const nameMarkup = url ? `<h3><a href="${esc(url)}">${esc(displayName)}</a></h3>` : `<h3>${esc(displayName)}</h3>`;
    const source = team.winterRegistration
      ? "ECL ’27 WINTER · ANMÄLT"
      : team.officialScl
      ? "SCL 27 · OFFICIELLT ANMÄLT"
      : team.kind === "new"
        ? "NYTT PROJEKT"
        : `ECL 26 SPRING · ${team.division}${team.springName && team.springName !== team.name ? ` · ${team.springName}` : ""}`;

    return `<header>${logoMarkup}<div><p>${esc(source)}</p>${nameMarkup}<div class="ecl27v2-badges"><span>${team.winterRegistration ? `Ansökt: <strong>${esc(team.division)}</strong> · preliminär` : team.kind === "new" ? "NYTT" : esc(team.division)}</span>${officialSclBadge(team)}<b class="is-${status.tone}">${esc(status.label)}</b></div></div></header>`;
  }

  function numeric(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function teamRpClamp(value,min,max) {
    return Math.max(min,Math.min(max,value));
  }

  function teamRpPercentile(values,value) {
    const sorted = values
      .filter((item) => Number.isFinite(item))
      .sort((a,b) => a-b);
    if (!sorted.length || !Number.isFinite(value)) return 50;
    if (sorted.length === 1) return 50;
    let below = 0;
    let equal = 0;
    for (const item of sorted) {
      if (item < value) below++;
      else if (item === value) equal++;
    }
    return teamRpClamp(
      ((below + Math.max(0,equal - 1) / 2) / (sorted.length - 1)) * 100,
      0,
      100
    );
  }

  function teamRpDraws(row) {
    return Math.max(
      0,
      numeric(row.games_played) -
        numeric(row.wins) -
        numeric(row.losses)
    );
  }

  function teamRpScopeKey(row) {
    const leagueId = Number(row.league_id);
    if (Number.isInteger(leagueId) && leagueId > 0) {
      return `${String(row.competition_code || "OTHER").toUpperCase()}::league:${leagueId}`;
    }
    return `${String(row.competition_code || "OTHER").toUpperCase()}::${String(row.season_label || row.external_league_id || "unknown")}`;
  }

  function teamRpDetectPointsModel(rows) {
    const played = rows.filter((row) => numeric(row.games_played) > 0);
    if (!played.length || !played.some((row) => numeric(row.table_points) > 0)) {
      return null;
    }

    const candidates = [
      {
        maxPointsPerGame:2,
        expected:(row) => numeric(row.wins) * 2 + numeric(row.overtime_losses)
      },
      {
        maxPointsPerGame:3,
        expected:(row) => {
          const otWins = Math.min(numeric(row.wins),numeric(row.overtime_wins));
          const regulationWins = Math.max(0,numeric(row.wins) - otWins);
          return regulationWins * 3 + otWins * 2 + numeric(row.overtime_losses);
        }
      },
      {
        maxPointsPerGame:3,
        expected:(row) => numeric(row.wins) * 3 + teamRpDraws(row)
      },
      {
        maxPointsPerGame:2,
        expected:(row) => numeric(row.wins) * 2 + teamRpDraws(row)
      },
      {
        maxPointsPerGame:2,
        expected:(row) => numeric(row.wins) * 2
      },
      {
        maxPointsPerGame:3,
        expected:(row) => numeric(row.wins) * 3
      }
    ];

    return candidates.find((candidate) =>
      played.every((row) =>
        Math.abs(numeric(row.table_points) - candidate.expected(row)) < 0.001
      )
    ) || null;
  }

  function teamRpRowTimestamp(row) {
    const raw = String(
      row?.chronology_date ||
      row?.display_end_date ||
      row?.end_date ||
      row?.sort_date ||
      ""
    ).slice(0,10);
    const timestamp = raw ? Date.parse(raw + "T12:00:00Z") : NaN;
    return Number.isFinite(timestamp) ? timestamp : 0;
  }

  function teamRpRecencyWeight(row,latestTimestamp) {
    const when = teamRpRowTimestamp(row);
    if (!when || !latestTimestamp) return 0.35;
    const ageYears = Math.max(0,(latestTimestamp - when) / 31557600000);
    return Math.max(0.18,Math.exp(-ageYears / 3.25));
  }

  function teamRpScoreRow(row,context) {
    const gp = numeric(row.games_played);
    if (gp <= 0) return null;

    const wins = teamRpClamp(numeric(row.wins),0,gp);
    const losses = teamRpClamp(numeric(row.losses),0,gp);
    const draws = teamRpDraws(row);
    const goalsFor = Math.max(0,numeric(row.goals_for));
    const goalsAgainst = Math.max(0,numeric(row.goals_against));
    const goalDifference = goalsFor - goalsAgainst;
    const gfpg = goalsFor / gp;
    const gapg = goalsAgainst / gp;
    const gdpg = goalDifference / gp;
    const winRate = wins / gp;

    const pointsPercentage = context.pointsModel
      ? teamRpClamp(
          numeric(row.table_points) / (gp * context.pointsModel.maxPointsPerGame),
          0,
          1
        )
      : null;

    const resultScore = pointsPercentage !== null
      ? pointsPercentage * 100
      : winRate * 100;
    const goalDifferenceScore =
      ((teamRpClamp(gdpg,-5,5) + 5) / 10) * 100;
    const offenseScore = teamRpPercentile(context.gfpgValues,gfpg);
    const defenseScore = 100 - teamRpPercentile(context.gapgValues,gapg);
    const rawTeamRp =
      resultScore * .50 +
      goalDifferenceScore * .25 +
      offenseScore * .15 +
      defenseScore * .10;

    return {
      gp,wins,draws,losses,
      goalsFor,goalsAgainst,goalDifference,
      gfpg,gapg,gdpg,winRate,
      resultScore,goalDifferenceScore,offenseScore,defenseScore,rawTeamRp
    };
  }

  function teamRpDedupeScopeRows(rows) {
    const byTeam = new Map();
    for (const row of rows) {
      const id = Number(row.team_id);
      if (!(id > 0)) continue;
      const current = byTeam.get(id);
      if (!current) {
        byTeam.set(id,row);
        continue;
      }
      const currentScore = numeric(current.games_played) * 100 + numeric(current.playoff_games);
      const rowScore = numeric(row.games_played) * 100 + numeric(row.playoff_games);
      if (rowScore > currentScore) byTeam.set(id,row);
    }
    return [...byTeam.values()];
  }

  async function fetchTeamHistoryRows() {
    if(window.SEH_useSavedBuildData())return (await window.SEH_savedBuildData('team-history')).rows;
    const client = getDirectoryClient();
    if (!client) return [];

    const select = [
      "team_id","league_id","external_league_id","competition_code","season_label",
      "games_played","wins","losses","overtime_wins","overtime_losses",
      "goals_for","goals_against","table_points","playoff_games",
      "chronology_date","display_end_date","end_date","sort_date"
    ].join(",");

    const rows = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const {data,error} = await client
        .from("v_ehockey_team_tournaments_web_v14")
        .select(select)
        .gt("games_played",0)
        .order("team_id",{ascending:true})
        .range(from,from + pageSize - 1);
      if (error) throw error;
      const page = Array.isArray(data) ? data : [];
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    return rows;
  }

  async function loadTeamPower() {
    if (teamPowerPromise) return teamPowerPromise;
    teamPowerPromise = (async () => {
      const historyRows = await fetchTeamHistoryRows();
      const rowsByScope = new Map();

      for (const row of historyRows) {
        const key = teamRpScopeKey(row);
        if (!rowsByScope.has(key)) rowsByScope.set(key,[]);
        rowsByScope.get(key).push(row);
      }

      const scoredByTeam = new Map();
      for (const rows of rowsByScope.values()) {
        const deduped = teamRpDedupeScopeRows(rows);
        const played = deduped.filter((row) => numeric(row.games_played) > 0);
        const context = {
          pointsModel:teamRpDetectPointsModel(played),
          gfpgValues:played.map((row) => numeric(row.goals_for) / numeric(row.games_played)),
          gapgValues:played.map((row) => numeric(row.goals_against) / numeric(row.games_played))
        };

        for (const row of played) {
          const score = teamRpScoreRow(row,context);
          if (!score) continue;
          const id = Number(row.team_id);
          if (!scoredByTeam.has(id)) scoredByTeam.set(id,[]);
          scoredByTeam.get(id).push({row,score});
        }
      }

      const latestTimestamp = Math.max(0,...historyRows.map(teamRpRowTimestamp));

      const calculated = model.teams.map((team) => {
        const id = teamId(team.name);
        const entries = id ? (scoredByTeam.get(id) || []) : [];
        let weightedRp = 0;
        let totalWeight = 0;
        let totalRp = 0;
        let effectiveGp = 0;
        let allGames = 0;
        let allWins = 0;
        let allDraws = 0;
        let allLosses = 0;
        let goalsFor = 0;
        let goalsAgainst = 0;

        for (const entry of entries) {
          const recency = teamRpRecencyWeight(entry.row,latestTimestamp);
          const sampleWeight = Math.min(entry.score.gp,20);
          const weight = sampleWeight * recency;
          const tournamentCompleteness = Math.min(entry.score.gp / 20,1);
          weightedRp += entry.score.rawTeamRp * weight;
          totalRp += entry.score.rawTeamRp * recency * tournamentCompleteness;
          totalWeight += weight;
          effectiveGp += entry.score.gp * recency;
          allGames += entry.score.gp;
          allWins += entry.score.wins;
          allDraws += entry.score.draws;
          allLosses += entry.score.losses;
          goalsFor += entry.score.goalsFor;
          goalsAgainst += entry.score.goalsAgainst;
        }

        const rawTeamRp = totalWeight > 0 ? weightedRp / totalWeight : 50;
        const matchReliability = effectiveGp > 0
          ? effectiveGp / (effectiveGp + 30)
          : 0;
        const historyReliability = entries.length > 0
          ? entries.length / (entries.length + 2)
          : 0;
        const reliability = Math.sqrt(
          matchReliability * historyReliability
        );
        const adjustedRp = 50 + (rawTeamRp - 50) * reliability;
        const averageRp = Math.round(teamRpClamp(adjustedRp,0,100));
        const teamRp = Math.round(Math.max(0,totalRp));
        const goalDifference = goalsFor - goalsAgainst;

        return {
          team,
          teamRp,
          averageRp,
          totalRp,
          swedenRank:null,
          history:{
            tournamentCount:entries.length,
            allGames,
            allWins,
            allDraws,
            allLosses,
            goalsFor,
            goalsAgainst,
            goalDifference,
            gdpg:allGames > 0 ? goalDifference / allGames : 0,
            winPct:allGames > 0 ? allWins / allGames : 0,
            effectiveGp,
            reliability,
            matchReliability,
            historyReliability,
            rawTeamRp
          }
        };
      });

      const ranked = calculated
        .filter((item) => item.history.allGames > 0)
        .sort((a,b) =>
          b.teamRp - a.teamRp ||
          b.averageRp - a.averageRp ||
          b.history.rawTeamRp - a.history.rawTeamRp ||
          b.history.effectiveGp - a.history.effectiveGp ||
          a.team.name.localeCompare(b.team.name,"sv")
        );
      ranked.forEach((item,index) => { item.swedenRank = index + 1; });

      teamPowerByName.clear();
      for (const item of calculated) teamPowerByName.set(norm(item.team.name),item);
      return calculated;
    })().catch((error) => {
      teamPowerPromise = null;
      throw error;
    });
    return teamPowerPromise;
  }

  function formatPct(value) {
    return Number.isFinite(Number(value)) ? new Intl.NumberFormat("sv-SE",{style:"percent",maximumFractionDigits:0}).format(Number(value)) : "–";
  }

  function renderTeamPowerStrip(team) {
    return `<div class="ecl27v2-teamrp" data-team-rp="${esc(team.name)}">
      <div><span>TOTAL RP <em>BETA</em></span><strong data-team-rp-score>–</strong></div>
      <div><span>SNITT RP</span><strong data-team-rp-average>–</strong></div>
      <div><span>MATCHER</span><strong data-team-rp-games>–</strong></div>
      <div><span>VINSTER</span><strong data-team-rp-wins>–</strong></div>
    </div>`;
  }

  function applyTeamPowerToDom(root=document) {
    root.querySelectorAll?.("[data-team-rp]").forEach((node) => {
      const item = teamPowerByName.get(norm(node.dataset.teamRp));
      if (!item) return;
      const set = (selector,value) => {
        const el = node.querySelector(selector);
        if (el) el.textContent = value;
      };
      set("[data-team-rp-score]",numberFormat.format(item.teamRp));
      set("[data-team-rp-average]",numberFormat.format(item.averageRp));
      set("[data-team-rp-games]",numberFormat.format(item.history.allGames));
      set("[data-team-rp-wins]",numberFormat.format(item.history.allWins));
      node.dataset.loaded = "true";
    });

    root.querySelectorAll?.("[data-team-rp-detail]").forEach((node) => {
      const item = teamPowerByName.get(norm(node.dataset.teamRpDetail));
      if (!item) return;
      const values = {
        score:numberFormat.format(item.teamRp),
        average:numberFormat.format(item.averageRp),
        rank:item.swedenRank ? `#${item.swedenRank} av ECL 27-lagen` : "Nytt lag",
        games:numberFormat.format(item.history.allGames),
        tournaments:numberFormat.format(item.history.tournamentCount),
        wins:numberFormat.format(item.history.allWins),
        winpct:item.history.allGames > 0 ? formatPct(item.history.winPct) : "–",
        goaldiff:item.history.allGames > 0
          ? `${item.history.goalDifference > 0 ? "+" : ""}${numberFormat.format(item.history.goalDifference)}`
          : "0",
        gdpg:item.history.allGames > 0
          ? `${item.history.gdpg > 0 ? "+" : ""}${new Intl.NumberFormat("sv-SE",{maximumFractionDigits:2}).format(item.history.gdpg)} / match`
          : "–"
      };
      for (const [key,value] of Object.entries(values)) {
        const el = node.querySelector(`[data-team-rp-value="${key}"]`);
        if (el) el.textContent = value;
      }
      node.dataset.loaded = "true";
    });
  }

  async function hydrateTeamPower(root=document) {
    try { await loadTeamPower(); applyTeamPowerToDom(root); }
    catch (error) { console.warn("[ECL27] kunde inte beräkna Team RP",error); }
  }
  function renderTeamCard(team) {
    const registered = team.winterRegistration;
    const status = registered ? {key:"registered",tone:"green",label:"ANMÄLT"} : statusFor(team);
    const logo = registered ? team.winterLogoUrl || logoUrl(team) : logoUrl(team);
    const recent = team.timeline.slice(0,4);
    const buildUrl = teamBuildUrl(team.name);
    const roster = registered
      ? registered.players.map(player => `<a class="ecl27v2-roster-player" href="${esc(window.SEH_playerProfileUrl(player.id,player.name))}">${esc(player.name)}</a>`).join("")
      : team.playersNow.map(name => playerLink(name,"ecl27v2-roster-player")).join("");
    const historyTeamName = team.powerLookupName || team.name;

    return `<article class="ecl27v2-card is-clickable" ${registered ? `data-winter-roster="${Number(registered.id)}"` : ""} data-status="${status.key}" data-team="${esc(team.name)}" data-build-url="${esc(buildUrl)}" role="link" tabindex="0" aria-label="${registered ? "Öppna Winter-laget" : "Öppna ECL 27-lagbygget"} för ${esc(team.name)}">
      <div class="ecl27v2-watermark">${logo ? `<img src="${logo}" alt="">` : ""}</div>
      ${renderTeamHeader(team,logo,status)}
      <div class="ecl27v2-metrics">
        <div><span>${registered ? "REGISTRERADE" : team.officialScl ? "REG. SCL" : "KÄNDA NU"}</span><strong>${team.playersNow.length}</strong></div>
        <div><span>${registered ? "IN · UNDERLAG" : "IN"}</span><strong class="in">${team.inCount ?? "–"}</strong></div>
        <div><span>${registered ? "UT · UNDERLAG" : "UT"}</span><strong class="out">${team.outCount ?? "–"}</strong></div>
      </div>
      ${renderTeamPowerStrip({...team,name:historyTeamName})}
      <section class="ecl27v2-roster"><label>${registered ? "REGISTRERAD WINTER-TRUPP" : team.officialScl ? "OFFICIELL SCL-TRUPP" : "KÄND TRUPP JUST NU"}</label><div>${roster || `<em>${registered || team.officialScl ? "Inga spelare registrerade ännu." : "Ingen säker spelare kvar i sammanställningen."}</em>`}</div></section>
      ${registered ? "" : renderRecruitment(team)}
      <section class="ecl27v2-moves"><label>SENASTE BEKRÄFTADE RÖRELSER</label>${recent.length ? recent.map(renderMove).join("") : `<p>Inga in/ut-poster i underlaget.</p>`}</section>
      ${team.timeline.length > 4 ? `<details><summary>Visa alla ${team.timeline.length} rörelser</summary><div>${team.timeline.map(renderMove).join("")}</div></details>` : ""}
      ${registered ? `<a class="ecl27v2-card-source" href="https://sportsgamer.gg/leagues/535/teams/${Number(registered.id)}" target="_blank" rel="noopener">Lagtrupp på SportsGamer ↗</a>` : ""}
      <div class="ecl27v2-card-open" aria-hidden="true">${registered ? "Öppna Winter-laget →" : "Öppna lagbygget →"}</div>
    </article>`;
  }

  function renderDiscordMoves() {
    const rows = (DATA.moveEvents || []).filter(row => /^Discord · användarunderlag · /i.test(row.note || ""))
      .sort((a,b) => b.at.localeCompare(a.at));
    if (!rows.length) return "";
    return `<details class="ecl27v2-panel"><summary><strong>Lagmeddelanden från Discord</strong> · ${rows.length} rörelser</summary>
      <p>Rapporterade IN och UT. Visas separat från officiella Winter-byten och registrerade trupper.</p>
      <div class="ecl27v2-feed">${rows.map(row => `<div class="ecl27v2-feed-row">
      <time datetime="${esc(dateOnly(row.at))}">${esc(formatDate(row.at))}</time>
      <b class="${row.type}">${row.type === "in" ? "IN" : "UT"}</b>
      ${playerLink(row.player,"ecl27v2-feed-player")}
      ${teamTextLink(row.team,"ecl27v2-feed-team")}
    </div>`).join("")}</div></details>`;
  }

  function sortedTeams() {
    return [...(state.unregistered || [])].sort((a,b) =>
      ((DIVISION_ORDER[a.division] ?? 99) - (DIVISION_ORDER[b.division] ?? 99)) ||
      a.name.localeCompare(b.name,"sv")
    );
  }

  function filteredTeams() {
    return sortedTeams().filter((team) => {
      const status = statusFor(team);
      if (state.division !== "all" && team.division !== state.division) return false;
      if (state.status === "official-scl" && !team.officialScl) return false;
      if (state.status !== "all" && state.status !== "official-scl" && status.key !== state.status) return false;
      if (!state.search) return true;

      const haystack = [
        team.name,team.springName,team.officialName,...team.playersNow,
        ...team.timeline.map((row) => row.player),
        team.recruitment?.seeks || ""
      ].filter(Boolean).join(" ").toLocaleLowerCase("sv-SE");
      return haystack.includes(state.search.toLocaleLowerCase("sv-SE"));
    });
  }

  function renderGrid() {
    const host = $("#ecl27v2Grid");
    if (!host) return;
    const teams = filteredTeams();
    host.innerHTML = teams.map(renderTeamCard).join("") || '<p>Inga lagbyggen matchar filtret.</p>';
    applyTeamPowerToDom(host);
    const result = $("#ecl27v2Result");
    if (result) result.textContent = `${teams.length} av ${state.unregistered?.length || 0} lag/projekt`;
  }

  function springBasePlayers(team) {
    if (team.kind !== "spring") return [];
    return (team.players || []).map(canonical).filter(Boolean).sort((a,b) => a.localeCompare(b,"sv",{sensitivity:"base"}));
  }

  function rosterEvidence(team, name) {
    if (team.winterRegistration) {
      return {at:"",type:"registered",label:"REGISTRERAD",detail:"ECL ’27 Winter · SportsGamer"};
    }
    const key = playerKey(name);
    const candidates = [];

    for (const row of team.timeline || []) {
      if (row.type !== "in" || playerKey(row.player) !== key) continue;
      candidates.push({
        at: row.at,
        type: "in",
        label: `IN ${formatDate(row.at)}`,
        detail: row.otherTeam ? `från ${row.otherTeam}` : "bekräftad IN-post"
      });
    }

    for (const row of DATA.posterMemberships || []) {
      if (norm(row.team) !== norm(team.name) || playerKey(row.player) !== key) continue;
      candidates.push({
        at: row.at,
        type: "poster",
        label: `LAGPOST ${formatDate(row.at)}`,
        detail: "bekräftad via lagets egen post"
      });
    }

    for (const row of DATA.rosterSnapshots || []) {
      if (norm(row.team) !== norm(team.name)) continue;
      if (!(row.players || []).some((player) => playerKey(player) === key)) continue;
      candidates.push({
        at: row.at,
        type: "snapshot",
        label: `TRUPPPOST ${formatDate(row.at)}`,
        detail: "med i senaste uttryckliga truppen"
      });
    }

    candidates.sort((a,b) => String(b.at).localeCompare(String(a.at)));
    if (candidates.length) return candidates[0];

    const inSpring = team.kind === "spring" && (team.players || []).some((player) => playerKey(player) === key);
    if (inSpring) {
      return {at:"",type:"spring",label:"SPRING-BAS",detail:`ECL ’26 Spring · ${team.division}`};
    }

    return {at:"",type:"known",label:"KÄND NU",detail:"aktuell enligt sammanställningen"};
  }

  function sportsGamerId(url) {
    return String(url || "").match(/\/players\/(\d+)/i)?.[1] || "";
  }

  function localPlayerImage(row) {
    const fallback = "players/1DEFAULTBILDID.png";
    if (!row) return fallback;

    const approved = String(row.approved_image_url || row.approvedImageUrl || "").trim();
    if (/^https?:\/\//i.test(approved)) return approved;

    const id = sportsGamerId(row.sports_gamer_player_url);
    if (id) {
      const file = `${id}.png`;
      if (Array.isArray(window.SEH_PLAYER_IMAGE_FILES) && window.SEH_PLAYER_IMAGE_FILES.includes(file)) {
        return `players/${encodeURIComponent(file)}`;
      }
    }

    const raw = String(row.player_image || "").trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    return fallback;
  }

  function compactLatestSeason(value) {
    return String(value || "")
      .replace(/\s*[🇦-🇿]{2}\s*$/u, "")
      .replace(/^European Championship League\b/i, "ECL")
      .trim();
  }

  function formatMetaNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) ? numberFormat.format(n) : "–";
  }

  function normalizeCountryCode(value) {
    const code = String(value || "").trim().toUpperCase();
    const aliases = {
      SWE:"SE", FIN:"FI", NOR:"NO", DEN:"DK", GER:"DE",
      CZE:"CZ", SVK:"SK", POL:"PL", AUT:"AT", SUI:"CH",
      GBR:"GB", USA:"US", CAN:"CA", LAT:"LV", LET:"LV"
    };
    return aliases[code] || code;
  }

  function countryFlagMarkup(value) {
    const code = normalizeCountryCode(value);
    if (!/^[A-Z]{2}$/.test(code)) return "";

    let dataUri = "";
    if (typeof window.SEH_countryFlagDataUri === "function") {
      dataUri = window.SEH_countryFlagDataUri(code);
    } else if (typeof SEH_countryFlagDataUri === "function") {
      dataUri = SEH_countryFlagDataUri(code);
    }

    if (!dataUri) return "";
    return `<i class="seh-country-flag ecl27v2-country-flag" role="img" aria-label="${esc(code)}" title="${esc(code)}" style="background-image:url('${esc(dataUri)}')"></i>`;
  }

  function renderDetailRosterCard(team, name, row=null) {
    const evidence = rosterEvidence(team,name);
    const position = String(row?.primary_position || "–").trim() || "–";
    const isGoalie = position.toUpperCase() === "G" || String(row?.player_type || "").toLowerCase() === "goalie";
    const statTwoLabel = isGoalie ? "RÄDDNINGAR" : "POÄNG";
    const statTwoValue = isGoalie ? row?.total_goalie_saves : row?.total_points;
    const latest = [row?.latest_team, compactLatestSeason(row?.latest_season)].filter(Boolean).join(" · ");
    const teamLogo = team.winterLogoUrl || logoUrl(team);
    const image = localPlayerImage(row);
    const countryCode = normalizeCountryCode(row?.player_country);
    const flag = countryFlagMarkup(countryCode);

    const registeredPlayer = team.winterRegistration?.players.find(player => player.name === name);
    const profileUrl = row?.snapshot_profile && row.player_key ? '#/spelare/'+encodeURIComponent(row.player_key) : registeredPlayer ? window.SEH_playerProfileUrl(registeredPlayer.id,name) : playerUrl(name);
    return `<a class="ecl27v2-roster-feature${row ? " is-hydrated" : " is-loading"}" href="${esc(profileUrl)}" data-player-card-key="${esc(playerKey(name))}">
      <div class="ecl27v2-roster-feature__portrait"><img src="${esc(image)}" alt="${esc(name)}" loading="lazy" onerror="this.onerror=null;this.src='players/1DEFAULTBILDID.png'"></div>
      ${teamLogo ? `<img class="ecl27v2-roster-feature__watermark" src="${esc(teamLogo)}" alt="" aria-hidden="true">` : ""}
      <div class="ecl27v2-roster-feature__body">
        <div class="ecl27v2-roster-feature__top"><span>AKTUELL TRUPP</span><div class="ecl27v2-roster-feature__top-meta">${flag}<b>${esc(position)}</b></div></div>
        <h4>${esc(name)}</h4>
        <div class="ecl27v2-roster-feature__evidence is-${esc(evidence.type)}"><strong>${esc(evidence.label)}</strong><small>${esc(evidence.detail)}</small></div>
        <div class="ecl27v2-roster-feature__stats">
          <div><span>MATCHER</span><strong>${formatMetaNumber(row?.career_games)}</strong></div>
          <div><span>${statTwoLabel}</span><strong>${formatMetaNumber(statTwoValue)}</strong></div>
          <div><span>TURNERINGAR</span><strong>${formatMetaNumber(row?.tournament_count)}</strong></div>
        </div>
        <div class="ecl27v2-roster-feature__latest"><span>SENAST I DATABASEN</span><strong>${esc(latest || (window.SEH_useSavedBuildData() ? "Spelaruppgifter saknas i sparat underlag" : "Laddar spelaruppgifter…"))}</strong></div>
      </div>
    </a>`;
  }

  function getDirectoryClient() {
    if (directoryClient) return directoryClient;
    const config = window.EHOCKEY_CONFIG || {};
    if (!window.supabase?.createClient || !config.supabaseUrl || !config.supabasePublishableKey) return null;
    directoryClient = window.supabase.createClient(config.supabaseUrl,config.supabasePublishableKey,{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
    });
    return directoryClient;
  }

  async function fetchDirectoryRows(names) {
    if(window.SEH_useSavedBuildData())return window.SEH_savedBuildPlayerCards(names);
    const client = getDirectoryClient();
    if (!client || !names.length) return [];

    const select = "player_key,display_gamertag,player_country,player_image,sports_gamer_player_url,primary_position,latest_season,latest_team,career_games,total_points,player_type,tournament_count,total_goalie_saves";
    const {data,error} = await client.from("app_player_directory_cache").select(select).in("display_gamertag",names);
    if (error) throw error;

    const rows = Array.isArray(data) ? [...data] : [];
    const found = new Set(rows.map((row) => norm(row.display_gamertag)));
    const missing = names.filter((name) => !found.has(norm(name)));

    // app_player_directory_cache is intentionally the Swedish player directory.
    // A Swedish ECL team can still contain foreign players, so roster cards must
    // fall back to the all-player Supabase summary instead of showing empty data.
    if (missing.length) {
      const {data:fallback,error:fallbackError} = await client.rpc(
        "seh_ecl27_player_card_rows",
        {p_names:missing}
      );
      if (fallbackError) {
        console.warn("[ECL27] kunde inte hämta fallback-data för utländska/ej katalogförda spelare",fallbackError);
      } else {
        const fallbackRows = Array.isArray(fallback) ? fallback.map((row) => ({...row})) : [];
        const fallbackNames = fallbackRows
          .map((row) => String(row?.display_gamertag || "").trim())
          .filter(Boolean);

        if (fallbackNames.length) {
          const {data:countryRows,error:countryError} = await client
            .from("ehockey_player_history_cache_v25")
            .select("display_gamertag,player_country,chronology_date")
            .in("display_gamertag",fallbackNames)
            .order("chronology_date",{ascending:false});

          if (countryError) {
            console.warn("[ECL27] kunde inte hämta nationalitet för fallback-spelare",countryError);
          } else {
            const countryByName = new Map();
            for (const countryRow of countryRows || []) {
              const key = norm(countryRow.display_gamertag);
              if (key && !countryByName.has(key) && countryRow.player_country) {
                countryByName.set(key,countryRow.player_country);
              }
            }
            for (const row of fallbackRows) {
              row.player_country = row.player_country || countryByName.get(norm(row.display_gamertag)) || "";
            }
          }
        }

        for (const row of fallbackRows) {
          if (row && !found.has(norm(row.display_gamertag))) {
            rows.push(row);
            found.add(norm(row.display_gamertag));
          }
        }
      }
    }

    try {
      const {data:approvedRows,error:approvedError} = await client
        .from("v_ehockey_player_self_profiles_public")
        .select("display_gamertag,sports_gamer_player_id,image_url")
        .in("display_gamertag",names)
        .not("image_url","is",null);

      if (approvedError) {
        console.warn("[ECL27] kunde inte hämta adminpublicerade spelarbilder",approvedError);
      } else {
        const byName = new Map();
        const bySportsGamerId = new Map();
        for (const approvedRow of approvedRows || []) {
          const url = String(approvedRow?.image_url || "").trim();
          if (!url) continue;
          const nameKey = norm(approvedRow?.display_gamertag);
          const sgId = String(approvedRow?.sports_gamer_player_id || "").trim();
          if (nameKey) byName.set(nameKey,url);
          if (sgId) bySportsGamerId.set(sgId,url);
        }
        for (const row of rows) {
          const sgId = sportsGamerId(row?.sports_gamer_player_url);
          row.approved_image_url =
            bySportsGamerId.get(sgId) ||
            byName.get(norm(row?.display_gamertag)) ||
            "";
        }
      }
    } catch (approvedError) {
      console.warn("[ECL27] kunde inte koppla adminpublicerade spelarbilder",approvedError);
    }

    return rows;
  }

  async function hydrateDetailRoster(team, section) {
    const host = $("#ecl27v2DetailRosterCards",section);
    if (!host || !team.playersNow.length) return;

    try {
      const rows = await fetchDirectoryRows(team.playersNow);
      const byName = new Map(rows.map((row) => [norm(row.display_gamertag),row]));
      host.innerHTML = team.playersNow.map((name) => renderDetailRosterCard(team,name,byName.get(norm(name)) || null)).join("");
    } catch (error) {
      console.warn("[ECL27] kunde inte hämta spelaruppgifter för lagbygget",error);
    }
  }

  function renderTeamDetail(team) {
    const registered = team.winterRegistration;
    const status = registered ? {key:"registered",tone:"green",label:"ANMÄLT"} : statusFor(team);
    const logo = team.winterLogoUrl || logoUrl(team);
    const regularUrl = registered ? (Number(team.localTeamId)>0 ? `#/lag/${Number(team.localTeamId)}` : "") : teamUrl(team.name);
    const basePlayers = springBasePlayers(team);
    const source = registered ? `ECL ’27 WINTER · ANSÖKT ${team.division} · PRELIMINÄR` : team.officialScl
      ? `SCL 27 · OFFICIELLT ANMÄLT${team.officialName && norm(team.officialName) !== norm(team.name) ? ` · ${team.officialName}` : ""}`
      : team.kind === "new"
        ? "NYTT PROJEKT INFÖR ECL 27"
        : `ECL 26 SPRING · ${team.division}${team.springName && team.springName !== team.name ? ` · ${team.springName}` : ""}`;
    const sportsGamerUrl = registered ? `https://sportsgamer.gg/leagues/535/teams/${Number(registered.id)}` : sportsGamerTeamUrl(team);

    return `<div class="ecl27v2-detail">
      <a class="ecl27v2-back" href="${esc(seasonListUrl())}">← Alla svenska lagbyggen</a>
      <header class="ecl27v2-detail-hero">
        <div class="ecl27v2-detail-logo">${logo ? `<img src="${logo}" alt="${esc(team.name)}">` : `<span>${esc(initials(team.name))}</span>`}</div>
        <div class="ecl27v2-detail-title">
          <p class="directory-kicker">${esc(source)}</p>
          <h2>${esc(team.name)}</h2>
          <div class="ecl27v2-badges"><span>${team.kind === "new" ? "NYTT" : esc(team.division)}</span>${officialSclBadge(team)}<b class="is-${status.tone}">${esc(status.label)}</b></div>
          <p>${registered ? "Laget är anmält till ECL ’27 Winter hos SportsGamer. Ansökt division är preliminär. Här visas den registrerade Winter-truppen, lagets historiska Team RP och bekräftade rörelser i underlaget." : team.officialScl
            ? "Laget är officiellt anmält till SCL 27. Den registrerade SportsGamer-truppen används som högsta prioritet för aktuell trupp, medan tidigare IN/UT-historik ligger kvar som kronologi."
            : "Det här är Svensk eHockeys aktuella arbetsbild av lagbygget inför ECL 27, baserad på Spring-truppen och de daterade IN/UT-, lagpost- och ECL-Free Agent-händelser som finns i underlaget."}</p>
          ${regularUrl ? `<a class="ecl27v2-team-profile" href="${esc(regularUrl)}">Öppna ordinarie lagprofil →</a>` : ""}
          ${sportsGamerUrl ? `<a class="ecl27v2-team-profile" href="${esc(sportsGamerUrl)}" target="_blank" rel="noopener">Öppna ${registered ? "Winter" : "SCL"}-registreringen ↗</a>` : ""}
        </div>
      </header>

      <div class="ecl27v2-detail-metrics">
        <div><span>${registered ? "REGISTRERADE" : team.officialScl ? "REG. SCL" : "KÄNDA NU"}</span><strong>${team.playersNow.length}</strong></div>
        <div><span>${registered ? "IN · UNDERLAG" : "IN"}</span><strong class="in">${team.inCount ?? "–"}</strong></div>
        <div><span>${registered ? "UT · UNDERLAG" : "UT"}</span><strong class="out">${team.outCount ?? "–"}</strong></div>
        <div><span>STATUS</span><strong class="status-text">${esc(status.label)}</strong></div>
      </div>

      <section class="ecl27v2-detail-panel ecl27v2-power-detail" data-team-rp-detail="${esc(team.powerLookupName || team.name)}">
        <div class="ecl27v2-detail-panel-head"><div><p class="directory-kicker">LAGSTYRKA · BETA</p><h3>Team RP</h3></div><span>50% resultat · 25% målskillnad · 15% offensiv · 10% defensiv</span></div>
        <div class="ecl27v2-power-detail-grid">
          <div class="is-primary"><span>TOTAL RP</span><strong data-team-rp-value="score">–</strong><small data-team-rp-value="rank">–</small></div>
          <div><span>SNITT RP</span><strong data-team-rp-value="average">–</strong><small><b data-team-rp-value="tournaments">–</b> turneringar</small></div>
          <div><span>VINSTER</span><strong data-team-rp-value="wins">–</strong><small><b data-team-rp-value="winpct">–</b> historisk vinst%</small></div>
          <div><span>MÅLSKILLNAD</span><strong data-team-rp-value="goaldiff">–</strong><small><b data-team-rp-value="gdpg">–</b></small></div>
        </div>
        <p class="ecl27v2-power-note">Total RP summerar lagets historiska prestationer medan Snitt RP visar den genomsnittliga styrkan över historiken. Nyare säsonger väger mer och lag med få matcher dras mot neutrala 50. Spelar-RP, aktuell trupp och spelarnas tidigare lag påverkar inte Team RP.</p>
      </section>

      <section class="ecl27v2-detail-panel ecl27v2-detail-roster-featured">
        <div class="ecl27v2-detail-panel-head"><div><p class="directory-kicker">JUST NU</p><h3>${registered ? "Registrerad Winter-trupp" : team.officialScl ? "Officiell SCL-trupp" : "Känd trupp"}</h3></div><div class="ecl27v2-roster-status"><b class="is-${status.tone}">${esc(status.label)}</b><span>${team.playersNow.length} spelare</span></div></div>
        <div id="ecl27v2DetailRosterCards" class="ecl27v2-roster-feature-grid">${team.playersNow.length
          ? team.playersNow.map((name) => renderDetailRosterCard(team,name)).join("")
          : `<p class="ecl27v2-detail-empty">${registered ? "Inga spelare är registrerade på Winter-truppen ännu." : team.officialScl ? "Inga spelare är registrerade på SCL-truppen ännu." : "Ingen säker spelare kvar i sammanställningen."}</p>`}</div>
      </section>

      <section class="ecl27v2-detail-panel">
        <div class="ecl27v2-detail-panel-head"><div><p class="directory-kicker">REKRYTERING</p><h3>Lagets senaste sökpost</h3></div></div>
        ${team.recruitment ? renderRecruitment(team,true) : `<p class="ecl27v2-detail-empty">Ingen aktuell sökpost finns i underlaget.</p>`}
      </section>

      <section class="ecl27v2-detail-panel ecl27v2-detail-timeline">
        <div class="ecl27v2-detail-panel-head"><div><p class="directory-kicker">KRONOLOGI</p><h3>Bekräftade rörelser</h3></div><span>${team.timeline.length} händelser</span></div>
        <div class="ecl27v2-detail-moves">${team.timeline.length ? team.timeline.map(renderMove).join("") : `<p class="ecl27v2-detail-empty">Inga bekräftade IN/UT-rörelser i underlaget.</p>`}</div>
      </section>

      ${registered ? "" : `<section class="ecl27v2-detail-panel">
        <div class="ecl27v2-detail-panel-head"><div><p class="directory-kicker">UTGÅNGSPUNKT</p><h3>${team.kind === "spring" ? "ECL ’26 Spring-trupp" : "Nytt projekt"}</h3></div></div>
        ${team.kind === "spring"
          ? `<div class="ecl27v2-detail-base-list">${basePlayers.map((name) => playerLink(name,"ecl27v2-detail-base-player")).join("")}</div>`
          : `<p class="ecl27v2-detail-empty">Laget hade ingen Spring-trupp som bas och byggs därför enbart från senare bekräftade händelser.</p>`}
      </section>`}

      <aside class="ecl27v2-method"><strong>${registered ? "Registrerad Winter-trupp + historiskt underlag" : team.officialScl ? "Officiell SCL-registrering + lagbyggehistorik" : "Arbetsbild – inte officiell ECL 27-roster"}</strong>${registered ? "SportsGamers Winter-registrering bestämmer aktuell trupp. Team RP och rörelser visar historiskt underlag och ändrar inte den registrerade truppen." : team.officialScl ? "SportsGamer SCL 27-truppen skriver över arbetsbilden för aktuell trupp. Transferhistoriken visas fortfarande för sammanhang." : "En UT-händelse kan inte lämna samma spelare kvar i KÄND TRUPP JUST NU. En senare IN flyttar spelaren till det nya laget. ECL-Free Agents behandlas som UT från senast kända ECL-lag."}</aside>
    </div>`;
  }

  function bindCardNavigation(host) {
    if (!host || host.dataset.cardNavigationBound === "true") return;
    host.dataset.cardNavigationBound = "true";

    host.addEventListener("click", (event) => {
      const card = event.target.closest(".ecl27v2-card[data-build-url]");
      if (!card || !host.contains(card)) return;
      if (event.target.closest("a,button,input,select,option,summary,details,label")) return;
      window.location.href = card.dataset.buildUrl;
    });

    host.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const card = event.target.closest(".ecl27v2-card[data-build-url]");
      if (!card || event.target !== card) return;
      event.preventDefault();
      window.location.href = card.dataset.buildUrl;
    });
  }

  function injectStyles() {
    if ($("#ecl27TeamBuildsV2Style")) return;
    const style = document.createElement("style");
    style.id = "ecl27TeamBuildsV2Style";
    style.textContent = `
      .ecl27v2-card-source{display:inline-block;margin-top:12px;color:#f0d58b;font-size:9px;font-weight:850}
      .ecl27v2{margin:28px 0 44px;color:#f5f1e8;scroll-margin-top:90px}.ecl27v2 *{box-sizing:border-box}.ecl27v2 a{color:inherit;text-decoration:none}.ecl27v2 a:hover,.ecl27v2 a:focus-visible{color:#f0d58b;text-decoration:underline;text-underline-offset:2px}
      .ecl27v2 [hidden]{display:none!important}.winter-build-team-heading{display:flex;align-items:center;gap:12px}.winter-build-team-heading h4,#winterBuildMoves h4{margin:0;font-size:1.1rem}.winter-build-team-heading p,#winterBuildMoves p{margin:5px 0;color:#9fb0c0;font-size:.88rem}.winter-build-logo{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px}.winter-build-logo img{width:100%;height:100%;object-fit:contain}.winter-build-team-heading+details{margin-top:13px;padding-top:10px;border-top:1px solid #203549}.winter-build-team-heading+details summary{cursor:pointer;color:#f0d58b}.winter-build-team-heading+details ul{padding-inline-start:1.2rem}.winter-build-agents{display:flex;flex-wrap:wrap;gap:10px;padding:14px}.winter-build-agents a{border:1px solid #203549;border-radius:8px;padding:6px 10px}#winterBuildMoves time{color:#f0d58b;font-size:.8rem}
      .ecl27v2-hero{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:28px;padding:32px;border:1px solid rgba(214,177,95,.3);border-radius:22px;background:linear-gradient(135deg,#030b14,#071426);box-shadow:0 24px 60px rgba(0,0,0,.22)}.ecl27v2-hero h2{margin:4px 0 12px;font-size:clamp(36px,4vw,64px);line-height:.95;letter-spacing:-.04em}.ecl27v2-hero>div>p:last-of-type{max-width:850px;color:#aebdca;line-height:1.6}
      .ecl27v2-stamp{align-self:center;padding:18px;border:1px solid rgba(214,177,95,.25);border-radius:15px;background:rgba(0,0,0,.22)}.ecl27v2-stamp span,.ecl27v2-stamp small{display:block;color:#7890a4;font-size:10px;font-weight:900;letter-spacing:.1em}.ecl27v2-stamp strong{display:block;margin:6px 0 8px;color:#f0d58b;font-size:18px}
      .ecl27v2-overview{display:grid;grid-template-columns:repeat(5,1fr);margin:14px 0 20px;border:1px solid #172839;border-radius:16px;overflow:hidden;background:#030a12}.ecl27v2-overview>div{padding:18px 20px;border-right:1px solid #172839}.ecl27v2-overview>div:last-child{border-right:0}.ecl27v2-overview span{display:block;color:#57e6dc;font-size:9px;font-weight:950;letter-spacing:.12em}.ecl27v2-overview strong{display:block;margin:5px 0 2px;color:#ffd900;font-size:30px}.ecl27v2-overview small{color:#70869a;font-size:10px}
      .ecl27v2-panel{margin-top:16px;border:1px solid #172839;border-radius:18px;background:#02080e;overflow:hidden}.ecl27v2-head{display:flex;justify-content:space-between;align-items:end;gap:16px;padding:20px 22px;border-bottom:1px solid #172839}.ecl27v2-head h3{margin:3px 0 0;font-size:27px}.ecl27v2-head>span{color:#71879a;font-size:11px}
      .ecl27v2-feed{display:grid;grid-template-columns:repeat(2,1fr);gap:1px;background:#172839}.ecl27v2-feed-row{display:grid;grid-template-columns:48px 32px minmax(90px,.8fr) minmax(100px,1fr);gap:8px;align-items:center;min-height:52px;padding:9px 14px;background:#030a11}.ecl27v2-feed-row>time{color:#71879a;font-size:10px}.ecl27v2-feed-row>b{display:grid;place-items:center;height:23px;border-radius:5px;font-size:9px}.ecl27v2-feed-row>b.in{color:#46e8d2;background:rgba(38,209,177,.1)}.ecl27v2-feed-row>b.out{color:#ff7777;background:rgba(255,90,90,.1)}.ecl27v2-feed-row>small{grid-column:4;color:#738698}
      .ecl27v2-toolbar{display:grid;grid-template-columns:1.4fr .7fr .8fr;gap:10px;padding:14px;border-bottom:1px solid #172839}.ecl27v2-toolbar label{display:grid;gap:5px;color:#52e4dc;font-size:8px;font-weight:950;letter-spacing:.12em}.ecl27v2-toolbar input,.ecl27v2-toolbar select{height:43px;border:1px solid #203549;border-radius:9px;background:#020811;color:#fff;padding:0 12px}
      .ecl27v2-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:14px}.ecl27v2-card{position:relative;overflow:hidden;padding:17px;border:1px solid rgba(214,177,95,.27);border-radius:16px;background:linear-gradient(155deg,#04111d,#02080e);transition:border-color .16s ease,transform .16s ease,box-shadow .16s ease}.ecl27v2-card.is-clickable{cursor:pointer}.ecl27v2-card.is-clickable:hover,.ecl27v2-card.is-clickable:focus-visible{border-color:rgba(240,213,139,.7);transform:translateY(-2px);box-shadow:0 18px 36px rgba(0,0,0,.28);outline:none}.ecl27v2-card-open{margin-top:12px;color:#d6b15f;font-size:9px;font-weight:900;letter-spacing:.04em;text-align:right}.ecl27v2-watermark{position:absolute;right:-20px;top:55px;width:150px;height:150px;opacity:.05;filter:grayscale(1)}.ecl27v2-watermark img{width:100%;height:100%;object-fit:contain}
      .ecl27v2-card header{position:relative;z-index:1;display:grid;grid-template-columns:64px 1fr;gap:12px;align-items:center}.ecl27v2-logo{display:grid;place-items:center;width:64px;height:64px;border:1px solid #203549;border-radius:14px;background:#061522;overflow:hidden}.ecl27v2-logo img{width:86%;height:86%;object-fit:contain}.ecl27v2-logo span{color:#e4c56f;font-weight:950}.ecl27v2-card header p{margin:0 0 3px;color:#5de5dd;font-size:8px;font-weight:900;letter-spacing:.1em}.ecl27v2-card h3{margin:0;font-size:24px;line-height:1.05}
      .ecl27v2-badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.ecl27v2-badges span,.ecl27v2-badges b{padding:4px 7px;border:1px solid #264056;border-radius:999px;font-size:8px;letter-spacing:.06em}.ecl27v2-badges .is-green{color:#44e6b9}.ecl27v2-badges .is-yellow{color:#f0d58b}.ecl27v2-badges .is-orange{color:#ffb35f}.ecl27v2-badges .is-red{color:#ff7e7e}.ecl27v2-badges .is-official{border-color:rgba(87,230,220,.55);background:rgba(87,230,220,.08);color:#57e6dc;font-weight:950}
      .ecl27v2-metrics{position:relative;z-index:1;display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:15px 0}.ecl27v2-metrics>div{padding:9px;border:1px solid #152b3c;border-radius:9px;background:#030c14}.ecl27v2-metrics span{display:block;color:#6b879a;font-size:7px;font-weight:900}.ecl27v2-metrics strong{display:block;margin-top:4px;font-size:20px}.ecl27v2-metrics .in,.ecl27v2-detail-metrics .in{color:#45e3c5}.ecl27v2-metrics .out,.ecl27v2-detail-metrics .out{color:#ff7d7d}
      .ecl27v2-roster label,.ecl27v2-recruit label,.ecl27v2-moves label{display:block;margin-bottom:7px;color:#6d879a;font-size:8px;font-weight:950;letter-spacing:.1em}.ecl27v2-roster>div{display:flex;flex-wrap:wrap;gap:5px}.ecl27v2-roster-player{padding:5px 7px;border:1px solid #1c3447;border-radius:6px;background:#05121c;color:#dfe7ed;font-size:9px}.ecl27v2-roster em{color:#778b9c;font-size:10px}
      .ecl27v2-recruit{position:relative;margin-top:12px;padding:10px 72px 10px 10px;border:1px solid rgba(214,177,95,.18);border-radius:9px;background:rgba(214,177,95,.035)}.ecl27v2-recruit div{color:#d9c790;font-size:9px}.ecl27v2-recruit time{position:absolute;right:10px;top:10px;color:#71879a;font-size:8px}
      .ecl27v2-moves{margin-top:14px;padding-top:12px;border-top:1px solid #142737}.ecl27v2-move{display:grid;grid-template-columns:28px minmax(80px,1fr) minmax(0,1.1fr) 42px;gap:6px;align-items:center;padding:6px 0;border-bottom:1px solid rgba(24,47,63,.45)}.ecl27v2-move>span{font-size:8px;font-weight:950}.ecl27v2-move--in>span{color:#45e3c5}.ecl27v2-move--out>span{color:#ff7d7d}.ecl27v2-move.is-fa{background:rgba(255,211,79,.025)}.ecl27v2-player{font-size:10px;font-weight:800}.ecl27v2-move small{color:#71879a;font-size:8px}.ecl27v2-move time{color:#61798d;font-size:8px;text-align:right}.ecl27v2-inline-team{color:#8ba4b7!important}.ecl27v2-moves>p{color:#738698;font-size:10px}.ecl27v2-card details{margin-top:10px}.ecl27v2-card summary{cursor:pointer;color:#d9bd71;font-size:9px;font-weight:900}
      .ecl27v2-method{margin-top:15px;padding:18px 20px;border-left:3px solid #d6b15f;background:#060d14;color:#91a4b4;font-size:11px;line-height:1.55}.ecl27v2-method strong{display:block;margin-bottom:4px;color:#f0d58b}
      .ecl27v2-detail{display:grid;gap:16px}.ecl27v2-back{width:max-content;padding:8px 12px;border:1px solid #203549;border-radius:999px;background:#030a11;color:#b8c7d2!important;font-size:10px;font-weight:850}.ecl27v2-detail-hero{display:grid;grid-template-columns:150px minmax(0,1fr);gap:26px;align-items:center;padding:28px;border:1px solid rgba(214,177,95,.32);border-radius:20px;background:linear-gradient(145deg,#04111d,#02080e);box-shadow:0 24px 54px rgba(0,0,0,.24)}.ecl27v2-detail-logo{display:grid;place-items:center;width:150px;height:150px;border:1px solid #203549;border-radius:24px;background:#061522;overflow:hidden}.ecl27v2-detail-logo img{width:88%;height:88%;object-fit:contain}.ecl27v2-detail-logo span{color:#e4c56f;font-size:32px;font-weight:950}.ecl27v2-detail-title h2{margin:3px 0 10px;font-size:clamp(40px,5vw,72px);line-height:.92;letter-spacing:-.045em}.ecl27v2-detail-title>p:last-of-type{max-width:850px;color:#91a4b4;line-height:1.6}.ecl27v2-team-profile{display:inline-flex;margin-top:10px;padding:9px 12px;border:1px solid rgba(214,177,95,.35);border-radius:9px;color:#f0d58b!important;font-size:10px;font-weight:900}.ecl27v2-detail-metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.ecl27v2-detail-metrics>div{padding:16px;border:1px solid #172839;border-radius:12px;background:#030a11}.ecl27v2-detail-metrics span{display:block;color:#6b879a;font-size:8px;font-weight:950;letter-spacing:.1em}.ecl27v2-detail-metrics strong{display:block;margin-top:6px;font-size:28px}.ecl27v2-detail-metrics .status-text{font-size:15px;color:#f0d58b;line-height:1.25}.ecl27v2-detail-panel{padding:20px;border:1px solid #172839;border-radius:16px;background:#02080e}.ecl27v2-detail-panel-head{display:flex;align-items:end;justify-content:space-between;gap:14px;margin-bottom:14px}.ecl27v2-detail-panel-head h3{margin:2px 0 0;font-size:24px}.ecl27v2-detail-panel-head>span{color:#70869a;font-size:9px}.ecl27v2-roster-status{display:flex;align-items:center;gap:9px;flex-wrap:wrap;justify-content:flex-end}.ecl27v2-roster-status span{color:#70869a;font-size:9px}.ecl27v2-roster-status b{padding:5px 8px;border:1px solid #264056;border-radius:999px;font-size:8px;letter-spacing:.06em;text-transform:uppercase}.ecl27v2-roster-status .is-green{color:#44e6b9}.ecl27v2-roster-status .is-yellow{color:#f0d58b}.ecl27v2-roster-status .is-orange{color:#ffb35f}.ecl27v2-roster-status .is-red{color:#ff7e7e}.ecl27v2-detail-base-list{display:flex;flex-wrap:wrap;gap:8px}.ecl27v2-detail-base-player{padding:9px 11px;border:1px solid #1c3447;border-radius:8px;background:#05121c;font-size:11px;font-weight:850}.ecl27v2-detail-recruit{margin:0}.ecl27v2-detail-empty{margin:0;color:#71879a;font-size:11px;line-height:1.5}.ecl27v2-detail-timeline .ecl27v2-move{grid-template-columns:42px minmax(140px,.8fr) minmax(160px,1.2fr) 62px;padding:10px 0}.ecl27v2-detail-timeline .ecl27v2-player{font-size:12px}.ecl27v2-detail-timeline .ecl27v2-move small,.ecl27v2-detail-timeline .ecl27v2-move time{font-size:10px}
      .ecl27v2-detail-roster-featured{padding:22px}.ecl27v2-roster-feature-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.ecl27v2-roster-feature{position:relative;display:grid;grid-template-columns:150px minmax(0,1fr);min-height:248px;overflow:hidden;border:1px solid rgba(214,177,95,.42);border-radius:16px;background:linear-gradient(135deg,#04111d 0%,#02070d 75%);color:#fff!important;transition:transform .15s ease,border-color .15s ease,box-shadow .15s ease}.ecl27v2-roster-feature:hover,.ecl27v2-roster-feature:focus-visible{transform:translateY(-2px);border-color:#f0d58b;box-shadow:0 18px 34px rgba(0,0,0,.3);text-decoration:none!important;outline:none}.ecl27v2-roster-feature:before{content:"";position:absolute;inset:0 auto 0 0;width:4px;background:#f0d000;z-index:3}.ecl27v2-roster-feature__portrait{position:relative;z-index:2;overflow:hidden;background:linear-gradient(155deg,#0a2a48,#06101b)}.ecl27v2-roster-feature__portrait:after{content:"";position:absolute;inset:0;border-right:1px solid rgba(240,208,0,.5);pointer-events:none}.ecl27v2-roster-feature__portrait img{display:block;width:100%;height:100%;min-height:248px;object-fit:cover;object-position:center top}.ecl27v2-roster-feature__watermark{position:absolute;right:-22px;top:-12px;width:145px;height:145px;object-fit:contain;opacity:.07;filter:grayscale(1);pointer-events:none}.ecl27v2-roster-feature__body{position:relative;z-index:2;display:flex;flex-direction:column;padding:16px}.ecl27v2-roster-feature__top{display:flex;align-items:center;justify-content:space-between;gap:12px}.ecl27v2-roster-feature__top span{color:#48e4dc;font-size:8px;font-weight:950;letter-spacing:.12em}.ecl27v2-roster-feature__top-meta{display:flex;align-items:center;gap:7px}.ecl27v2-country-flag{width:28px;height:18px;border-color:rgba(255,255,255,.26);border-radius:2px;box-shadow:0 0 0 1px rgba(0,0,0,.18)}.ecl27v2-roster-feature__top b{display:grid;place-items:center;min-width:34px;height:28px;padding:0 8px;border:1px solid #e6cb36;border-radius:8px;color:#ffe52b;font-size:13px}.ecl27v2-roster-feature h4{margin:8px 0 10px;font-size:clamp(22px,2vw,32px);line-height:.95;letter-spacing:-.035em}.ecl27v2-roster-feature__evidence{display:flex;align-items:center;gap:8px;min-height:34px;padding:7px 9px;border:1px solid rgba(214,177,95,.24);border-radius:8px;background:rgba(214,177,95,.045)}.ecl27v2-roster-feature__evidence strong{color:#f0d58b;font-size:9px;letter-spacing:.04em}.ecl27v2-roster-feature__evidence small{color:#8ca1b2;font-size:8px}.ecl27v2-roster-feature__evidence.is-in strong{color:#49e7cb}.ecl27v2-roster-feature__evidence.is-poster strong,.ecl27v2-roster-feature__evidence.is-snapshot strong{color:#ffe257}.ecl27v2-roster-feature__stats{display:grid;grid-template-columns:repeat(3,1fr);margin-top:11px;border:1px solid #193247;border-radius:9px;overflow:hidden;background:#020a12}.ecl27v2-roster-feature__stats>div{padding:8px 7px;border-right:1px solid #193247}.ecl27v2-roster-feature__stats>div:last-child{border-right:0}.ecl27v2-roster-feature__stats span,.ecl27v2-roster-feature__latest span{display:block;color:#5be5dc;font-size:6px;font-weight:950;letter-spacing:.1em}.ecl27v2-roster-feature__stats strong{display:block;margin-top:3px;font-size:17px}.ecl27v2-roster-feature__latest{margin-top:auto;padding-top:9px}.ecl27v2-roster-feature__latest strong{display:block;margin-top:3px;color:#aebdca;font-size:8px;line-height:1.35}.ecl27v2-roster-feature.is-loading{opacity:.78}.ecl27v2-roster-feature.is-loading .ecl27v2-roster-feature__portrait img{filter:grayscale(.25)}
      .ecl27v2-teamrp{display:grid;grid-template-columns:1.2fr .8fr .8fr .9fr;margin:0 18px 15px;border:1px solid rgba(214,177,95,.28);border-radius:11px;overflow:hidden;background:linear-gradient(135deg,rgba(214,177,95,.08),rgba(4,15,25,.7))}.ecl27v2-teamrp>div{padding:10px 11px;border-right:1px solid rgba(214,177,95,.18)}.ecl27v2-teamrp>div:last-child{border-right:0}.ecl27v2-teamrp span{display:block;color:#6fe7df;font-size:7px;font-weight:950;letter-spacing:.11em}.ecl27v2-teamrp span em{margin-left:4px;color:#f0d58b;font-style:normal}.ecl27v2-teamrp strong{display:block;margin-top:4px;color:#f5f1e8;font-size:16px}.ecl27v2-teamrp>div:first-child strong{color:#ffe257;font-size:20px}.ecl27v2-teamrp:not([data-loaded="true"]){opacity:.7}
      .ecl27v2-power-detail{border-color:rgba(214,177,95,.36);background:linear-gradient(135deg,#071522,#02080e)}.ecl27v2-power-detail-grid{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid rgba(214,177,95,.22);border-radius:13px;overflow:hidden;background:#02080e}.ecl27v2-power-detail-grid>div{padding:17px 16px;border-right:1px solid rgba(214,177,95,.16)}.ecl27v2-power-detail-grid>div:last-child{border-right:0}.ecl27v2-power-detail-grid span{display:block;color:#59e5dc;font-size:8px;font-weight:950;letter-spacing:.11em}.ecl27v2-power-detail-grid strong{display:block;margin:5px 0 3px;font-size:28px}.ecl27v2-power-detail-grid small{color:#8297a9;font-size:9px}.ecl27v2-power-detail-grid small b{color:#f0d58b}.ecl27v2-power-detail-grid .is-primary strong{color:#ffe257;font-size:34px}.ecl27v2-power-detail-grid .is-primary small{color:#f0d58b;font-weight:900}.ecl27v2-power-note{margin:13px 0 0;color:#71879a;font-size:10px;line-height:1.55}
      @media(max-width:1180px){.ecl27v2-grid{grid-template-columns:repeat(2,1fr)}.ecl27v2-feed{grid-template-columns:1fr}.ecl27v2-roster-feature-grid{grid-template-columns:1fr}.ecl27v2-power-detail-grid{grid-template-columns:repeat(2,1fr)}.ecl27v2-power-detail-grid>div:nth-child(2){border-right:0}.ecl27v2-power-detail-grid>div:nth-child(-n+2){border-bottom:1px solid rgba(214,177,95,.16)}}
      @media(max-width:780px){.ecl27v2-hero{grid-template-columns:1fr;padding:23px}.ecl27v2-overview{grid-template-columns:repeat(2,1fr)}.ecl27v2-toolbar{grid-template-columns:1fr}.ecl27v2-grid{grid-template-columns:1fr}.ecl27v2-teamrp{grid-template-columns:repeat(2,1fr)}.ecl27v2-teamrp>div:nth-child(2){border-right:0}.ecl27v2-teamrp>div:nth-child(-n+2){border-bottom:1px solid rgba(214,177,95,.18)}.ecl27v2-feed-row{grid-template-columns:42px 30px 1fr}.ecl27v2-feed-row>.ecl27v2-feed-team,.ecl27v2-feed-row>small{grid-column:3}.ecl27v2-move{grid-template-columns:28px minmax(90px,1fr) 46px}.ecl27v2-move small{grid-column:2}.ecl27v2-move time{grid-column:3;grid-row:1}.ecl27v2-detail-hero{grid-template-columns:92px 1fr;padding:18px;gap:16px}.ecl27v2-detail-logo{width:92px;height:92px;border-radius:16px}.ecl27v2-detail-title h2{font-size:36px}.ecl27v2-detail-metrics{grid-template-columns:repeat(2,1fr)}.ecl27v2-detail-timeline .ecl27v2-move{grid-template-columns:28px minmax(90px,1fr) 46px}.ecl27v2-detail-timeline .ecl27v2-move small{grid-column:2}.ecl27v2-detail-timeline .ecl27v2-move time{grid-column:3;grid-row:1}.ecl27v2-roster-feature{grid-template-columns:112px minmax(0,1fr);min-height:218px}.ecl27v2-roster-feature__portrait img{min-height:218px}.ecl27v2-roster-feature__body{padding:12px}.ecl27v2-roster-feature__stats strong{font-size:14px}.ecl27v2-roster-feature__evidence{align-items:flex-start;flex-direction:column;gap:2px}}
      /* Main-site visual alignment v1 */
      .ecl27v2{
        margin:0 0 70px;
        color:#f4f1e9;
      }
      .ecl27v2-hero{
        grid-template-columns:minmax(0,1.35fr) minmax(280px,.65fr);
        gap:0;
        padding:64px 0;
        border:0;
        border-top:1px solid rgba(255,255,255,.12);
        border-bottom:1px solid rgba(255,255,255,.12);
        border-radius:0;
        background:transparent;
        box-shadow:none;
      }
      .ecl27v2-hero>div:first-child{
        padding:34px 38px;
      }
      .ecl27v2-hero h2{
        margin:8px 0 18px;
        font-family:"Arial Black",Impact,Haettenschweiler,sans-serif;
        font-size:clamp(4.2rem,7vw,7rem);
        font-weight:900;
        letter-spacing:-.065em;
        line-height:.82;
      }
      .ecl27v2-hero>div>p:last-of-type{
        max-width:760px;
        margin:0;
        color:#a2a8a5;
        font-size:.96rem;
        line-height:1.65;
      }
      .ecl27v2-stamp{
        display:grid;
        align-content:space-between;
        margin:0;
        padding:34px 30px;
        border:0;
        border-radius:0;
        color:#080909;
        background:#ffd000;
      }
      .ecl27v2-stamp span,
      .ecl27v2-stamp small,
      .ecl27v2-stamp strong{
        color:#080909;
      }
      .ecl27v2-stamp strong{
        margin:12px 0 8px;
        font-family:"Arial Black",Impact,Haettenschweiler,sans-serif;
        font-size:clamp(1.75rem,2.6vw,2.7rem);
        letter-spacing:-.04em;
        line-height:.95;
      }
      .ecl27v2-stamp small{opacity:.72}
      /* Shared yellow-block eyebrow v1 */
      @media(min-width:921px){
        .ecl27v2-stamp>span:first-child{
          display:block;
          margin:0 0 12px;
          padding:0;
          color:#080909;
          font-family:Inter,Arial,Helvetica,sans-serif;
          font-size:10px;
          font-weight:1000;
          line-height:1;
          letter-spacing:.095em;
          text-transform:uppercase;
        }
      }

      .ecl27v2-overview{
        grid-template-columns:repeat(4,minmax(0,1fr));
        margin:22px 0 28px;
        border-color:rgba(255,255,255,.12);
        border-radius:0;
        background:#0b0d0d;
      }
      .ecl27v2-overview>div{
        min-height:108px;
        padding:20px;
        border-right-color:rgba(255,255,255,.12);
      }
      .ecl27v2-overview span{color:#858f8c}
      .ecl27v2-overview strong{
        color:#ffd000;
        font-family:"Arial Black",Impact,Haettenschweiler,sans-serif;
        font-size:2.15rem;
      }
      .ecl27v2-overview small{color:#707875}
      .ecl27v2-panel{
        margin-top:22px;
        border-color:rgba(255,255,255,.12);
        border-radius:0;
        background:#0b0d0d;
      }
      .ecl27v2-head{
        padding:18px 20px;
        border-bottom-color:rgba(255,255,255,.12);
      }
      .ecl27v2-head h3{
        font-family:"Arial Black",Impact,Haettenschweiler,sans-serif;
        font-size:2rem;
        letter-spacing:-.035em;
      }
      .ecl27v2-feed{
        gap:0;
        background:rgba(255,255,255,.12);
      }
      .ecl27v2-feed-row{
        background:#0b0d0d;
      }
      .ecl27v2-toolbar{
        gap:10px;
        padding:16px;
        border-bottom-color:rgba(255,255,255,.12);
      }
      .ecl27v2-toolbar label{
        color:#79ddd6;
      }
      .ecl27v2-toolbar input,
      .ecl27v2-toolbar select{
        height:46px;
        border-color:rgba(255,208,0,.28);
        border-radius:0;
        background:#101111;
      }
      .ecl27v2-toolbar input:focus,
      .ecl27v2-toolbar select:focus{
        outline:none;
        border-color:#ffd000;
        box-shadow:inset 0 0 0 1px rgba(255,208,0,.16);
      }
      .ecl27v2-grid{
        gap:0;
        padding:0;
        border-top:0;
        border-left:1px solid rgba(255,255,255,.12);
      }
      .ecl27v2-card{
        padding:20px;
        border:0;
        border-right:1px solid rgba(255,255,255,.12);
        border-bottom:1px solid rgba(255,255,255,.12);
        border-radius:0;
        background:#0b0d0d;
        box-shadow:none;
      }
      .ecl27v2-card.is-clickable:hover,
      .ecl27v2-card.is-clickable:focus-visible{
        transform:none;
        border-color:rgba(255,255,255,.12);
        background:linear-gradient(145deg,rgba(255,208,0,.045),#0b0d0d 52%);
        box-shadow:none;
      }
      .ecl27v2-card-open{
        color:#ffd000;
      }
      .ecl27v2-watermark{
        opacity:.055;
        filter:grayscale(1);
      }
      .ecl27v2-logo,
      .ecl27v2-badges span,
      .ecl27v2-badges b,
      .ecl27v2-metrics>div,
      .ecl27v2-roster-player,
      .ecl27v2-recruit,
      .ecl27v2-back,
      .ecl27v2-detail-logo,
      .ecl27v2-detail-metrics>div,
      .ecl27v2-detail-panel,
      .ecl27v2-team-profile,
      .ecl27v2-roster-status b,
      .ecl27v2-detail-base-player{
        border-radius:0;
      }
      .ecl27v2-logo,
      .ecl27v2-detail-logo{
        border-color:rgba(255,255,255,.12);
        background:#0a0c0c;
      }
      .ecl27v2-card header p,
      .ecl27v2-roster label,
      .ecl27v2-recruit label,
      .ecl27v2-moves label{
        color:#7adfd8;
      }
      .ecl27v2-card h3{
        font-family:"Arial Black",Impact,Haettenschweiler,sans-serif;
        letter-spacing:-.035em;
      }
      .ecl27v2-badges span,
      .ecl27v2-badges b{
        border-color:rgba(255,255,255,.14);
      }
      .ecl27v2-metrics>div{
        border-color:rgba(255,255,255,.1);
        background:#101212;
      }
      .ecl27v2-roster-player{
        border-color:rgba(255,255,255,.11);
        background:#101212;
      }
      .ecl27v2-recruit{
        border-left:3px solid #ffd000;
        border-top-color:rgba(255,255,255,.09);
        border-right-color:rgba(255,255,255,.09);
        border-bottom-color:rgba(255,255,255,.09);
        background:rgba(255,208,0,.035);
      }
      .ecl27v2-moves{
        border-top-color:rgba(255,255,255,.09);
      }
      .ecl27v2-method{
        margin-top:22px;
        padding:18px 20px;
        border-left-color:#ffd000;
        background:#0b0d0d;
      }
      .ecl27v2-detail{
        gap:0;
      }
      .ecl27v2-back{
        margin-bottom:16px;
        border-color:rgba(255,255,255,.14);
        background:transparent;
      }
      .ecl27v2-detail-hero{
        gap:28px;
        padding:30px 0;
        border:0;
        border-top:1px solid rgba(255,255,255,.12);
        border-bottom:1px solid rgba(255,255,255,.12);
        border-radius:0;
        background:transparent;
        box-shadow:none;
      }
      .ecl27v2-detail-title h2{
        font-family:"Arial Black",Impact,Haettenschweiler,sans-serif;
        letter-spacing:-.06em;
      }
      .ecl27v2-detail-metrics{
        gap:0;
        margin-top:22px;
        border-top:1px solid rgba(255,255,255,.12);
        border-left:1px solid rgba(255,255,255,.12);
      }
      .ecl27v2-detail-metrics>div{
        border:0;
        border-right:1px solid rgba(255,255,255,.12);
        border-bottom:1px solid rgba(255,255,255,.12);
        background:#0b0d0d;
      }
      .ecl27v2-detail-panel{
        margin-top:22px;
        border-color:rgba(255,255,255,.12);
        background:#0b0d0d;
      }

      @media(max-width:780px){
        .ecl27v2{margin-bottom:38px}
        .ecl27v2-hero{
          grid-template-columns:1fr;
          padding:28px 0;
        }
        .ecl27v2-hero>div:first-child,
        .ecl27v2-stamp{
          padding:24px 18px;
        }
        .ecl27v2-hero h2{
          font-size:clamp(3.35rem,15vw,5.2rem);
        }
        .ecl27v2-stamp{min-height:150px}
        .ecl27v2-overview{
          grid-template-columns:repeat(2,minmax(0,1fr));
        }
        .ecl27v2-overview>div{
          min-height:96px;
          padding:15px;
        }
        .ecl27v2-head{
          align-items:flex-start;
          flex-direction:column;
          padding:16px;
        }
        .ecl27v2-head h3{font-size:1.65rem}
        .ecl27v2-toolbar{padding:12px}
        .ecl27v2-card{padding:16px}
        .ecl27v2-detail-hero{
          grid-template-columns:82px minmax(0,1fr);
          gap:14px;
          padding:22px 0;
        }
        .ecl27v2-detail-logo{
          width:82px;
          height:82px;
        }
        .ecl27v2-detail-title h2{font-size:2.4rem}
        .ecl27v2-detail-panel{padding:16px}
      }

    `;
    document.head.appendChild(style);
  }

  function reconcileRegisteredBuildPlayers(teams, registrations, identityRows = []) {
    // Use every registered team, including foreign clubs containing Swedish players.
    const registeredIds = new Set(registrations.flatMap(team => team.players.map(player => Number(player.id))));
    const registeredNames = new Set(registrations.flatMap(team => team.players.map(player => playerKey(player.name))));
    const identities = new Map(identityRows.map(row => [
      playerKey(row.display_gamertag), sportsGamerId(row.sports_gamer_player_url)
    ]));
    return teams.map(team => ({
      ...team,
      playersNow: (team.playersNow || []).filter(name => {
        const key = playerKey(name);
        const id = identities.get(key);
        return id ? !registeredIds.has(Number(id)) : !registeredNames.has(key);
      })
    }));
  }

  let currentBuildStateRequest;
  function loadCurrentBuildState() {
    if (!currentBuildStateRequest) {
      currentBuildStateRequest = (async () => {
        const registration = await window.SEH_loadSwedishWinterRegistrations();
        const names = [...new Set(model.teams.flatMap(team => team.playersNow))];
        const identityRows = [];
        for (let start = 0; start < names.length; start += 60) {
          identityRows.push(...await fetchDirectoryRows(names.slice(start, start + 60)));
        }
        const teams = reconcileRegisteredBuildPlayers(model.teams, [...registration.snapshot.teams,...(registration.snapshot.officialTeams || [])], identityRows);
        window.SEH_ECL27_CURRENT_ROSTER_V1 = {
          ...sharedBuildRoster,
          teams: sharedBuildRoster.teams.map(row => ({
            ...row, players: teams.find(team => norm(team.name) === norm(row.name))?.playersNow || []
          }))
        };
        window.dispatchEvent(new CustomEvent('seh-ecl27-current-roster-ready', {
          detail: { build: DATA.build || '' }
        }));
        try { window.SEH_currentPlayerStatus?.invalidate?.(); } catch (_) {}
        return {...registration, teams};
      })().catch(error => {
        currentBuildStateRequest = null;
        throw error;
      });
    }
    return currentBuildStateRequest;
  }

  function unregisteredBuilds(teams, registrations) {
    const localIds = new Set(registrations.map(team => Number(team.club.team_id)));
    const names = new Set(registrations.map(team => norm(team.name)));
    return teams.filter(team => !localIds.has(Number(teamId(team.name))) && !names.has(norm(team.name))
      && (team.kind === "new" || team.recruitment || team.timeline.length));
  }

  function registeredWinterCardModel(team, buildTeams = []) {
    const matches = buildTeams.filter(build =>
      Number(teamId(build.name)) === Number(team.club.team_id) || norm(build.name) === norm(team.name));
    const history = matches.length === 1 ? matches[0] : null;
    return {
      name:team.name,
      localTeamId:team.club.team_id,
      division:SEH_WINTER_DIVISIONS[team.requestedDivision] || "Ej angiven",
      winterRegistration:team,
      winterLogoUrl:team.logoUrl || team.club.logo_url || "",
      powerLookupName:history?.name || team.name,
      logoName:history?.logoName || "",
      kind:"registered",
      playersNow:team.players.map(player => player.name),
      timeline:history?.timeline || [],
      inCount:history?.inCount ?? null,
      outCount:history?.outCount ?? null
    };
  }

  function renderRegisteredWinterCard(team, open, buildTeams = []) {
    return renderTeamCard(registeredWinterCardModel(team,buildTeams));
  }

  function hydrateWinterMoves(section) {
    const feed = $("#winterBuildMoves", section);
    void Promise.resolve().then(() => window.SEH_loadWinterTransfers()).then(rows => {
      if (!feed.isConnected) return;
      const verified = rows.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row.Date || "")
        && ["SE","SWE","SWEDEN","SVERIGE"].includes(String(row.nationality || "").trim().toUpperCase()))
        .slice(0, 8);
      feed.innerHTML = verified.length ? verified.map(row => `<article class="ecl27v2-card">
        <time datetime="${esc(row.Date)}">${esc(formatDate(row.Date))}</time>
        <h4><a href="${esc(window.SEH_playerProfileUrl(row.playerID, row.Player))}">${esc(row.Player)}</a></h4>
        <p>${esc(row.From)} <span aria-label="till">→</span> ${esc(row.To)}</p></article>`).join("")
        : "<p>Inga daterade Winter-byten har publicerats ännu.</p>";
    }).catch(() => { if (feed.isConnected) feed.textContent = "Kunde inte hämta Winter-byten."; });
  }

  function hydrateFreeAgents(section) {
    const panel = $("#winterBuildFreeAgents", section);
    if(window.SEH_useSavedBuildData()){
      void window.SEH_savedFreeAgentPreview().then(rows=>{
        if(!panel.isConnected)return;
        panel.innerHTML=rows.length?'<p>Senast sparade FA-statusar · ej liveverifierade</p>'+rows.slice(0,6).map(row=>'<a href="#/spelare/'+encodeURIComponent(row.player_key)+'">'+esc(row.display_gamertag)+'</a>').join(''):'<p>Öppna Free Agents för aktuell lista.</p>';
      }).catch(()=>{if(panel.isConnected)panel.textContent='Öppna Free Agents för aktuell lista.';});
      return;
    }
    const client = getDirectoryClient();
    if (!client) { panel.textContent = "Öppna Free Agents för hela listan."; return; }
    void (async () => {
      try {
        const {data,error} = await client.from("v_ehockey_free_agents_public")
          .select("player_key,display_gamertag").order("fa_date", {ascending:false}).limit(6);
        if (error) throw error;
        if (!panel.isConnected) return;
        const listed = (data || []).filter(row => row.display_gamertag);
        panel.innerHTML = listed.length ? listed.map(row => `<a href="${esc(window.SEH_playerProfileUrl(row.player_key,row.display_gamertag))}">${esc(row.display_gamertag)}</a>`).join("")
          : "<p>Inga aktiva Free Agent-annonser just nu.</p>";
      } catch { if (panel.isConnected) panel.textContent = "Kunde inte hämta annonserna här. Öppna Free Agents för hela listan."; }
    })();
  }

  function renderListSection(section, wantedSlug) {
    state.search = "";
    state.division = "all";
    state.status = "all";
    state.unregistered = null;

    section.innerHTML = `<header class="ecl27v2-hero"><div><p class="directory-kicker">ECL ’27 WINTER</p><h2>Svenska lagbyggen</h2><p>Följ vilka svenska lag som har anmält sig och vilka spelare de har registrerat inför Winter.</p></div>
      <div class="ecl27v2-stamp"><span>ANMÄLAN</span><strong>ECL ’27 Winter</strong><small><a href="https://sportsgamer.gg/leagues/535/registration" target="_blank" rel="noopener">Officiell anmälan på SportsGamer ↗</a></small></div></header>
      <section class="ecl27v2-panel"><div class="ecl27v2-head"><div><p class="directory-kicker">SPORTSGAMER</p><h3>Anmälda svenska lag</h3></div><span id="winterBuildCount" role="status">Hämtar trupper…</span></div>
        <div class="ecl27v2-toolbar"><label>SÖK<input id="winterBuildSearch" type="search" placeholder="Lag eller spelare…"></label><label>ANSÖKT DIVISION<select id="winterBuildDivision"><option value="all">Alla divisioner</option>${Object.entries(SEH_WINTER_DIVISIONS).map(([id,division]) => `<option value="${id}">${esc(division)}</option>`).join("")}</select></label></div>
        <div id="winterBuildRegistered" class="ecl27v2-grid"></div>
      </section>
      <section class="ecl27v2-panel"><div class="ecl27v2-head"><div><p class="directory-kicker">VERIFIERADE WINTER-BYTEN</p><h3>Senaste byten</h3></div><a href="#/sasong/ecl27winter?section=transfers">Alla byten →</a></div><div id="winterBuildMoves" class="ecl27v2-grid">Hämtar byten…</div></section>
      ${renderDiscordMoves()}
      <section class="ecl27v2-panel"><div class="ecl27v2-head"><div><p class="directory-kicker">SPELARE SOM SÖKER LAG</p><h3>Free Agents</h3></div><a href="#/free-agents">Alla Free Agents →</a></div><div id="winterBuildFreeAgents" class="winter-build-agents">Hämtar annonser…</div></section>
      <section class="ecl27v2-panel"><div class="ecl27v2-head"><div><p class="directory-kicker">ARBETSMATERIAL · EJ ANMÄLDA ÄNNU</p><h3>Lag som bygger vidare</h3></div><span id="ecl27v2Result" role="status">Kontrollerar anmälningar…</span></div>
        <div class="ecl27v2-toolbar" id="winterBuildProjectFilters" hidden><label>SÖK<input id="ecl27v2Search" type="search" placeholder="Lag eller spelare…"></label><label>TIDIGARE NIVÅ<select id="ecl27v2Division"><option value="all">Alla nivåer</option><option>Elite</option><option>Pro</option><option>Lite</option><option>Core</option><option>Neo</option><option value="Nytt">Nya projekt</option></select></label></div>
        <div id="ecl27v2Grid" class="ecl27v2-grid"></div>
      </section>
      <aside class="ecl27v2-method"><strong>Registrering är inte ett lagbyte</strong>Trupperna visar registrerade spelare. Byten visas separat. Pågående lagbyggen är en arbetsbild, inte officiella trupper. <a href="#/sasong/ecl26spring">ECL ’26 Spring →</a> · <a href="https://sportsgamer.gg/leagues/527" target="_blank" rel="noopener">SCL 27 hos SportsGamer ↗</a></aside>`;

    const search = $("#ecl27v2Search", section);
    const division = $("#ecl27v2Division", section);
    search.addEventListener("input", () => { state.search = search.value.trim(); renderGrid(); });
    division.addEventListener("change", () => { state.division = division.value; renderGrid(); });
    bindCardNavigation($("#ecl27v2Grid", section));
    hydrateWinterMoves(section);
    hydrateFreeAgents(section);

    const registered = $("#winterBuildRegistered", section);
    const count = $("#winterBuildCount", section);
    const projectCount = $("#ecl27v2Result", section);
    const teamSearch = $("#winterBuildSearch", section);
    const appliedDivision = $("#winterBuildDivision", section);
    void loadCurrentBuildState().then(({snapshot,swedishTeams,teams:buildTeams}) => {
      if (!section.isConnected) return;
      const wantedTeam = wantedSlug ? model.teams.find(team => slug(team.name) === wantedSlug) : null;
      const selected = wantedSlug && swedishTeams.find(team =>
        slug(team.name) === wantedSlug || (wantedTeam && Number(teamId(wantedTeam.name)) === Number(team.club.team_id)));
      state.unregistered = unregisteredBuilds(buildTeams, swedishTeams);
      const pendingTeam = wantedTeam && state.unregistered.find(team => norm(team.name) === norm(wantedTeam.name));
      if (selected) {
        const winterTeam = registeredWinterCardModel(selected,buildTeams);
        section.innerHTML = renderTeamDetail(winterTeam);
        hydrateDetailRoster(winterTeam, section);
        hydrateTeamPower(section);
        document.title = `${selected.name} – ECL ’27 Winter | Svensk eHockey`;
        return;
      }
      if (!selected && pendingTeam) {
        section.innerHTML = renderTeamDetail(pendingTeam);
        hydrateDetailRoster(pendingTeam, section);
        hydrateTeamPower(section);
        document.title = `${wantedTeam.name} – ECL 27 lagbygge | Svensk eHockey`;
        return;
      }

      const checked = new Date(snapshot.checkedAt).toLocaleString("sv-SE", {timeZone:"Europe/Stockholm",dateStyle:"short",timeStyle:"short"});
      const renderRegistered = (openId) => {
        const term = norm(teamSearch.value);
        const teams = swedishTeams.filter(team =>
          (appliedDivision.value === "all" || String(team.requestedDivision) === appliedDivision.value)
          && (!term || [team.name,...team.players.map(player => player.name)].some(name => norm(name).includes(term))))
          .sort((a,b) => (Number(a.requestedDivision) || 999) - (Number(b.requestedDivision) || 999) || a.name.localeCompare(b.name,"sv"));
        count.textContent = `${teams.length} av ${swedishTeams.length} svenska lag · hämtat ${checked}${window.SEH_useSavedBuildData()?" · sparat, ofullständigt underlag":""}`;
        registered.innerHTML = teams.length ? teams.map(team => renderRegisteredWinterCard(team, Number(team.id) === openId, buildTeams)).join("")
          : "<p>Inga anmälda svenska lag matchar filtret.</p>";
        applyTeamPowerToDom(registered);
      };
      teamSearch.addEventListener("input", () => renderRegistered());
      appliedDivision.addEventListener("change", () => renderRegistered());
      bindCardNavigation(registered);
      renderRegistered(selected ? Number(selected.id) : undefined);
      hydrateTeamPower(registered);
      if (selected) registered.querySelector(`[data-winter-roster="${Number(selected.id)}"]`)?.scrollIntoView({block:"center"});
      if (buildsUnavailable) projectCount.textContent = "Lagbyggena kunde inte hämtas.";
      else {
        $("#winterBuildProjectFilters", section).hidden = false;
        renderGrid();
        hydrateTeamPower(section);
      }
    }).catch(() => {
      if (!section.isConnected) return;
      count.textContent = "Kunde inte hämta anmälningar. Ladda om för att försöka igen.";
      projectCount.textContent = "Visas när anmälningarna har kunnat kontrolleras.";
    });
  }

  function mount() {
    if (!isBuildsRoute()) return false;
    const host = $("#teamBuildsMount");
    if (!host) return false;

    $("#ecl27TeamBuilds")?.remove();
    $("#ecl27TeamBuildsV2")?.remove();
    injectStyles();

    const section = document.createElement("section");
    section.id = "ecl27TeamBuildsV2";
    section.className = "ecl27v2";
    section.dataset.build = DATA.build;
    host.append(section);

    renderListSection(section, requestedTeamSlug());

    return true;
  }

  let retryGeneration = 0;
  function scheduleMount() {
    const generation = ++retryGeneration;
    [0,80,220,500,1000,1800,3000].forEach((delay) => {
      window.setTimeout(() => {
        if (generation !== retryGeneration) return;
        if (mount()) retryGeneration++;
      },delay);
    });
  }

  window.SEH_ECL27_PLAYER_ALIASES = DATA.aliases;
  window.addEventListener("hashchange",scheduleMount);
  window.addEventListener("load",scheduleMount);
  window.addEventListener("pageshow",scheduleMount);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded",scheduleMount,{once:true});
  } else {
    scheduleMount();
  }
  void loadCurrentBuildState().catch(error => console.warn("[ECL27] kunde inte stämma av Winter-trupper",error));
  return async () => {
    if (buildsUnavailable) return [];
    const { swedishTeams, teams } = await loadCurrentBuildState();
    return unregisteredBuilds(teams, swedishTeams).map(team => ({
      name: team.name,
      teamId: teamId(team.name),
      logoName: logoUrl(team) || team.logoName || "",
      division: team.division || "",
      href: teamBuildUrl(team.name),
      playersNow: team.playersNow
    }));
  };
  }

  window.SEH_ECL27_BUILD_ROSTER_READY = startEcl27Renderer();
})();
