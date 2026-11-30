/* ACS Tournament Admin v2 — normalized, form-based bracket editor. */
(() => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
  const tournamentId = document.documentElement.dataset.acsTournamentId || "9a865495-77c1-439f-a468-0ad8d52634b7";
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const notify = message => typeof toast === "function" ? toast(message) : alert(message);
  const uuid = () => crypto.randomUUID();
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
  const laneTitle = lane => lane === "upper" ? "Upper Bracket" : lane === "lower" ? "Lower Bracket" : lane === "final" ? "Final" : "Fase de grupos";
  const state = {stageId:null, stage:null, teams:[], groups:[], matches:[], standings:[], loading:false, saving:false, loaded:false, legacy:false};
  let lastLoad = 0;
  let root = null;

  function teamName(id) {
    return state.teams.find(team => team.id === id)?.name || (id ? "Equipe não encontrada" : "A definir");
  }
  function matchById(id) {
    return state.matches.find(match => match.id === id) || null;
  }
  function isGroupMatch(match) {
    return match.bracket_side === "groups";
  }
  function laneOf(match) {
    if (match.bracket_side === "grand_final" || match.bracket_side === "final") return "final";
    return match.bracket_side;
  }
  function matchTitle(match) {
    if (isGroupMatch(match)) {
      const group = state.groups.find(item => item.id === match.group_id);
      return (group?.name || "Grupo") + " · R" + match.round_number + " · J" + groupFixtureNumber(match);
    }
    const same = state.matches.filter(item => !isGroupMatch(item) && laneOf(item) === laneOf(match) && Number(item.round_number) === Number(match.round_number))
      .sort((a,b) => Number(a.match_number)-Number(b.match_number));
    const number = same.findIndex(item => item.id === match.id) + 1;
    return laneTitle(laneOf(match)) + " · Rodada " + match.round_number + " · Partida " + number;
  }
  function groupFixtureNumber(match) {
    const group = state.groups.find(item => item.id === match.group_id);
    const prefix = (Number(group?.sort_order) || 1) * 100000;
    return Math.max(1, Number(match.match_number) - prefix);
  }
  function matchStatusLabel(match) {
    return ({pending:"Aguardando equipes",ready:"Pronta para jogar",live:"Em andamento",completed:"Concluída",bye:"Avanço automático",cancelled:"Cancelada"})[match.status] || (match.team_a_id && match.team_b_id ? "Pronta para jogar" : "Aguardando equipes");
  }
  function matchLocked(match) {
    return !!match.match_id || ["live","completed"].includes(match.status);
  }
  function sourceFor(match, slot) {
    return slot === "A"
      ? {id:match.source_a_id || match.team_a_source_node_id || null,result:match.source_a_result || match.team_a_source_result || null}
      : {id:match.source_b_id || match.team_b_source_node_id || null,result:match.source_b_result || match.team_b_source_result || null};
  }
  function directTeamFor(match, slot) {
    return slot === "A" ? match.team_a_id || null : match.team_b_id || null;
  }
  function incomingFor(match, slot) {
    const source = sourceFor(match, slot);
    return source.id && source.result ? source : null;
  }
  function sourceOutputTeam(match, result) {
    if (!match || match.status !== "completed" || !match.winner_team_id) return null;
    if (result === "winner") return match.winner_team_id;
    if (match.winner_team_id === match.team_a_id) return match.team_b_id || null;
    if (match.winner_team_id === match.team_b_id) return match.team_a_id || null;
    return null;
  }
  function slotLabel(match, slot) {
    const incoming = incomingFor(match, slot);
    if (!incoming) return teamName(directTeamFor(match, slot));
    const source = matchById(incoming.id);
    const resolved = sourceOutputTeam(source, incoming.result);
    return (resolved ? teamName(resolved) + " · " : "") +
      (incoming.result === "winner" ? "Vencedor" : "Perdedor") +
      " de " + (source ? matchTitle(source) : "partida removida");
  }
  function getGroupStandings(groupId) {
    return state.standings.filter(row => row.group_id === groupId).sort((a,b) => Number(a.rank||999)-Number(b.rank||999));
  }
  function groupIsLocked(group) {
    return state.matches.some(match => match.group_id === group.id && matchLocked(match));
  }
  function pairKey(a,b) {
    return [a,b].sort().join(":");
  }
  function roundRobinPairs(teamIds) {
    const teams = [...teamIds];
    if (teams.length < 2) return [];
    if (teams.length % 2) teams.push(null);
    const fixed = teams[0];
    let rotating = teams.slice(1);
    const rounds = teams.length - 1;
    const fixtures = [];
    for (let round=1; round<=rounds; round++) {
      const lineup = [fixed, ...rotating];
      for (let i=0; i<lineup.length/2; i++) {
        const a = lineup[i];
        const b = lineup[lineup.length-1-i];
        if (a && b) fixtures.push({round,team_a_id:a,team_b_id:b});
      }
      rotating = [rotating[rotating.length-1], ...rotating.slice(0,-1)];
    }
    return fixtures;
  }
  function rebuildGroupFixtures(group) {
    if (groupIsLocked(group)) {
      notify("Este grupo já tem partidas iniciadas ou concluídas. A composição não pode ser alterada.");
      return false;
    }
    const old = state.matches.filter(match => match.group_id === group.id);
    const oldByPair = new Map(old.map(match => [pairKey(match.team_a_id,match.team_b_id),match]));
    const fixtures = roundRobinPairs(group.team_ids || []);
    state.matches = state.matches.filter(match => match.group_id !== group.id);
    const base = (Number(group.sort_order)||1) * 100000;
    fixtures.forEach((fixture,index) => {
      const previous = oldByPair.get(pairKey(fixture.team_a_id,fixture.team_b_id));
      state.matches.push({
        ...(previous || {}),
        id:previous?.id || uuid(),
        group_id:group.id,
        bracket_side:"groups",
        round_number:fixture.round,
        match_number:base + index + 1,
        team_a_id:fixture.team_a_id,
        team_b_id:fixture.team_b_id,
        winner_team_id:previous?.winner_team_id || null,
        match_id:previous?.match_id || null,
        status:previous?.status || "ready",
        config:{...(previous?.config||{}),round:fixture.round,pairing:"round_robin"}
      });
    });
    return true;
  }
  function scheduleOf(match) {
    return match.config?.schedule || {mode:"none"};
  }
  function localDateValue(iso, timeZone) {
    if (!iso) return "";
    try {
      const parts = new Intl.DateTimeFormat("en-CA",{
        timeZone:timeZone || zone(),year:"numeric",month:"2-digit",day:"2-digit",
        hour:"2-digit",minute:"2-digit",hourCycle:"h23"
      }).formatToParts(new Date(iso));
      const get = key => parts.find(part => part.type === key)?.value || "00";
      return get("year")+"-"+get("month")+"-"+get("day")+"T"+get("hour")+":"+get("minute");
    } catch (_) { return ""; }
  }
  function scheduleLabel(match) {
    const schedule = scheduleOf(match);
    if (schedule.mode === "fixed" && schedule.starts_at) {
      try {
        return new Intl.DateTimeFormat("pt-BR",{
          timeZone:schedule.time_zone || "America/Sao_Paulo",day:"2-digit",month:"2-digit",
          year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZoneName:"short"
        }).format(new Date(schedule.starts_at));
      } catch (_) { return "Data definida"; }
    }
    if (schedule.mode === "after" && schedule.after_match_id) {
      const previous = matchById(schedule.after_match_id);
      return "Logo após "+(previous ? matchTitle(previous) : "partida removida");
    }
    return "A definir";
  }
  function setSchedule(match, patch) {
    match.config = {...(match.config || {}),schedule:{...scheduleOf(match),...patch}};
  }
  function scheduleWouldCycle(matchId, afterMatchId) {
    let current = afterMatchId;
    const visited = new Set();
    while (current) {
      if (current === matchId) return true;
      if (visited.has(current)) return true;
      visited.add(current);
      const previous = scheduleOf(matchById(current) || {}).after_match_id;
      current = previous || null;
    }
    return false;
  }
  function hasRouteCycle(sourceId, targetId) {
    const visited = new Set();
    const walk = id => {
      if (id === sourceId) return true;
      if (visited.has(id)) return false;
      visited.add(id);
      return state.matches.filter(match => !isGroupMatch(match)).some(target =>
        ["A","B"].some(slot => incomingFor(target,slot)?.id === id && walk(target.id))
      );
    };
    return walk(targetId);
  }
  function routeFor(sourceId, result) {
    for (const target of state.matches) {
      if (isGroupMatch(target)) continue;
      for (const slot of ["A","B"]) {
        const incoming = incomingFor(target,slot);
        if (incoming?.id === sourceId && incoming.result === result) return {targetId:target.id,slot};
      }
    }
    return null;
  }
  function routeOptions(sourceId, result) {
    const current = routeFor(sourceId,result);
    const options = ['<option value="">Não encaminhar este resultado</option>'];
    state.matches.filter(match => !isGroupMatch(match) && match.id !== sourceId)
      .sort((a,b) => {
        const laneOrder = {upper:1,lower:2,grand_final:3,final:3};
        return (laneOrder[laneOf(a)]||9)-(laneOrder[laneOf(b)]||9) ||
          Number(a.round_number)-Number(b.round_number) || Number(a.match_number)-Number(b.match_number);
      }).forEach(target => {
        if (matchLocked(target)) return;
        ["A","B"].forEach(slot => {
          const incoming = incomingFor(target,slot);
          const direct = directTeamFor(target,slot);
          const selected = current?.targetId === target.id && current?.slot === slot;
          if (incoming && !selected) return;
          if (direct && !selected) return;
          if (!selected && hasRouteCycle(sourceId,target.id)) return;
          const value = target.id+":"+slot;
          options.push('<option value="'+escapeHtml(value)+'" '+(selected?"selected":"")+'>'+
            escapeHtml(matchTitle(target)+" · Vaga "+slot)+'</option>');
        });
      });
    return options.join("");
  }
  function sourceSlotMarkup(match, slot) {
    const incoming = incomingFor(match,slot);
    const locked = matchLocked(match);
    if (incoming) {
      const source = matchById(incoming.id);
      return '<div class="bracket-slot bracket-slot-linked"><span>VAGA '+slot+'</span><strong>'+
        escapeHtml(slotLabel(match,slot))+'</strong><small>Vinculada à saída de '+escapeHtml(source ? matchTitle(source) : "partida removida")+'</small></div>';
    }
    const selected = directTeamFor(match,slot) || "";
    const options = ['<option value="">Equipe a definir</option>'].concat(state.teams.map(team =>
      '<option value="'+escapeHtml(team.id)+'" '+(selected===team.id?"selected":"")+'>'+escapeHtml(team.name)+'</option>'
    ));
    return '<label class="bracket-slot"><span>VAGA '+slot+'</span><select data-direct-team data-match-id="'+escapeHtml(match.id)+'" data-slot="'+slot+'" '+(locked?"disabled":"")+'>'+
      options.join("")+'</select></label>';
  }
  function scheduleMarkup(match, compact) {
    const schedule = scheduleOf(match);
    const mode = schedule.mode || "none";
    const locked = matchLocked(match);
    const matchOptions = state.matches.filter(item => item.id !== match.id)
      .sort((a,b) => matchTitle(a).localeCompare(matchTitle(b),"pt-BR"))
      .map(item => '<option value="'+escapeHtml(item.id)+'" '+(schedule.after_match_id===item.id?"selected":"")+'>'+escapeHtml(matchTitle(item))+'</option>');
    let detail = "";
    if (mode === "fixed") {
      detail = '<label class="bracket-schedule-detail"><span>Data e horário</span><input type="datetime-local" data-schedule-date data-match-id="'+escapeHtml(match.id)+'" value="'+escapeHtml(localDateValue(schedule.starts_at,schedule.time_zone))+'" '+(locked?"disabled":"")+'></label>';
    } else if (mode === "after") {
      detail = '<label class="bracket-schedule-detail"><span>Executar depois de</span><select data-schedule-after data-match-id="'+escapeHtml(match.id)+'" '+(locked?"disabled":"")+'><option value="">Escolha a partida anterior</option>'+matchOptions.join("")+'</select></label>';
    }
    return '<div class="bracket-schedule '+(compact?"compact":"")+'"><label><span>Programação</span><select data-schedule-mode data-match-id="'+escapeHtml(match.id)+'" '+(locked?"disabled":"")+'>'+
      '<option value="none" '+(mode==="none"?"selected":"")+'>Sem horário definido</option>'+
      '<option value="fixed" '+(mode==="fixed"?"selected":"")+'>Data e horário</option>'+
      '<option value="after" '+(mode==="after"?"selected":"")+'>Logo após outra partida</option></select></label>'+detail+
      '<small>'+escapeHtml(scheduleLabel(match))+'</small></div>';
  }
  function groupMarkup(group) {
    const locked = groupIsLocked(group);
    const members = state.teams.map(team =>
      '<label class="bracket-team-check"><input type="checkbox" data-group-team data-group-id="'+escapeHtml(group.id)+'" value="'+escapeHtml(team.id)+'" '+((group.team_ids||[]).includes(team.id)?"checked":"")+' '+(locked?"disabled":"")+'><span>'+escapeHtml(team.name)+'</span></label>'
    ).join("");
    const fixtures = state.matches.filter(match => match.group_id === group.id)
      .sort((a,b) => Number(a.round_number)-Number(b.round_number) || Number(a.match_number)-Number(b.match_number));
    const standings = getGroupStandings(group.id);
    const ranking = standings.length
      ? '<div class="bracket-standings"><div class="bracket-standings-head"><b>#</b><b>Equipe</b><b>J</b><b>V</b><b>Pts</b></div>'+
        standings.map(row=>'<div><b>'+Number(row.rank||0)+'</b><span>'+escapeHtml(teamName(row.team_id))+'</span><span>'+Number(row.played||0)+'</span><span>'+Number(row.wins||0)+'</span><strong>'+Number(row.points||0)+'</strong></div>').join("")+'</div>'
      : '<p class="bracket-muted">A classificação aparece quando os resultados forem registrados.</p>';
    const fixturesHtml = fixtures.length
      ? '<details class="bracket-group-fixtures"><summary>'+fixtures.length+' confrontos e horários</summary><div class="bracket-fixture-list">'+
        fixtures.map(match=>'<article><header><b>R'+Number(match.round_number)+' · J'+groupFixtureNumber(match)+'</b><span>'+escapeHtml(matchStatusLabel(match))+'</span></header>'+
          '<div class="bracket-fixture-teams"><strong>'+escapeHtml(teamName(match.team_a_id))+'</strong><i>×</i><strong>'+escapeHtml(teamName(match.team_b_id))+'</strong></div>'+
          scheduleMarkup(match,true)+'</article>').join("")+'</div></details>'
      : '<p class="bracket-muted">Selecione pelo menos duas equipes para gerar os confrontos todos-contra-todos.</p>';
    return '<article class="bracket-v2-group" data-group-card="'+escapeHtml(group.id)+'"><header><div><small>GRUPO '+Number(group.sort_order)+'</small>'+
      '<input type="text" maxlength="32" data-group-name data-group-id="'+escapeHtml(group.id)+'" value="'+escapeHtml(group.name)+'" '+(locked?"disabled":"")+'></div>'+
      '<button type="button" class="btn btn-danger btn-small" data-remove-group="'+escapeHtml(group.id)+'" '+(locked?"disabled":"")+'>Remover</button></header>'+
      '<div class="bracket-team-checks">'+(members||'<p class="bracket-muted">Nenhuma equipe aprovada.</p>')+'</div>'+
      '<div class="bracket-v2-group-meta"><b>Classificação</b><span>'+standings.length+' equipe(s) pontuada(s)</span></div>'+ranking+fixturesHtml+
      '</article>';
  }
  function matchMarkup(match) {
    const locked = matchLocked(match);
    const lane = laneOf(match);
    return '<article class="bracket-v2-match" data-match-card="'+escapeHtml(match.id)+'"><header><div><small>'+escapeHtml(laneTitle(lane))+' · RODADA '+Number(match.round_number)+'</small>'+
      '<h3>'+escapeHtml(matchTitle(match))+'</h3><span class="bracket-status">'+escapeHtml(matchStatusLabel(match))+'</span></div>'+
      '<button type="button" class="btn btn-danger btn-small" data-remove-match="'+escapeHtml(match.id)+'" '+(locked?"disabled":"")+' title="Remover partida">Remover</button></header>'+
      '<div class="bracket-v2-slots">'+sourceSlotMarkup(match,"A")+'<div class="bracket-vs">×</div>'+sourceSlotMarkup(match,"B")+'</div>'+
      '<div class="bracket-v2-match-footer">'+scheduleMarkup(match,false)+'</div></article>';
  }
  function progressionMarkup() {
    const matches = state.matches.filter(match=>!isGroupMatch(match))
      .sort((a,b)=>matchTitle(a).localeCompare(matchTitle(b),"pt-BR"));
    if (!matches.length) return '<p class="bracket-muted">Crie pelo menos uma partida para configurar a progressão.</p>';
    return '<div class="bracket-progression-table"><div class="bracket-progression-head"><b>Partida</b><b>Se vencer</b><b>Se perder</b></div>'+
      matches.map(match=>{
        const winner = routeFor(match.id,"winner");
        const loser = routeFor(match.id,"loser");
        const disabled = matchLocked(match)?"disabled":"";
        return '<div class="bracket-progression-row"><strong>'+escapeHtml(matchTitle(match))+'</strong>'+
          '<label><span>Vencedor</span><select data-route data-route-source="'+escapeHtml(match.id)+'" data-route-result="winner" '+disabled+'>'+routeOptions(match.id,"winner")+'</select>'+
          '<small>'+(winner?"→ "+escapeHtml(matchTitle(matchById(winner.targetId)))+" · Vaga "+winner.slot:"Sem destino")+'</small></label>'+
          '<label><span>Perdedor</span><select data-route data-route-source="'+escapeHtml(match.id)+'" data-route-result="loser" '+disabled+'>'+routeOptions(match.id,"loser")+'</select>'+
          '<small>'+(loser?"→ "+escapeHtml(matchTitle(matchById(loser.targetId)))+" · Vaga "+loser.slot:"Sem destino")+'</small></label></div>';
      }).join("")+'</div>';
  }
  function render() {
    const groupsHost=$("#bracketAdminGroups"),matchesHost=$("#bracketAdminMatches"),progressHost=$("#bracketAdminProgression");
    if (!groupsHost || !matchesHost || !progressHost) return;
    groupsHost.innerHTML = state.groups.length ? state.groups.slice().sort((a,b)=>a.sort_order-b.sort_order).map(groupMarkup).join("")
      : '<div class="bracket-v2-empty">Nenhum grupo criado. Use “Criar grupo” para começar, ou monte partidas eliminatórias diretamente.</div>';
    const matches=state.matches.filter(match=>!isGroupMatch(match))
      .sort((a,b)=> {
        const order={upper:1,lower:2,grand_final:3,final:3};
        return (order[laneOf(a)]||9)-(order[laneOf(b)]||9) ||
          Number(a.round_number)-Number(b.round_number) || Number(a.match_number)-Number(b.match_number);
      });
    matchesHost.innerHTML = matches.length ? matches.map(matchMarkup).join("")
      : '<div class="bracket-v2-empty">Nenhuma partida eliminatória cadastrada.</div>';
    progressHost.innerHTML=progressionMarkup();
  }
  function validateState() {
    const groupTeams=new Set();
    for (const group of state.groups) {
      if (!String(group.name||"").trim()) throw new Error("Dê um nome a todos os grupos.");
      if ((group.team_ids||[]).length<2) throw new Error(group.name+" precisa ter pelo menos duas equipes.");
      for (const teamId of group.team_ids) {
        if (groupTeams.has(teamId)) throw new Error("Uma equipe não pode estar em dois grupos.");
        groupTeams.add(teamId);
      }
    }
    const directTeams=new Set();
    for (const match of state.matches.filter(item=>!isGroupMatch(item))) {
      if (!["upper","lower","grand_final"].includes(match.bracket_side)) throw new Error("Uma partida está sem faixa válida.");
      for (const slot of ["A","B"]) {
        if (incomingFor(match,slot)) continue;
        const id=directTeamFor(match,slot);
        if (id && directTeams.has(id)) throw new Error("Uma equipe foi escalada diretamente em mais de uma vaga eliminatória.");
        if (id) directTeams.add(id);
      }
      if (match.team_a_id && match.team_b_id && match.team_a_id===match.team_b_id) throw new Error("Uma partida não pode colocar a mesma equipe nas duas vagas.");
    }
    for (const match of state.matches) {
      const schedule=scheduleOf(match);
      if (schedule.mode==="fixed" && !schedule.starts_at) throw new Error("Defina a data e o horário de "+matchTitle(match)+".");
      if (schedule.mode==="after" && !schedule.after_match_id) throw new Error("Escolha a partida anterior de "+matchTitle(match)+".");
      if (schedule.mode==="after" && scheduleWouldCycle(match.id,schedule.after_match_id)) throw new Error("A programação criaria uma dependência circular.");
    }
    const occupied=new Set(),outputs=new Set();
    for (const match of state.matches.filter(item=>!isGroupMatch(item))) {
      for (const slot of ["A","B"]) {
        const incoming=incomingFor(match,slot);
        if (!incoming) continue;
        const sourceKey=incoming.id+":"+incoming.result;
        const targetKey=match.id+":"+slot;
        if (occupied.has(targetKey) || outputs.has(sourceKey)) throw new Error("Uma saída ou vaga está conectada mais de uma vez.");
        occupied.add(targetKey);outputs.add(sourceKey);
        if (!matchById(incoming.id) || isGroupMatch(matchById(incoming.id))) throw new Error("Uma conexão aponta para uma partida inválida.");
      }
    }
  }
  function matchPayload() {
    const counts=new Map();
    const payload=[];
    for (const group of state.groups.slice().sort((a,b)=>a.sort_order-b.sort_order)) {
      const fixtures=state.matches.filter(match=>match.group_id===group.id)
        .sort((a,b)=>Number(a.round_number)-Number(b.round_number)||Number(a.match_number)-Number(b.match_number));
      fixtures.forEach((match,index)=>{
        const schedule=scheduleOf(match);
        payload.push({
          id:match.id,bracket_side:"groups",group_id:group.id,
          round_number:Number(match.round_number)||1,match_number:Number(group.sort_order)*100000+index+1,
          team_a_id:match.team_a_id,team_b_id:match.team_b_id,
          source_a_id:null,source_a_result:null,source_b_id:null,source_b_result:null,
          config:{round:Number(match.round_number)||1,pairing:"round_robin",schedule}
        });
      });
    }
    for (const match of state.matches.filter(item=>!isGroupMatch(item))) {
      const lane=laneOf(match);
      const bracketSide=lane==="final"?"grand_final":lane;
      const key=bracketSide+":"+Number(match.round_number);
      const number=(counts.get(key)||0)+1;
      counts.set(key,number);
      const a=incomingFor(match,"A"),b=incomingFor(match,"B");
      const schedule=scheduleOf(match);
      payload.push({
        id:match.id,bracket_side:bracketSide,group_id:null,
        round_number:lane==="final"?1:Number(match.round_number)||1,match_number:number,
        team_a_id:a?null:match.team_a_id||null,
        team_b_id:b?null:match.team_b_id||null,
        source_a_id:a?.id||null,source_a_result:a?.result||null,
        source_b_id:b?.id||null,source_b_result:b?.result||null,
        config:{...(match.config||{}),label:matchTitle({...match,bracket_side:bracketSide,match_number:number}),bracket_lane:lane,bracket_round:lane==="final"?1:Number(match.round_number)||1,schedule}
      });
    }
    return payload;
  }
  async function loadBoard() {
    if (!isAdmin) { notify("Somente administradores podem organizar o campeonato."); return; }
    if (!supabaseClient) { setStatus("Não foi possível conectar ao banco de dados.",true); return; }
    const request=++lastLoad;
    state.loading=true;
    setStatus("Carregando equipes e estrutura...");
    try {
      const [registrations,stages] = await Promise.all([
        supabaseClient.from("tournament_registrations").select("team_id,teams(id,name,tag,logo_url)").eq("tournament_id",tournamentId).eq("status","approved"),
        supabaseClient.from("tournament_stages").select("*").eq("tournament_id",tournamentId).order("stage_order")
      ]);
      if (registrations.error) throw registrations.error;
      if (stages.error) throw stages.error;
      const teams=(registrations.data||[]).map(row=>row.teams).filter(Boolean);
      const stage=(stages.data||[]).find(row=>row.config?.editor==="acs_bracket_v2") ||
        (stages.data||[]).find(row=>Number(row.stage_order)===1) || null;
      let groups=[],matches=[],standings=[];
      if (stage) {
        const [groupResult,nodeResult,teamResult,standingResult]=await Promise.all([
          supabaseClient.from("tournament_groups").select("*").eq("stage_id",stage.id).order("sort_order"),
          supabaseClient.from("tournament_bracket_nodes").select("*").eq("stage_id",stage.id).order("bracket_side").order("round_number").order("match_number"),
          supabaseClient.from("tournament_stage_teams").select("group_id,team_id,seed").eq("stage_id",stage.id).order("seed"),
          supabaseClient.from("tournament_standings").select("*").eq("stage_id",stage.id).order("rank")
        ]);
        if (groupResult.error) throw groupResult.error;
        if (nodeResult.error) throw nodeResult.error;
        if (teamResult.error) throw teamResult.error;
        if (standingResult.error) throw standingResult.error;
        const teamsByGroup=new Map();
        (teamResult.data||[]).forEach(row=>{
          if (!teamsByGroup.has(row.group_id)) teamsByGroup.set(row.group_id,[]);
          teamsByGroup.get(row.group_id).push(row.team_id);
        });
        groups=(groupResult.data||[]).map(group=>({
          id:group.id,name:group.name,sort_order:Number(group.sort_order)||1,
          team_ids:[...new Set([...(group.config?.team_ids||[]),...(teamsByGroup.get(group.id)||[])])]
        }));
        matches=(nodeResult.data||[]).map(row=>({
          id:row.id,group_id:row.group_id||null,bracket_side:row.bracket_side,
          round_number:row.round_number,match_number:row.match_number,
          team_a_id:row.team_a_id,team_b_id:row.team_b_id,winner_team_id:row.winner_team_id,
          match_id:row.match_id,status:row.status,
          source_a_id:row.team_a_source_node_id,source_a_result:row.team_a_source_result,
          source_b_id:row.team_b_source_node_id,source_b_result:row.team_b_source_result,
          config:row.config||{}
        }));
        standings=standingResult.data||[];
      }
      if (request!==lastLoad) return;
      state.stage=stage;state.stageId=stage?.id||null;state.teams=teams;
      state.groups=groups;state.matches=matches;state.standings=standings;
      state.legacy=!!stage && stage.config?.editor!=="acs_bracket_v2";
      state.loaded=true;render();
      setStatus(state.legacy
        ?"Estrutura antiga carregada. Ao salvar, ela será substituída pelo novo sistema."
        :stage ? "Estrutura carregada. As alterações só entram no campeonato ao salvar."
        : "Nenhuma estrutura criada. Adicione grupos ou partidas para começar.");
    } catch (error) {
      if (request===lastLoad) setStatus("Erro ao carregar: "+(error?.message||"erro inesperado"),true);
    } finally {
      if (request===lastLoad) state.loading=false;
    }
  }
  function setStatus(message,error) {
    const host=$("#bracketAdminStatus");
    if (host) {host.textContent=message;host.classList.toggle("error",!!error);}
  }
  function addGroup() {
    const order=Math.max(0,...state.groups.map(group=>Number(group.sort_order)||0))+1;
    state.groups.push({id:uuid(),name:"Grupo "+String.fromCharCode(64+Math.min(order,26)),sort_order:order,team_ids:[]});
    render();
    setStatus("Novo grupo criado. Selecione as equipes e salve.");
  }
  function addMatch() {
    const lane=$("#bracketNewMatchLane")?.value || "upper";
    const round=Math.max(1,Number($("#bracketNewMatchRound")?.value)||1);
    const side=lane==="final"?"grand_final":lane;
    const number=state.matches.filter(match=>match.bracket_side===side&&Number(match.round_number)===round).length+1;
    state.matches.push({
      id:uuid(),group_id:null,bracket_side:side,round_number:round,match_number:number,
      team_a_id:null,team_b_id:null,winner_team_id:null,match_id:null,status:"pending",
      source_a_id:null,source_a_result:null,source_b_id:null,source_b_result:null,
      config:{bracket_lane:lane,bracket_round:round,schedule:{mode:"none"}}
    });
    render();
    setStatus("Partida adicionada. Defina as equipes ou conecte as vagas na seção Progressão.");
  }
  function removeGroup(groupId) {
    const group=state.groups.find(item=>item.id===groupId);if(!group)return;
    const fixtures=state.matches.filter(match=>match.group_id===groupId);
    if (fixtures.some(matchLocked)) {notify("Este grupo tem partidas iniciadas ou concluídas e não pode ser removido.");return;}
    if (!confirm("Remover "+group.name+" e seus confrontos ainda não disputados?"))return;
    const removed=new Set(fixtures.map(match=>match.id));
    state.matches=state.matches.filter(match=>!removed.has(match.id));
    state.matches.forEach(match=>{
      ["A","B"].forEach(slot=>{
        const source=sourceFor(match,slot);
        if (source.id && removed.has(source.id)) clearIncoming(match,slot);
      });
      const schedule=scheduleOf(match);
      if (schedule.after_match_id && removed.has(schedule.after_match_id)) setSchedule(match,{mode:"none",after_match_id:null});
    });
    state.groups=state.groups.filter(item=>item.id!==groupId);
    render();
    setStatus("Grupo removido. Salve para aplicar.");
  }
  function clearIncoming(match,slot) {
    if (slot==="A") {match.source_a_id=null;match.source_a_result=null;match.team_a_id=null;}
    else {match.source_b_id=null;match.source_b_result=null;match.team_b_id=null;}
  }
  function removeMatch(matchId) {
    const match=matchById(matchId);if(!match)return;
    if(matchLocked(match)){notify("Esta partida já começou ou foi concluída. Ela não pode ser removida.");return;}
    if(!confirm("Remover "+matchTitle(match)+" e as conexões que dependem dela?"))return;
    state.matches=state.matches.filter(item=>item.id!==matchId);
    state.matches.forEach(target=>{
      ["A","B"].forEach(slot=>{if(sourceFor(target,slot).id===matchId)clearIncoming(target,slot);});
      if(scheduleOf(target).after_match_id===matchId) setSchedule(target,{mode:"none",after_match_id:null});
    });
    render();setStatus("Partida removida. Salve para aplicar.");
  }
  function setRoute(sourceId,result,value) {
    const source=matchById(sourceId);
    if(!source||matchLocked(source))return;
    const current=routeFor(sourceId,result);
    if(value) {
      const parts=value.split(":");
      const target=matchById(parts[0]),slot=parts[1];
      if(!target||isGroupMatch(target)||!["A","B"].includes(slot)){notify("Destino inválido.");render();return;}
      if(matchLocked(target)){notify("A partida de destino já começou ou foi concluída.");render();return;}
      const incoming=incomingFor(target,slot);
      const alreadySame=incoming?.id===sourceId&&incoming?.result===result;
      if((incoming&&!alreadySame)||directTeamFor(target,slot)){notify("Esta vaga já está ocupada. Remova a equipe ou a conexão anterior primeiro.");render();return;}
      if(!alreadySame&&hasRouteCycle(sourceId,target.id)){notify("Esta ligação criaria um ciclo no chaveamento.");render();return;}
      if(current) {
        const previous=matchById(current.targetId);
        if(previous&&!matchLocked(previous))clearIncoming(previous,current.slot);
        else if(previous&&matchLocked(previous)){notify("O destino anterior já começou ou foi concluído.");render();return;}
      }
      if(slot==="A"){target.source_a_id=sourceId;target.source_a_result=result;target.team_a_id=null;}
      else {target.source_b_id=sourceId;target.source_b_result=result;target.team_b_id=null;}
    } else if(current) {
      const previous=matchById(current.targetId);
      if(previous&&matchLocked(previous)){notify("O destino desta conexão já começou ou foi concluído.");render();return;}
      if(previous)clearIncoming(previous,current.slot);
    }
    render();
    setStatus("Progressão alterada. Clique em Salvar para aplicar.");
  }
  function setDirectTeam(matchId,slot,teamId) {
    const match=matchById(matchId);if(!match||matchLocked(match)||incomingFor(match,slot))return;
    if(teamId) {
      const duplicate=state.matches.find(other=>!isGroupMatch(other)&&other.id!==match.id&&["A","B"].some(otherSlot=>{
        if(other.id===match.id&&otherSlot===slot)return false;
        return !incomingFor(other,otherSlot)&&directTeamFor(other,otherSlot)===teamId;
      }));
      if(duplicate){notify("Esta equipe já está escalada em "+matchTitle(duplicate)+".");render();return;}
    }
    if(slot==="A")match.team_a_id=teamId||null;else match.team_b_id=teamId||null;
    setStatus("Equipe alterada. Clique em Salvar para aplicar.");
  }
  function setGroupTeam(groupId,teamId,checked) {
    const group=state.groups.find(item=>item.id===groupId);if(!group||groupIsLocked(group))return;
    if(checked) {
      const other=state.groups.find(item=>item.id!==groupId&&(item.team_ids||[]).includes(teamId));
      if(other){notify("A equipe já pertence a "+other.name+". Remova-a de lá primeiro.");render();return;}
      if(!group.team_ids.includes(teamId))group.team_ids.push(teamId);
    } else {
      group.team_ids=group.team_ids.filter(id=>id!==teamId);
    }
    rebuildGroupFixtures(group);
    render();setStatus("Composição do grupo alterada. Clique em Salvar para aplicar.");
  }
  function handleChange(event) {
    const el=event.target;
    if (el.matches("[data-group-team]")) {setGroupTeam(el.dataset.groupId,el.value,el.checked);return;}
    if (el.matches("[data-group-name]")) {
      const group=state.groups.find(item=>item.id===el.dataset.groupId);
      if(group&&!groupIsLocked(group)) {group.name=el.value.trim()||group.name;setStatus("Nome do grupo alterado. Clique em Salvar para aplicar.");}
      return;
    }
    if (el.matches("[data-direct-team]")) {setDirectTeam(el.dataset.matchId,el.dataset.slot,el.value);return;}
    if (el.matches("[data-route]")) {setRoute(el.dataset.routeSource,el.dataset.routeResult,el.value);return;}
    if (el.matches("[data-schedule-mode]")) {
      const match=matchById(el.dataset.matchId);if(!match||matchLocked(match))return;
      if(el.value==="fixed")setSchedule(match,{mode:"fixed",starts_at:scheduleOf(match).starts_at||"",time_zone:scheduleOf(match).time_zone||zone()});
      else if(el.value==="after")setSchedule(match,{mode:"after",after_match_id:scheduleOf(match).after_match_id||null});
      else setSchedule(match,{mode:"none",starts_at:null,after_match_id:null});
      render();setStatus("Programação alterada. Clique em Salvar para aplicar.");return;
    }
    if(el.matches("[data-schedule-date]")) {
      const match=matchById(el.dataset.matchId);if(!match||matchLocked(match))return;
      if(!el.value){notify("Selecione uma data e horário.");return;}
      setSchedule(match,{mode:"fixed",starts_at:new Date(el.value).toISOString(),time_zone:zone()});
      render();setStatus("Horário alterado. Clique em Salvar para aplicar.");return;
    }
    if(el.matches("[data-schedule-after]")) {
      const match=matchById(el.dataset.matchId);if(!match||matchLocked(match))return;
      if(el.value && scheduleWouldCycle(match.id,el.value)){notify("Esta dependência criaria um ciclo de horários.");render();return;}
      setSchedule(match,{mode:"after",after_match_id:el.value||null});
      render();setStatus("Dependência de horário alterada. Clique em Salvar para aplicar.");
    }
  }
  function handleClick(event) {
    const button=event.target.closest("[data-add-group],[data-add-match],[data-remove-group],[data-remove-match]");
    if(!button)return;
    if(button.hasAttribute("data-add-group"))addGroup();
    else if(button.hasAttribute("data-add-match"))addMatch();
    else if(button.dataset.removeGroup)removeGroup(button.dataset.removeGroup);
    else if(button.dataset.removeMatch)removeMatch(button.dataset.removeMatch);
  }
  function bind() {
    if(!root||root.dataset.bracketV2Bound==="true")return;
    root.dataset.bracketV2Bound="true";
    root.addEventListener("click",handleClick);
    root.addEventListener("change",handleChange);
    $("#bracketBackButton")?.addEventListener("click",()=>go("tournaments"));
    $("#bracketAddGroupButton")?.addEventListener("click",addGroup);
    $("#bracketAddMatchButton")?.addEventListener("click",addMatch);
    $("#bracketSaveButton")?.addEventListener("click",save);
  }
  async function save() {
    if(!isAdmin||!currentUser||!supabaseClient){notify("Entre como administrador para salvar a estrutura.");return;}
    if(state.saving)return;
    try {validateState();} catch(error){notify(error.message);return;}
    state.saving=true;
    const button=$("#bracketSaveButton");if(button){button.disabled=true;button.textContent="Salvando...";}
    setStatus("Gravando grupos, partidas e conexões em uma única operação...");
    try {
      const groups=state.groups.map(group=>({
        id:group.id,name:group.name.trim(),sort_order:Number(group.sort_order),
        team_ids:group.team_ids||[]
      }));
      const matches=matchPayload();
      const {data,error}=await supabaseClient.rpc("acs_admin_save_bracket_v2",{
        p_tournament_id:tournamentId,p_groups:groups,p_matches:matches
      });
      if(error)throw error;
      await loadBoard();
      window.dispatchEvent(new Event("acs:tournament-board-updated"));
      if(typeof window.ACS5_REFRESH_BRACKET_CHOICES==="function")await window.ACS5_REFRESH_BRACKET_CHOICES();
      setStatus("Estrutura salva. "+Number(data?.groups||0)+" grupo(s) e "+Number(data?.matches||0)+" partida(s) registrados.");
      notify("Chaveamento salvo.");
    } catch(error) {
      console.error("Bracket v2 save:",error);
      setStatus("Não foi possível salvar: "+(error?.message||"erro inesperado"),true);
      notify("Falha ao salvar o chaveamento: "+(error?.message||"erro inesperado"));
    } finally {
      state.saving=false;
      if(button){button.disabled=false;button.textContent="Salvar estrutura";}
    }
  }
  async function openBoard() {
    if(!isAdmin){notify("Somente administradores podem organizar o campeonato.");return;}
    go("tournament-board");
  }
  async function refreshAfterMatch() {
    if(!isAdmin||!supabaseClient)return;
    await loadBoard();
    window.dispatchEvent(new Event("acs:tournament-board-updated"));
    if(typeof window.ACS5_REFRESH_BRACKET_CHOICES==="function")await window.ACS5_REFRESH_BRACKET_CHOICES();
  }
  window.ACS6 = window.ACS6 || {};
  window.ACS6.openBoard = openBoard;
  window.ACS6.refreshAfterMatch = refreshAfterMatch;
  root=$("#page-tournament-board");
  bind();
  const originalGo=go;
  go=function(page) {
    originalGo(page);
    if(page==="tournament-board")loadBoard();
  };
})();