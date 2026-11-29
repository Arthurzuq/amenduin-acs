/* ACS public tournament bracket — compact, horizontal, no date rows. */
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
  const statusLabel = (status) => ({
    ready: "PRONTA", completed: "CONCLUÍDA", pending: "AGUARDANDO",
    live: "EM ANDAMENTO", bye: "AVANÇO AUTOMÁTICO", cancelled: "CANCELADA"
  })[status] || "AGUARDANDO";
  const laneLabel = (lane) => ({
    upper: "UPPER BRACKET", lower: "LOWER BRACKET", final: "FINAL"
  })[lane] || "FAIXA A DEFINIR";

  let requestVersion = 0;
  let boardState = null;

  function nodeTitle(node, index) {
    if (node?.label && String(node.label).trim()) return String(node.label).trim();
    return "Partida " + String(index + 1).padStart(2, "0");
  }

  function renderTable(board, rows, registrations) {
    boardState = { board, rows, registrations };
    const nodes = Array.isArray(board?.nodes) ? board.nodes : [];
    const edges = Array.isArray(board?.edges) ? board.edges : [];
    const groups = nodes.filter((node) => node.type === "group");
    const matches = nodes.filter((node) => node.type !== "group");
    const rowsById = new Map(rows.map((row) => [row.id, row]));
    rows.forEach((row) => {
      if (row.config?.board_node_id) rowsById.set(row.config.board_node_id, row);
    });
    const teams = new Map();
    registrations.forEach((registration) => {
      const team = registration.teams;
      if (team?.id) teams.set(team.id, team);
    });
    const teamsFromId = (id) => id ? (teams.get(id)?.name || "Equipe classificada") : "";
    const nodeById = new Map();
    nodes.forEach((node) => {
      nodeById.set(node.id, node);
      if (node.bracketId) nodeById.set(node.bracketId, node);
    });
    const rowForNode = (node) => rowsById.get(node.bracketId || node.id) ||
      rows.find((row) => row.config?.board_node_id === node.id) || null;
    const entryIndex = new Map();
    let matchIndex = 0;
    matches.forEach((node) => {
      entryIndex.set(node.id, matchIndex);
      if (node.bracketId) entryIndex.set(node.bracketId, matchIndex);
      matchIndex++;
    });
    const matchName = (node) => nodeTitle(node, entryIndex.get(node?.id) ?? 0);
    const incoming = (nodeId, slot) => edges.find((edge) => edge.to === nodeId && edge.slot === slot) || null;
    const outgoing = (nodeId, result) => edges.find((edge) => edge.from === nodeId && edge.result === result) || null;

    function sourceName(edge) {
      if (!edge) return "";
      const source = nodeById.get(edge.from);
      if (!source) return "Origem não encontrada";
      if (source.type === "group") return ordinal(edge.result) + " do " + (source.name || "grupo");
      return (edge.result === "loser" ? "Perdedor de " : "Vencedor de ") + matchName(source);
    }

    function slotName(node, row, slot) {
      const teamId = slot === "A" ? row?.team_a_id : row?.team_b_id;
      if (teamId) return teamsFromId(teamId);
      const savedTeam = node.slots?.[slot];
      if (savedTeam) return teamsFromId(savedTeam);
      const edge = incoming(node.id, slot);
      if (edge) {
        const resolved = sourceName(edge);
        const source = nodeById.get(edge.from);
        if (source?.type === "group") {
          const sourceRow = rowForNode(node);
          const resolvedTeamId = slot === "A" ? sourceRow?.team_a_id : sourceRow?.team_b_id;
          if (resolvedTeamId) return teamsFromId(resolvedTeamId);
        }
        return resolved;
      }
      return "A definir";
    }

    function groupMarkup(group) {
      const groupEdges = edges.filter((edge) => edge.from === group.id && /^place_[1-8]$/.test(edge.result || ""))
        .sort((a, b) => Number(a.result.slice(6)) - Number(b.result.slice(6)));
      const teamChips = (group.teamIds || []).map((id) =>
        '<span class="acs-horizontal-group-team">' + escapeHtml(teamsFromId(id)) + '</span>'
      ).join("");
      const outputs = groupEdges.map((edge) =>
        '<span class="acs-horizontal-group-output" data-group-output="' +
        escapeHtml(group.id + ":" + edge.result) + '">' + escapeHtml(ordinal(edge.result)) + '</span>'
      ).join("");
      return '<article class="acs-horizontal-group-card" data-group-card="' + escapeHtml(group.id) + '">' +
        '<header><small>FASE DE GRUPOS</small><b>' + escapeHtml(group.name || "Grupo") + '</b></header>' +
        '<p>Todos contra todos</p><div class="acs-horizontal-group-teams">' +
        (teamChips || '<small>Equipes ainda não definidas</small>') + '</div>' +
        (outputs ? '<div class="acs-horizontal-group-outputs"><small>CLASSIFICADOS</small>' + outputs + '</div>' : "") +
        '</article>';
    }

    function routeMarkup(node) {
      const routes = [
        { result: "winner", label: "VENCE", target: outgoing(node.id, "winner") },
        { result: "loser", label: "PERDE", target: outgoing(node.id, "loser") }
      ].filter((item) => item.target);
      if (!routes.length) return "";
      return '<div class="acs-horizontal-match-routes">' + routes.map((route) => {
        const targetNode = nodeById.get(route.target.to);
        const destination = targetNode ? matchName(targetNode) + " · vaga " + route.target.slot : "destino";
        return '<span class="acs-horizontal-route ' + route.result + '" data-match-output="' +
          escapeHtml(node.id + ":" + route.result) + '">' + route.label + ' → ' +
          escapeHtml(destination) + '</span>';
      }).join("") + '</div>';
    }

    function matchCard(node) {
      const row = rowForNode(node);
      const name = matchName(node);
      const status = statusLabel(row?.status);
      const winner = row?.winner_team_id ? teamsFromId(row.winner_team_id) : null;
      const teamA = slotName(node, row, "A");
      const teamB = slotName(node, row, "B");
      return '<article class="acs-horizontal-match-card" data-match-card="' + escapeHtml(node.id) + '">' +
        '<header><b>' + escapeHtml(name) + '</b><span class="acs-horizontal-match-status ' +
          (row?.status === "completed" ? "done" : row?.status === "live" ? "live" : "") + '">' + status + '</span></header>' +
        '<div class="acs-horizontal-match-slot" data-match-input="' + escapeHtml(node.id + ":A") + '">' +
          '<span>A</span><b>' + escapeHtml(teamA) + '</b>' +
          (winner && row?.winner_team_id === row?.team_a_id ? '<i>VENCEDOR</i>' : "") + '</div>' +
        '<div class="acs-horizontal-match-slot" data-match-input="' + escapeHtml(node.id + ":B") + '">' +
          '<span>B</span><b>' + escapeHtml(teamB) + '</b>' +
          (winner && row?.winner_team_id === row?.team_b_id ? '<i>VENCEDOR</i>' : "") + '</div>' +
        (winner ? '<div class="acs-horizontal-match-result">Vencedor: ' + escapeHtml(winner) + '</div>' : "") +
        routeMarkup(node) +
        '</article>';
    }

    const configured = matches.filter((node) =>
      ["upper", "lower", "final"].includes(node.bracketLane) &&
      (node.bracketLane === "final" || Number.isInteger(Number(node.bracketRound)) && Number(node.bracketRound) > 0)
    );
    const unassigned = matches.filter((node) => !configured.includes(node));
    const upper = configured.filter((node) => node.bracketLane === "upper");
    const lower = configured.filter((node) => node.bracketLane === "lower");
    const finals = configured.filter((node) => node.bracketLane === "final");
    const maxRound = Math.max(1, ...[...upper, ...lower].map((node) => Number(node.bracketRound) || 1));
    const columnCount = maxRound + 1;

    function laneMarkup(lane, label, laneMatches, placeFinal = false) {
      const roundCells = Array.from({ length: maxRound }, (_, index) => {
        const round = index + 1;
        const items = laneMatches.filter((node) => Number(node.bracketRound) === round);
        return '<section class="acs-horizontal-round">' +
          '<header>RODADA ' + round + '</header>' +
          '<div class="acs-horizontal-round-matches">' +
          (items.length ? items.map(matchCard).join("") : '<div class="acs-horizontal-round-empty">—</div>') +
          '</div></section>';
      }).join("");
      const finalCell = placeFinal
        ? '<section class="acs-horizontal-round acs-horizontal-final-round" style="grid-column:' + columnCount + '">' +
          '<header>DECISÃO</header><div class="acs-horizontal-round-matches">' +
          (laneMatches.length ? laneMatches.map(matchCard).join("") : '<div class="acs-horizontal-round-empty">Final não definida</div>') +
          '</div></section>'
        : "";
      return '<section class="acs-horizontal-lane lane-' + lane + '">' +
        '<header class="acs-horizontal-lane-title"><b>' + label + '</b></header>' +
        '<div class="acs-horizontal-lane-grid" style="--round-count:' + columnCount + '">' +
        (placeFinal ? '<div class="acs-horizontal-lane-rounds acs-horizontal-final-grid" style="--round-count:' + columnCount + '">' +
          '<div class="acs-horizontal-final-spacer" style="grid-column:1 / span ' + maxRound + '"></div>' + finalCell +
          '</div>' : roundCells) +
        '</div></section>';
    }

    const groupHtml = groups.length
      ? '<aside class="acs-horizontal-groups"><div class="acs-horizontal-section-title">FASE DE GRUPOS</div>' +
        groups.map(groupMarkup).join("") + '</aside>'
      : '<aside class="acs-horizontal-groups"><div class="acs-horizontal-section-title">FASE DE GRUPOS</div>' +
        '<div class="acs-horizontal-no-groups">Nenhum grupo cadastrado</div></aside>';

    const unassignedHtml = unassigned.length
      ? '<section class="acs-horizontal-unassigned"><header>PARTIDAS AINDA NÃO ORGANIZADAS</header>' +
        '<div>' + unassigned.map((node) =>
          '<article><b>' + escapeHtml(matchName(node)) + '</b><span>' +
          escapeHtml(node.bracketLane ? laneLabel(node.bracketLane) : "Faixa não definida") +
          (node.bracketRound ? " · Rodada " + Number(node.bracketRound) : " · Rodada não definida") +
          '</span></article>'
        ).join("") + '</div></section>'
      : "";

    host.innerHTML = '<div class="acs-horizontal-bracket-legend">' +
      '<span class="upper">UPPER BRACKET</span><span class="lower">LOWER BRACKET</span><span class="final">FINAL</span>' +
      '<small>As rodadas avançam para a direita. Cada faixa mantém sua própria sequência.</small></div>' +
      '<div class="acs-horizontal-bracket-fit"><div class="acs-horizontal-bracket-layout" style="--round-count:' + columnCount + '">' +
        groupHtml +
        '<div class="acs-horizontal-playoffs">' +
          laneMarkup("upper", "UPPER BRACKET", upper) +
          laneMarkup("lower", "LOWER BRACKET", lower) +
          laneMarkup("final", "FINAL", finals, true) +
          unassignedHtml +
        '</div>' +
        '<svg class="acs-horizontal-bracket-wires" aria-hidden="true"></svg>' +
      '</div></div>' +
      '<p class="acs-horizontal-footnote">A posição das partidas é definida pela faixa e rodada configuradas pela organização. Os caminhos mostram para onde vão os vencedores e perdedores.</p>';

    requestAnimationFrame(drawWires);
  }

  function drawWires() {
    const layout = host.querySelector(".acs-horizontal-bracket-layout");
    const svg = layout?.querySelector(".acs-horizontal-bracket-wires");
    if (!layout || !svg || !boardState) return;
    const width = Math.max(layout.scrollWidth, layout.clientWidth);
    const height = Math.max(layout.scrollHeight, layout.clientHeight);
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    const base = layout.getBoundingClientRect();
    const elements = [...layout.querySelectorAll("[data-match-input],[data-match-output],[data-group-output]")];
    const find = (attribute, value) => elements.find((element) => element.getAttribute(attribute) === value);
    const center = (element, side) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        x: (side === "left" ? rect.left : rect.right) - base.left,
        y: rect.top + rect.height / 2 - base.top
      };
    };
    const paths = [];
    const edges = boardState.board.edges || [];
    edges.forEach((edge) => {
      const sourceNode = (boardState.board.nodes || []).find((node) =>
        node.id === edge.from || node.bracketId === edge.from);
      const targetNode = (boardState.board.nodes || []).find((node) =>
        node.id === edge.to || node.bracketId === edge.to);
      if (!sourceNode || !targetNode || targetNode.type === "group") return;
      const source = sourceNode.type === "group"
        ? find("data-group-output", sourceNode.id + ":" + edge.result)
        : find("data-match-output", sourceNode.id + ":" + edge.result);
      const target = find("data-match-input", targetNode.id + ":" + edge.slot);
      const a = center(source, "right");
      const b = center(target, "left");
      if (!a || !b) return;
      const midX = a.x + Math.max(18, (b.x - a.x) * 0.5);
      const d = "M " + a.x + " " + a.y + " H " + midX + " V " + b.y + " H " + b.x;
      const kind = edge.result === "loser" ? "lower" : "upper";
      paths.push('<path class="acs-horizontal-wire ' + kind + '" d="' + d +
        '" marker-end="url(#acsHorizontalArrow' + (kind === "lower" ? "Lower" : "Upper") + ')"/>');
    });
    svg.innerHTML = '<defs>' +
      '<marker id="acsHorizontalArrowUpper" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path fill="#79a9d5" d="M0,0 L0,6 L7,3 z"/></marker>' +
      '<marker id="acsHorizontalArrowLower" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path fill="#c39466" d="M0,0 L0,6 L7,3 z"/></marker>' +
      '</defs>' + paths.join("");
  }

  async function refresh() {
    const version = ++requestVersion;
    if (typeof supabaseClient === "undefined" || !supabaseClient) {
      host.innerHTML = '<div class="market-empty">Não foi possível conectar ao campeonato.</div>';
      return;
    }
    host.innerHTML = '<div class="market-empty">Carregando chaveamento...</div>';
    try {
      const [documentResult, nodesResult, registrationsResult] = await Promise.all([
        supabaseClient.from("tournament_board_documents").select("board_json,updated_at")
          .eq("tournament_id", tournamentId).maybeSingle(),
        supabaseClient.from("tournament_bracket_nodes").select("*").eq("tournament_id", tournamentId),
        supabaseClient.from("tournament_registrations").select("team_id,teams(id,name,tag,logo_url)")
          .eq("tournament_id", tournamentId).eq("status", "approved")
      ]);
      if (version !== requestVersion) return;
      const failed = [documentResult, nodesResult, registrationsResult].find((result) => result.error);
      if (failed) throw failed.error;
      const board = documentResult.data?.board_json || { nodes: [], edges: [] };
      const nodes = Array.isArray(board.nodes) ? board.nodes : [];
      if (!nodes.length) {
        panel.hidden = true;
        $(".tournament-bracket-panel")?.classList.remove("acs-public-table-replaced");
        boardState = null;
        return;
      }
      panel.hidden = false;
      $(".tournament-bracket-panel")?.classList.add("acs-public-table-replaced");
      renderTable(board, nodesResult.data || [], registrationsResult.data || []);
      const stamp = $("#tournamentPublicScheduleUpdated");
      if (stamp) stamp.textContent = "Chaveamento atualizado";
    } catch (error) {
      if (version !== requestVersion) return;
      host.innerHTML = '<div class="market-empty">Falha ao carregar o chaveamento: ' +
        escapeHtml(error?.message || "erro inesperado") + '</div>';
    }
  }

  $("#refreshTournamentPublicSchedule")?.addEventListener("click", refresh);
  $("#refreshTournaments")?.addEventListener("click", () => window.setTimeout(refresh, 250));
  window.addEventListener("acs:tournament-board-updated", refresh);
  window.addEventListener("acs:auth-state-changed", refresh);
  window.addEventListener("resize", () => window.requestAnimationFrame(drawWires));
  refresh();
  window.ACS_PUBLIC_TOURNAMENT_TABLE = { refresh };
})();
