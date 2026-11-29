/* ACS public tournament schedule — public table with inline organizer scheduling. */
(() => {
  const $ = (selector) => document.querySelector(selector);
  const tournamentId = document.documentElement.dataset.acsTournamentId || "9a865495-77c1-439f-a468-0ad8d52634b7";
  const panel = $("#tournamentPublicSchedulePanel");
  const host = $("#tournamentPublicSchedule");
  if (!panel || !host) return;

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const ordinal = (value) => {
    const number = Number(String(value || "").replace("place_", ""));
    return Number.isFinite(number) && number > 0 ? number + "º" : String(value || "");
  };
  const statusText = (status) => ({
    ready: "Pronta", completed: "Concluída", pending: "Aguardando equipes",
    live: "Em andamento", bye: "Avanço automático", cancelled: "Cancelada"
  })[status] || "Aguardando";

  let requestVersion = 0;
  let editingMatchId = null;
  let tableData = null;
  let saving = false;

  function canManageSchedule() {
    return typeof isAdmin !== "undefined" && !!isAdmin &&
      typeof currentUser !== "undefined" && !!currentUser &&
      typeof supabaseClient !== "undefined" && !!supabaseClient;
  }

  function teamName(teamId, teams) {
    return teamId ? (teams.get(teamId)?.name || "Equipe inscrita") : "";
  }

  function nodeTitle(node, row, allMatchNodes) {
    if (node?.label && String(node.label).trim()) return String(node.label).trim();
    const index = allMatchNodes.findIndex((item) => item.id === node?.id) + 1;
    const number = row?.match_number || index || 1;
    return "Jogo " + String(number).padStart(2, "0");
  }

  function findEntry(id, entries) {
    return entries.find((entry) => entry.keys.includes(id)) || null;
  }

  function rawDependencies(schedule) {
    if (Array.isArray(schedule?.afterMatchIds)) return schedule.afterMatchIds.filter(Boolean);
    return schedule?.afterMatchId ? [schedule.afterMatchId] : [];
  }

  function normalizedDependencies(schedule, entries) {
    return [...new Set(rawDependencies(schedule).map((id) => findEntry(id, entries)?.id || id))];
  }

  function buildEntries(board, rows) {
    const nodes = Array.isArray(board?.nodes) ? board.nodes : [];
    const matchNodes = nodes.filter((node) => node.type !== "group");
    const rowsById = new Map(rows.map((row) => [row.id, row]));
    rows.forEach((row) => {
      if (row.config?.board_node_id) rowsById.set(row.config.board_node_id, row);
    });
    const entries = [];

    nodes.filter((node) => node.type === "group").forEach((group) => {
      (group.fixtures || []).slice().sort((a, b) => Number(a.round || 1) - Number(b.round || 1))
        .forEach((fixture, index) => {
        const id = fixture.bracketId || fixture.id;
        if (!id) return;
        entries.push({
          id,
          keys: [...new Set([id, fixture.id, fixture.bracketId].filter(Boolean))],
          label: (group.name || "Grupo") + " · Rodada " + Number(fixture.round || 1) + " · Jogo " + (index + 1),
          item: fixture,
          kind: "group"
        });
      });
    });

    matchNodes.forEach((node) => {
      const row = rowsById.get(node.bracketId || node.id) || rows.find((item) => item.config?.board_node_id === node.id) || null;
      const id = node.id;
      entries.push({
        id,
        keys: [...new Set([id, node.bracketId].filter(Boolean))],
        label: nodeTitle(node, row, matchNodes),
        item: node,
        kind: "bracket"
      });
    });
    return { entries: entries.filter((entry) => entry.id), rowsById, matchNodes };
  }

  function graphHasCycle(targetId, proposedDependencies, entries) {
    const visiting = new Set();
    const visited = new Set();

    function visit(rawId) {
      const entry = findEntry(rawId, entries);
      if (!entry) return false;
      if (visiting.has(entry.id)) return true;
      if (visited.has(entry.id)) return false;
      visiting.add(entry.id);
      const dependencies = entry.id === targetId
        ? proposedDependencies
        : rawDependencies(entry.item.schedule);
      for (const dependencyId of dependencies) {
        if (visit(dependencyId)) return true;
      }
      visiting.delete(entry.id);
      visited.add(entry.id);
      return false;
    }

    return entries.some((entry) => visit(entry.id));
  }

  function currentTimeZone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
    } catch {
      return "America/Sao_Paulo";
    }
  }

  function dateTimeLocalValue(value, timeZone) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const zone = timeZone || currentTimeZone();
    try {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
        timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).formatToParts(date).map((part) => [part.type, part.value]));
      return parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute;
    } catch {
      return "";
    }
  }

  function dateTimeLocalToISO(value, timeZone) {
    if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
      throw new Error("Informe uma data e um horário válidos.");
    }
    const [datePart, timePart] = value.split("T");
    const [year, month, day] = datePart.split("-").map(Number);
    const [hour, minute] = timePart.split(":").map(Number);
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
    const zone = timeZone || currentTimeZone();
    const offsetAt = (instant) => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
        timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
      }).formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
      return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
        Number(parts.hour), Number(parts.minute), Number(parts.second)) - instant;
    };
    const first = utcGuess - offsetAt(utcGuess);
    const corrected = utcGuess - offsetAt(first);
    const result = new Date(corrected);
    if (Number.isNaN(result.getTime())) throw new Error("Não foi possível interpretar a data escolhida.");
    return result.toISOString();
  }

  function formatSchedule(schedule, entries) {
    if (schedule?.mode === "fixed") {
      if (!schedule.startsAt) return "Data e horário a definir";
      const date = new Date(schedule.startsAt);
      if (Number.isNaN(date.getTime())) return "Data e horário inválidos";
      const zone = schedule.timeZone || "America/Sao_Paulo";
      try {
        return date.toLocaleString("pt-BR", {
          day: "2-digit", month: "2-digit", year: "numeric",
          hour: "2-digit", minute: "2-digit", hourCycle: "h23",
          timeZone: zone, timeZoneName: "short"
        });
      } catch {
        return date.toLocaleString("pt-BR");
      }
    }
    if (schedule?.mode === "after") {
      const dependencies = normalizedDependencies(schedule, entries);
      if (!dependencies.length) return "Aguardando escolha das partidas";
      const labels = dependencies.map((id) => findEntry(id, entries)?.label || "Partida não encontrada");
      return "Após o término de " + labels.join(" e ");
    }
    return "A definir";
  }

  function dependencyOptions(entry, entries, selectedId) {
    const options = entries
      .filter((candidate) => candidate.id !== entry.id &&
        !graphHasCycle(entry.id, [candidate.id], entries))
      .map((candidate) =>
        '<option value="' + escapeHtml(candidate.id) + '" ' +
        (selectedId === candidate.id ? "selected" : "") + ">" +
        escapeHtml(candidate.label) + "</option>"
      ).join("");
    const found = selectedId && findEntry(selectedId, entries);
    const missing = selectedId && !found
      ? '<option value="' + escapeHtml(selectedId) + '" selected>Partida selecionada não encontrada</option>'
      : "";
    return '<option value="">Selecione uma partida...</option>' + missing + options;
  }

  function editorMarkup(entry, entries) {
    const schedule = entry.item.schedule || { mode: "none" };
    const mode = ["fixed", "after"].includes(schedule.mode) ? schedule.mode : "none";
    const selected = normalizedDependencies(schedule, entries);
    const count = selected.length > 1 ? 2 : 1;
    const zone = schedule.timeZone || currentTimeZone();
    const fixedDate = dateTimeLocalValue(schedule.startsAt, zone);
    const lane = ["upper", "lower", "final"].includes(entry.item.bracketLane)
      ? entry.item.bracketLane : "auto";
    const laneEditor = entry.kind === "bracket"
      ? '<label><span>FAIXA DO CHAVEAMENTO</span><select data-bracket-lane>' +
        '<option value="auto" ' + (lane === "auto" ? "selected" : "") + '>Automático pelas conexões</option>' +
        '<option value="upper" ' + (lane === "upper" ? "selected" : "") + '>Upper Bracket</option>' +
        '<option value="lower" ' + (lane === "lower" ? "selected" : "") + '>Lower Bracket</option>' +
        '<option value="final" ' + (lane === "final" ? "selected" : "") + '>Final</option>' +
        '</select></label>' : "";
    return '<form class="acs-schedule-editor" data-schedule-editor data-match-id="' + escapeHtml(entry.id) + '">' +
      laneEditor +
      '<label><span>COMO DEFINIR O HORÁRIO</span><select data-editor-mode>' +
        '<option value="none" ' + (mode === "none" ? "selected" : "") + '>Ainda não definido</option>' +
        '<option value="fixed" ' + (mode === "fixed" ? "selected" : "") + '>Data e horário fixos</option>' +
        '<option value="after" ' + (mode === "after" ? "selected" : "") + '>Depender de partida(s)</option>' +
      '</select></label>' +
      '<div class="acs-schedule-mode-section" data-mode-section="fixed" ' + (mode === "fixed" ? "" : "hidden") + '>' +
        '<label><span>DATA E HORÁRIO</span><input type="datetime-local" data-fixed-datetime value="' + escapeHtml(fixedDate) + '" ' + (mode === "fixed" ? "required" : "") + '></label>' +
      '</div>' +
      '<div class="acs-schedule-mode-section" data-mode-section="after" ' + (mode === "after" ? "" : "hidden") + '>' +
        '<label><span>QUANTAS PARTIDAS PRECISAM TERMINAR?</span><select data-dependency-count>' +
          '<option value="1" ' + (count === 1 ? "selected" : "") + '>Uma partida</option>' +
          '<option value="2" ' + (count === 2 ? "selected" : "") + '>Duas partidas</option>' +
        '</select></label>' +
        '<label><span>PARTIDA 1</span><select data-dependency-index="0">' + dependencyOptions(entry, entries, selected[0] || "") + '</select></label>' +
        '<label data-dependency-wrap="2" ' + (count === 2 ? "" : "hidden") + '><span>PARTIDA 2</span><select data-dependency-index="1">' + dependencyOptions(entry, entries, selected[1] || "") + '</select></label>' +
        '<p class="acs-schedule-editor-note">O confronto será liberado somente depois que todas as partidas escolhidas terminarem.</p>' +
      '</div>' +
      '<div class="acs-schedule-editor-actions"><button class="btn btn-primary btn-small" type="submit" data-save-schedule ' + (saving ? "disabled" : "") + '>Salvar</button>' +
        '<button class="btn btn-ghost btn-small" type="button" data-cancel-schedule>Cancelar</button></div>' +
    '</form>';
  }

  function targetDescription(edge, nodes, rowsById, stagesById, allMatchNodes) {
    const target = nodes.find((node) => node.id === edge.to || node.bracketId === edge.to);
    if (!target) return "Destino não encontrado";
    if (target.type === "group") return (target.name || "Fase de grupos") + " · classificação";
    const targetRow = rowsById.get(target.bracketId || target.id);
    const stageName = targetRow?.bracket_side === "main" ? "Mata-mata" : (stagesById.get(targetRow?.stage_id) || "Mata-mata");
    const round = targetRow?.round_number ? " · Rodada " + targetRow.round_number : "";
    return stageName + round + " · " + nodeTitle(target, targetRow, allMatchNodes) + " · vaga " + edge.slot;
  }

  function sourceDescription(edge, nodes, rowsById, allMatchNodes) {
    const source = nodes.find((node) => node.id === edge.from || node.bracketId === edge.from);
    if (!source) return "resultado de outra fase";
    if (source.type === "group") return ordinal(edge.result) + " do " + (source.name || "grupo");
    const row = rowsById.get(source.bracketId || source.id);
    const round = row?.round_number ? " da Rodada " + row.round_number : "";
    return (edge.result === "loser" ? "Perdedor" : "Vencedor") + " de " + nodeTitle(source, row, allMatchNodes) + round;
  }

  function renderTable(board, rows, stages, registrations) {
    tableData = { board, rows, stages, registrations };
    const nodes = Array.isArray(board?.nodes) ? board.nodes : [];
    const edges = Array.isArray(board?.edges) ? board.edges : [];
    const collected = buildEntries(board, rows);
    const entries = collected.entries;
    const rowsById = collected.rowsById;
    const matchNodes = collected.matchNodes;
    const nodeByKey = new Map();
    nodes.forEach((node) => {
      if (node.id) nodeByKey.set(node.id, node);
      if (node.bracketId) nodeByKey.set(node.bracketId, node);
    });
    const entryByKey = (id) => findEntry(id, entries);
    const stagesById = new Map(stages.map((stage) => [stage.id, stage.name]));
    const teams = new Map();
    registrations.forEach((registration) => {
      const team = registration.teams;
      if (team?.id) teams.set(team.id, team);
    });
    const teamFromId = (id) => teamName(id, teams);
    const rowForNode = (node) => rowsById.get(node.bracketId || node.id) ||
      rows.find((row) => row.config?.board_node_id === node.id) || null;
    const incomingFor = (nodeId, slot) => edges.find((edge) => edge.to === nodeId && edge.slot === slot) || null;
    const outgoingFor = (nodeId) => edges.filter((edge) => edge.from === nodeId);

    function matchDepth(nodeId, visiting = new Set()) {
      const node = nodeByKey.get(nodeId);
      if (!node || node.type === "group") return -1;
      if (depthCache.has(node.id)) return depthCache.get(node.id);
      if (visiting.has(node.id)) return 0;
      const nextVisiting = new Set(visiting);
      nextVisiting.add(node.id);
      const predecessors = edges.filter((edge) => edge.to === node.id)
        .map((edge) => nodeByKey.get(edge.from))
        .filter((source) => source && source.type !== "group");
      const depth = predecessors.length
        ? Math.max(...predecessors.map((source) => matchDepth(source.id, nextVisiting) + 1))
        : 0;
      depthCache.set(node.id, depth);
      return depth;
    }
    const depthCache = new Map();
    const depths = new Map(matchNodes.map((node) => [node.id, matchDepth(node.id)]));
    const maxDepth = Math.max(0, ...depths.values());

    const laneById = new Map();
    const sortedNodes = matchNodes.slice().sort((a, b) =>
      (depths.get(a.id) || 0) - (depths.get(b.id) || 0));
    sortedNodes.forEach((node) => {
      const manual = node.bracketLane;
      if (["upper", "lower", "final"].includes(manual)) {
        laneById.set(node.id, manual);
        return;
      }
      const incoming = edges.filter((edge) => edge.to === node.id);
      if (/^(grand\s*final|grande final|final)$/i.test(String(node.label || "").trim())) {
        laneById.set(node.id, "final");
        return;
      }
      const hasLoser = incoming.some((edge) => edge.result === "loser");
      if (hasLoser) {
        laneById.set(node.id, "lower");
        return;
      }
      const feederLanes = incoming
        .map((edge) => nodeByKey.get(edge.from))
        .filter((source) => source && source.type !== "group")
        .map((source) => laneById.get(source.id) || "upper");
      const distinctLanes = [...new Set(feederLanes)];
      if (distinctLanes.includes("upper") && distinctLanes.includes("lower")) {
        laneById.set(node.id, "final");
      } else if (distinctLanes.includes("lower") || /lower/i.test(String(node.label || ""))) {
        laneById.set(node.id, "lower");
      } else if (/grand\s*final|grande final/i.test(String(node.label || ""))) {
        laneById.set(node.id, "final");
      } else {
        laneById.set(node.id, "upper");
      }
    });

    function dayKeyFromInstant(instant, zone) {
      const date = new Date(instant);
      if (Number.isNaN(date.getTime())) return null;
      try {
        const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
          timeZone: zone || "America/Sao_Paulo",
          year: "numeric", month: "2-digit", day: "2-digit"
        }).formatToParts(date).map((part) => [part.type, part.value]));
        return parts.year + "-" + parts.month + "-" + parts.day;
      } catch {
        return null;
      }
    }

    const dayCache = new Map();
    function resolvedDay(entryId, visiting = new Set()) {
      const entry = entryByKey(entryId);
      if (!entry) return null;
      if (dayCache.has(entry.id)) return dayCache.get(entry.id);
      if (visiting.has(entry.id)) return null;
      const nextVisiting = new Set(visiting);
      nextVisiting.add(entry.id);
      const schedule = entry.item.schedule || {};
      let result = null;
      if (schedule.mode === "fixed" && schedule.startsAt) {
        result = dayKeyFromInstant(schedule.startsAt, schedule.timeZone || "America/Sao_Paulo");
      } else if (schedule.mode === "after") {
        const dependencies = rawDependencies(schedule);
        if (dependencies.length) {
          const days = dependencies.map((id) => resolvedDay(id, nextVisiting));
          if (days.every(Boolean)) result = days.sort().at(-1) || null;
        }
      }
      dayCache.set(entry.id, result);
      return result;
    }

    function formatDayLabel(dayKey) {
      if (!dayKey) return "DATA A DEFINIR";
      const date = new Date(dayKey + "T12:00:00.000Z");
      const weekday = new Intl.DateTimeFormat("pt-BR", {
        weekday: "long", timeZone: "UTC"
      }).format(date);
      const dateText = new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit", month: "long", year: "numeric", timeZone: "UTC"
      }).format(date);
      return weekday.toUpperCase() + " · " + dateText.toUpperCase();
    }

    function timeLabel(schedule) {
      if (schedule?.mode === "fixed" && schedule.startsAt) {
        const date = new Date(schedule.startsAt);
        if (Number.isNaN(date.getTime())) return "HORÁRIO INVÁLIDO";
        try {
          return date.toLocaleTimeString("pt-BR", {
            hour: "2-digit", minute: "2-digit", hourCycle: "h23",
            timeZone: schedule.timeZone || "America/Sao_Paulo",
            timeZoneName: "short"
          });
        } catch {
          return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
        }
      }
      if (schedule?.mode === "after") return "APÓS OUTRA PARTIDA";
      return "HORÁRIO A DEFINIR";
    }

    function slotText(node, row, slot) {
      const teamId = slot === "A" ? row?.team_a_id : row?.team_b_id;
      if (teamId) return teamFromId(teamId) || "Equipe classificada";
      const edge = incomingFor(node.id, slot);
      if (edge) {
        const source = nodeByKey.get(edge.from);
        if (source?.type === "group") return ordinal(edge.result) + " do " + (source.name || "grupo");
        const sourceRow = source ? rowForNode(source) : null;
        const sourceName = source ? nodeTitle(source, sourceRow, matchNodes) : "partida anterior";
        return (edge.result === "loser" ? "Perdedor de " : "Vencedor de ") + sourceName;
      }
      const savedTeamId = node.slots?.[slot];
      return savedTeamId ? (teamFromId(savedTeamId) || "Equipe definida") : "A definir";
    }

    function groupCardMarkup(group) {
      const outgoing = edges.filter((edge) => edge.from === group.id && /^place_[1-8]$/.test(edge.result || ""))
        .sort((a, b) => Number(a.result.slice(6)) - Number(b.result.slice(6)));
      const teamsHtml = (group.teamIds || []).map((id) => {
        const team = teams.get(id);
        const name = team?.name || "Equipe inscrita";
        return '<span class="acs-group-team-chip">' + escapeHtml(name) + '</span>';
      }).join("");
      const fixtures = (group.fixtures || []).slice()
        .sort((a, b) => Number(a.round || 1) - Number(b.round || 1));
      const fixturesHtml = fixtures.map((fixture, index) => {
        const entry = entryByKey(fixture.bracketId || fixture.id);
        const row = rowsById.get(fixture.bracketId || fixture.id) || null;
        const teamA = teamFromId(row?.team_a_id || fixture.teamA) || "A definir";
        const teamB = teamFromId(row?.team_b_id || fixture.teamB) || "A definir";
        return '<div class="acs-group-fixture-card">' +
          '<div><small>R' + Number(fixture.round || 1) + ' · J' + (index + 1) + '</small>' +
          '<b>' + escapeHtml(teamA) + ' <i>×</i> ' + escapeHtml(teamB) + '</b></div>' +
          (entry ? scheduleControlMarkup(entry, entries, true) : "") +
          '</div>';
      }).join("");
      const qualifyHtml = outgoing.length
        ? '<div class="acs-group-qualifiers"><small>CLASSIFICAÇÃO →</small>' +
          outgoing.map((edge) =>
            '<span data-group-output="' + escapeHtml(group.id + ":" + edge.result) + '">' +
            escapeHtml(ordinal(edge.result)) + '</span>'
          ).join("") + '</div>'
        : '<small class="acs-group-no-qualifiers">Classificação ainda não conectada ao mata-mata.</small>';
      return '<article class="acs-group-card" data-group-card="' + escapeHtml(group.id) + '">' +
        '<div class="acs-group-card-head"><div><small>FASE DE GRUPOS</small><h4>' +
        escapeHtml(group.name || "Grupo") + '</h4></div><span>' + (group.teamIds || []).length + ' TIMES</span></div>' +
        '<p class="acs-group-format">Todos contra todos · a classificação define os confrontos seguintes</p>' +
        '<div class="acs-group-team-list">' + (teamsHtml || '<small>Equipes ainda não distribuídas.</small>') + '</div>' +
        '<details class="acs-group-fixtures" ' +
          (fixtures.some((fixture) => entryByKey(fixture.bracketId || fixture.id)?.id === editingMatchId) ? "open" : "") +
          '><summary>Ver jogos da fase de grupos (' + fixtures.length + ')</summary>' +
        '<div class="acs-group-fixture-list">' + (fixturesHtml || '<small>Sem jogos cadastrados.</small>') + '</div></details>' +
        qualifyHtml + '</article>';
    }

    function scheduleControlMarkup(entry, allEntries, compact = false) {
      const editable = canManageSchedule();
      const editButton = editable
        ? '<button type="button" class="acs-schedule-edit" data-edit-schedule="' + escapeHtml(entry.id) + '">' +
          (entry.item.schedule?.mode && entry.item.schedule.mode !== "none" || entry.item.bracketLane
            ? "Editar" : "Definir") + '</button>'
        : "";
      const editor = editable && editingMatchId === entry.id ? editorMarkup(entry, allEntries) : "";
      return '<div class="acs-schedule-control' + (compact ? " compact" : "") + '">' +
        '<div class="acs-schedule-display"><span>' + escapeHtml(formatSchedule(entry.item.schedule, allEntries)) +
        '</span>' + editButton + '</div>' + editor + '</div>';
    }

    function matchCardMarkup(node, row, entry) {
      const lane = laneById.get(node.id) || "upper";
      const laneLabel = lane === "upper" ? "UPPER BRACKET" : lane === "lower" ? "LOWER BRACKET" : "FINAL";
      const roundLabel = row?.round_number ? "RODADA " + row.round_number : "MATA-MATA";
      const time = timeLabel(node.schedule);
      const teamA = slotText(node, row, "A");
      const teamB = slotText(node, row, "B");
      const winner = row?.winner_team_id ? teamFromId(row.winner_team_id) : null;
      const status = row?.status === "completed" ? "CONCLUÍDA" :
        row?.status === "live" ? "EM ANDAMENTO" :
        row?.status === "ready" ? "PRONTA" : "AGUARDANDO";
      const routes = outgoingFor(node.id)
        .filter((edge) => edge.result === "winner" || edge.result === "loser")
        .map((edge) =>
          '<span class="acs-route-chip ' + (edge.result === "winner" ? "win" : "lose") +
          '" data-match-output="' + escapeHtml(node.id + ":" + edge.result) + '">' +
          (edge.result === "winner" ? "VENCE →" : "PERDE ↓") + '</span>'
        ).join("");
      const depth = (depths.get(node.id) || 0) + 1;
      return '<article class="acs-match-card lane-' + lane + '" data-match-card="' + escapeHtml(node.id) +
        '" style="grid-column:' + depth + '">' +
        '<header class="acs-match-card-head"><div><span>' + laneLabel + '</span><small>' + roundLabel + '</small></div>' +
        '<b>' + escapeHtml(time) + '</b></header>' +
        '<div class="acs-match-name">' + escapeHtml(nodeTitle(node, row, matchNodes)) + '</div>' +
        '<div class="acs-match-team ' + (winner && winner === teamA ? "winner" : "") +
        '" data-match-input="' + escapeHtml(node.id + ":A") + '"><span class="acs-match-input-dot"></span>' +
        '<span class="acs-match-slot">A</span><b>' + escapeHtml(teamA) + '</b></div>' +
        '<div class="acs-match-team ' + (winner && winner === teamB ? "winner" : "") +
        '" data-match-input="' + escapeHtml(node.id + ":B") + '"><span class="acs-match-input-dot"></span>' +
        '<span class="acs-match-slot">B</span><b>' + escapeHtml(teamB) + '</b></div>' +
        (winner ? '<div class="acs-match-winner">Vencedor: ' + escapeHtml(winner) + '</div>' : "") +
        '<div class="acs-match-card-bottom"><span class="acs-match-status">' + status + '</span>' +
        scheduleControlMarkup(entry, entries) + '</div>' +
        (routes ? '<div class="acs-match-routes">' + routes + '</div>' : "") +
        '</article>';
    }

    const groupNodes = nodes.filter((node) => node.type === "group");
    const groupsMarkup = groupNodes.length
      ? '<aside class="acs-bracket-groups"><div class="acs-bracket-section-title"><span>01</span><div><b>FASE DE GRUPOS</b><small>Todos contra todos</small></div></div>' +
        groupNodes.map(groupCardMarkup).join("") + '</aside>'
      : "";

    const matchesByDay = new Map();
    const matchViews = matchNodes.map((node) => {
      const entry = entryByKey(node.id);
      return { node, row: rowForNode(node), entry, depth: depths.get(node.id) || 0,
        lane: laneById.get(node.id) || "upper", day: entry ? resolvedDay(entry.id) : null };
    });
    matchViews.forEach((view) => {
      const key = view.day || "unscheduled";
      if (!matchesByDay.has(key)) matchesByDay.set(key, []);
      matchesByDay.get(key).push(view);
    });

    const dayKeys = [...matchesByDay.keys()].sort((a, b) => {
      if (a === "unscheduled") return 1;
      if (b === "unscheduled") return -1;
      return a.localeCompare(b);
    });
    const laneOrder = ["upper", "lower", "final"];
    const dayRows = dayKeys.map((dayKey, dayIndex) => {
      const dayMatches = matchesByDay.get(dayKey) || [];
      const lanes = laneOrder.map((lane) => {
        const laneMatches = dayMatches.filter((view) => view.lane === lane)
          .sort((a, b) => a.depth - b.depth || a.node.id.localeCompare(b.node.id));
        if (!laneMatches.length) return "";
        const laneLabel = lane === "upper" ? "UPPER BRACKET" :
          lane === "lower" ? "LOWER BRACKET" : "GRANDE FINAL";
        const cards = laneMatches.map((view) =>
          matchCardMarkup(view.node, view.row, view.entry)
        ).join("");
        return '<section class="acs-day-lane lane-' + lane + '">' +
          '<div class="acs-day-lane-label">' + laneLabel + '</div>' +
          '<div class="acs-day-lane-grid" style="--depth-count:' + (maxDepth + 1) + '">' + cards + '</div>' +
          '</section>';
      }).join("");
      return '<section class="acs-day-band" data-day-row="' + dayIndex + '">' +
        '<div class="acs-day-label"><span>DIA</span><b>' + escapeHtml(formatDayLabel(dayKey === "unscheduled" ? null : dayKey)) +
          '</b>' + (dayKey === "unscheduled" ? '<small>Partidas sem data definida</small>' : "") + '</div>' +
        '<div class="acs-day-lanes">' + lanes + '</div></section>';
    }).join("");

    const depthLabels = "";
    host.innerHTML = '<div class="acs-bracket-legend">' +
      '<span class="upper">UPPER BRACKET</span><span class="lower">LOWER BRACKET</span>' +
      '<span class="final">FINAL</span><small>Os caminhos seguem da esquerda para a direita. Cada linha reúne as partidas do mesmo dia.</small></div>' +
      '<div class="acs-bracket-scroll"><div class="acs-bracket-canvas">' +
      '<svg class="acs-bracket-wires" aria-hidden="true"></svg>' +
      groupsMarkup +
      '<main class="acs-bracket-timeline">' +
        '<div class="acs-bracket-timeline-head"><b>CAMINHO DO CHAVEAMENTO</b><small>Da esquerda para a direita · final no extremo direito</small></div>' +
        (dayRows || '<div class="acs-bracket-empty">Ainda não há partidas no chaveamento.</div>') +
      '</main></div></div>' +
      '<p class="acs-public-table-footnote">Os jogos de um mesmo dia ficam agrupados na mesma linha; horários diferentes não criam novas linhas. As setas mostram o avanço de vencedores e a queda de perdedores entre as chaves.</p>';

    requestAnimationFrame(drawBracketWires);
  }

  function drawBracketWires() {
    const canvas = host.querySelector(".acs-bracket-canvas");
    const svg = canvas?.querySelector(".acs-bracket-wires");
    if (!canvas || !svg) return;
    const width = Math.max(canvas.scrollWidth, canvas.clientWidth);
    const height = Math.max(canvas.scrollHeight, canvas.clientHeight);
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    const base = canvas.getBoundingClientRect();
    const selector = (attribute, value) =>
      [...canvas.querySelectorAll("[" + attribute + "]")].find((el) => el.getAttribute(attribute) === value);
    const center = (element, side) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        x: (side === "left" ? rect.left : rect.right) - base.left,
        y: rect.top + rect.height / 2 - base.top
      };
    };
    const paths = [];
    const labels = [];
    const edges = tableData?.board?.edges || [];
    edges.forEach((edge) => {
      const sourceNode = (tableData.board.nodes || []).find((node) => node.id === edge.from || node.bracketId === edge.from);
      const targetNode = (tableData.board.nodes || []).find((node) => node.id === edge.to || node.bracketId === edge.to);
      if (!sourceNode || !targetNode || targetNode.type === "group") return;
      const target = selector("data-match-input", targetNode.id + ":" + edge.slot);
      const source = sourceNode.type === "group"
        ? selector("data-group-output", sourceNode.id + ":" + edge.result)
        : selector("data-match-output", sourceNode.id + ":" + edge.result);
      const a = center(source, "right");
      const b = center(target, "left");
      if (!a || !b) return;
      const curve = Math.max(34, Math.min(120, (b.x - a.x) * .45));
      const d = "M " + a.x + " " + a.y + " C " + (a.x + curve) + " " + a.y +
        ", " + (b.x - curve) + " " + b.y + ", " + b.x + " " + b.y;
      const kind = edge.result === "loser" ? "lower" : "upper";
      paths.push('<path class="acs-flow-wire ' + kind + '" d="' + d + '" marker-end="url(#acsFlowArrow)"/>');
      const label = edge.result === "winner" ? "V" : edge.result === "loser" ? "D" : ordinal(edge.result);
      labels.push('<text class="acs-flow-wire-label ' + kind + '" x="' + ((a.x + b.x) / 2) +
        '" y="' + ((a.y + b.y) / 2 - 5) + '">' + escapeHtml(label) + '</text>');
    });
    svg.innerHTML = '<defs><marker id="acsFlowArrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">' +
      '<path d="M0,0 L0,6 L7,3 z"/></marker></defs>' + paths.join("") + labels.join("");
  }

  function rerender() {
    if (!tableData) return;
    renderTable(tableData.board, tableData.rows, tableData.stages, tableData.registrations);
    updateEditorVisibility(host.querySelector("[data-schedule-editor]"));
  }

  function updateEditorVisibility(form) {
    if (!form) return;
    const mode = form.querySelector("[data-editor-mode]")?.value || "none";
    const count = Number(form.querySelector("[data-dependency-count]")?.value || 1);
    form.querySelectorAll("[data-mode-section]").forEach((section) => {
      section.hidden = section.dataset.modeSection !== mode;
    });
    const secondWrap = form.querySelector('[data-dependency-wrap="2"]');
    if (secondWrap) secondWrap.hidden = mode !== "after" || count < 2;
    const selects = [...form.querySelectorAll("[data-dependency-index]")];
    const first = selects[0]?.value || "";
    const second = selects[1]?.value || "";
    selects.forEach((select, index) => {
      [...select.options].forEach((option) => {
        if (!option.value) return;
        const other = index === 0 ? second : first;
        option.disabled = !!other && option.value === other;
      });
    });
    const datetime = form.querySelector("[data-fixed-datetime]");
    if (datetime) datetime.required = mode === "fixed";
  }

  async function saveScheduleForm(form) {
    if (saving) return;
    if (!canManageSchedule()) {
      alert("Somente administradores podem alterar a programação.");
      return;
    }
    const matchId = form.dataset.matchId;
    const mode = form.querySelector("[data-editor-mode]")?.value || "none";
    const saveButton = form.querySelector("[data-save-schedule]");
    saving = true;
    if (saveButton) saveButton.disabled = true;
    try {
      const { data: latestDocument, error: readError } = await supabaseClient
        .from("tournament_board_documents")
        .select("board_json")
        .eq("tournament_id", tournamentId)
        .maybeSingle();
      if (readError) throw readError;

      const latestBoard = latestDocument?.board_json || tableData?.board || { nodes: [], edges: [] };
      const latestEntries = buildEntries(latestBoard, tableData?.rows || []).entries;
      const target = findEntry(matchId, latestEntries);
      if (!target) throw new Error("Esta partida não existe mais. Atualize a tabela.");

      let schedule = { mode: "none" };
      if (mode === "fixed") {
        const input = form.querySelector("[data-fixed-datetime]");
        if (!input?.value) throw new Error("Informe a data e o horário da partida.");
        const timeZone = currentTimeZone();
        schedule = {
          mode: "fixed",
          startsAt: dateTimeLocalToISO(input.value, timeZone),
          timeZone
        };
      } else if (mode === "after") {
        const count = Number(form.querySelector("[data-dependency-count]")?.value || 1);
        const selected = [0, 1].slice(0, count).map((index) =>
          form.querySelector('[data-dependency-index="' + index + '"]')?.value || ""
        );
        if (selected.some((id) => !id)) throw new Error("Selecione " +
          (count === 2 ? "as duas partidas" : "a partida") + " que definirão o horário.");
        if (new Set(selected).size !== selected.length) {
          throw new Error("Escolha partidas diferentes nos dois campos.");
        }
        for (const id of selected) {
          const dependency = findEntry(id, latestEntries);
          if (!dependency) throw new Error("Uma das partidas selecionadas não existe mais. Atualize a tabela.");
          if (dependency.id === target.id) throw new Error("Uma partida não pode depender dela mesma.");
        }
        if (graphHasCycle(target.id, selected, latestEntries)) {
          throw new Error("Essa combinação criaria uma dependência circular entre partidas.");
        }
        schedule = { mode: "after", afterMatchIds: selected };
      }

      target.item.schedule = schedule;
      if (target.kind === "bracket") {
        const lane = form.querySelector("[data-bracket-lane]")?.value || "auto";
        if (["upper", "lower", "final"].includes(lane)) target.item.bracketLane = lane;
        else delete target.item.bracketLane;
      }
      const { error: saveError } = await supabaseClient
        .from("tournament_board_documents")
        .upsert({
          tournament_id: tournamentId,
          board_json: latestBoard,
          updated_by: currentUser.id,
          updated_at: new Date().toISOString()
        }, { onConflict: "tournament_id" });
      if (saveError) throw saveError;

      editingMatchId = null;
      tableData.board = latestBoard;
      renderTable(tableData.board, tableData.rows, tableData.stages, tableData.registrations);
      const stamp = $("#tournamentPublicScheduleUpdated");
      if (stamp) stamp.textContent = "Atualizado em " + new Date().toLocaleString("pt-BR");
      window.dispatchEvent(new Event("acs:tournament-board-updated"));
    } catch (error) {
      alert("Não foi possível salvar a programação: " + (error?.message || "erro inesperado"));
    } finally {
      saving = false;
      const currentButton = host.querySelector("[data-save-schedule]");
      if (currentButton) currentButton.disabled = false;
    }
  }

  async function refresh() {
    const version = ++requestVersion;
    if (typeof supabaseClient === "undefined" || !supabaseClient) {
      host.innerHTML = '<div class="market-empty">Não foi possível conectar ao campeonato.</div>';
      return;
    }
    host.innerHTML = '<div class="market-empty">Carregando tabela de jogos...</div>';
    try {
      const [documentResult, nodesResult, stagesResult, registrationsResult] = await Promise.all([
        supabaseClient.from("tournament_board_documents").select("board_json,updated_at")
          .eq("tournament_id", tournamentId).maybeSingle(),
        supabaseClient.from("tournament_bracket_nodes").select("*").eq("tournament_id", tournamentId),
        supabaseClient.from("tournament_stages").select("id,name,stage_order")
          .eq("tournament_id", tournamentId).order("stage_order"),
        supabaseClient.from("tournament_registrations").select("team_id,teams(id,name,tag,logo_url)")
          .eq("tournament_id", tournamentId).eq("status", "approved")
      ]);
      if (version !== requestVersion) return;
      const failed = [documentResult, nodesResult, stagesResult, registrationsResult]
        .find((result) => result.error);
      if (failed) throw failed.error;
      const board = documentResult.data?.board_json || { nodes: [], edges: [] };
      const nodes = Array.isArray(board.nodes) ? board.nodes : [];
      if (!nodes.length) {
        panel.hidden = true;
        $(".tournament-bracket-panel")?.classList.remove("acs-public-table-replaced");
        tableData = null;
        return;
      }
      panel.hidden = false;
      $(".tournament-bracket-panel")?.classList.add("acs-public-table-replaced");
      editingMatchId = null;
      renderTable(board, nodesResult.data || [], stagesResult.data || [], registrationsResult.data || []);
      const updated = documentResult.data?.updated_at
        ? new Date(documentResult.data.updated_at).toLocaleString("pt-BR")
        : "sem horário registrado";
      const stamp = $("#tournamentPublicScheduleUpdated");
      if (stamp) stamp.textContent = "Atualizado em " + updated;
    } catch (error) {
      if (version !== requestVersion) return;
      host.innerHTML = '<div class="market-empty">Falha ao carregar a tabela: ' +
        escapeHtml(error?.message || "erro inesperado") + '</div>';
    }
  }

  host.addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-edit-schedule]");
    if (editButton) {
      editingMatchId = editButton.dataset.editSchedule;
      rerender();
      return;
    }
    const cancelButton = event.target.closest("[data-cancel-schedule]");
    if (cancelButton) {
      editingMatchId = null;
      rerender();
    }
  });

  host.addEventListener("change", (event) => {
    const form = event.target.closest("[data-schedule-editor]");
    if (!form) return;
    if (event.target.matches("[data-editor-mode], [data-dependency-count], [data-dependency-index]")) {
      updateEditorVisibility(form);
    }
  });

  host.addEventListener("submit", (event) => {
    const form = event.target.closest("[data-schedule-editor]");
    if (!form) return;
    event.preventDefault();
    saveScheduleForm(form);
  });

  window.addEventListener("resize", () => window.requestAnimationFrame(drawBracketWires));
  host.addEventListener("scroll", () => window.requestAnimationFrame(drawBracketWires), true);
  $("#refreshTournamentPublicSchedule")?.addEventListener("click", refresh);
  $("#refreshTournaments")?.addEventListener("click", () => window.setTimeout(refresh, 350));
  window.addEventListener("acs:tournament-board-updated", refresh);
  window.addEventListener("acs:auth-state-changed", refresh);
  refresh();
  window.ACS_PUBLIC_TOURNAMENT_TABLE = { refresh };
})();
