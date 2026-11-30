/* ACS Tournament Public Table v2 — reads only normalized tournament rows. */
(() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const tournamentId=document.documentElement.dataset.acsTournamentId||"9a865495-77c1-439f-a468-0ad8d52634b7";
  let loading=false;
  let refreshQueued=false;

  function phaseLabel(node,groups) {
    if(node.bracket_side==="groups") return (groups.get(node.group_id)?.name||"Fase de grupos")+" · Rodada "+node.round_number;
    const lane=({upper:"Upper Bracket",lower:"Lower Bracket",grand_final:"Final",final:"Final",main:"Chave principal"})[node.bracket_side]||"Mata-mata";
    return lane+" · Rodada "+node.round_number;
  }
  function matchLabel(node,groups) {
    if(node.bracket_side==="groups") {
      const group=groups.get(node.group_id);
      const prefix=(Number(group?.sort_order)||1)*100000;
      return "Jogo "+Math.max(1,Number(node.match_number)-prefix);
    }
    return "Partida "+Number(node.match_number||1);
  }
  function scheduleLabel(node,byId,groups) {
    const schedule=node.config?.schedule||{mode:"none"};
    if(schedule.mode==="fixed"&&schedule.starts_at) {
      try {
        return new Intl.DateTimeFormat("pt-BR",{
          timeZone:schedule.time_zone||"America/Sao_Paulo",
          day:"2-digit",month:"2-digit",year:"numeric",
          hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZoneName:"short"
        }).format(new Date(schedule.starts_at));
      } catch(_) { return "Data e horário definidos"; }
    }
    if(schedule.mode==="after"&&schedule.after_match_id) {
      const previous=byId.get(schedule.after_match_id);
      const previousLabel=previous
        ? (previous.bracket_side==="groups" ? (groups.get(previous.group_id)?.name||"Grupo")+" · " : "")+matchLabel(previous,groups)
        : "outra partida";
      return "Logo após "+previousLabel;
    }
    return "A definir";
  }
  function statusLabel(node) {
    return ({pending:"Aguardando equipes",ready:"Pronta para jogar",live:"Em andamento",completed:"Concluída",bye:"Avanço automático",cancelled:"Cancelada"})[node.status]||node.status||"A definir";
  }
  function routeLabel(nodeId,byId) {
    if(!nodeId)return "Sem destino definido";
    const target=byId.get(nodeId);
    if(!target)return "Destino não disponível";
    const lane=target.bracket_side==="grand_final"?"Final":target.bracket_side==="upper"?"Upper":target.bracket_side==="lower"?"Lower":"Grupo";
    return lane+" · R"+target.round_number+" · Partida "+target.match_number;
  }
  function statusClass(status) {
    return status==="completed"?"done":status==="live"?"live":"";
  }
  function standingsHtml(group,standings,teamNames) {
    const rows=standings.filter(row=>row.group_id===group.id).sort((a,b)=>Number(a.rank||999)-Number(b.rank||999));
    if(!rows.length)return '<p class="acs-public-table-empty">A classificação aparece após os primeiros resultados.</p>';
    return '<div class="acs-public-standings"><div><b>#</b><b>Equipe</b><b>J</b><b>V</b><b>D</b><b>Pts</b></div>'+
      rows.map(row=>'<div><strong>'+Number(row.rank||0)+'</strong><span>'+esc(teamNames.get(row.team_id)||"Equipe")+'</span><span>'+Number(row.played||0)+'</span><span>'+Number(row.wins||0)+'</span><span>'+Number(row.losses||0)+'</span><b>'+Number(row.points||0)+'</b></div>').join("")+
      '</div>';
  }
  function renderGroupSection(group,nodes,standings,teamNames,byId,groups) {
    const fixtures=nodes.filter(node=>node.bracket_side==="groups"&&node.group_id===group.id)
      .sort((a,b)=>Number(a.round_number)-Number(b.round_number)||Number(a.match_number)-Number(b.match_number));
    return '<tbody class="acs-public-table-section"><tr><th colspan="7">'+esc(group.name)+
      '<small>'+fixtures.filter(node=>node.status==="completed").length+'/'+fixtures.length+' confrontos concluídos · Fase de grupos</small></th></tr>'+
      '<tr><td colspan="7">'+standingsHtml(group,standings,teamNames)+'</td></tr></tbody>'+
      '<tbody>'+fixtures.map(node=>publicMatchRow(node,teamNames,byId,group,groups)).join("")+'</tbody>';
  }
  function publicMatchRow(node,teamNames,byId,group,groups) {
    const nameA=teamNames.get(node.team_a_id)||"A definir";
    const nameB=teamNames.get(node.team_b_id)||"A definir";
    const winner=node.winner_team_id?teamNames.get(node.winner_team_id):null;
    const winnerPath=routeLabel(node.next_winner_node_id,byId)+(node.next_winner_slot?" · Vaga "+node.next_winner_slot:"");
    const loserPath=routeLabel(node.next_loser_node_id,byId)+(node.next_loser_slot?" · Vaga "+node.next_loser_slot:"");
    return '<tr><td>'+esc(group?group.name:phaseLabel(node,new Map()))+'</td>'+
      '<td>'+esc(matchLabel(node,groups))+'</td>'+
      '<td><span class="acs-public-schedule-value">'+esc(scheduleLabel(node,byId,groups))+'</span></td>'+
      '<td><div class="acs-public-confrontation"><b>'+esc(nameA)+'</b><i>×</i><b>'+esc(nameB)+'</b></div>'+
        (winner?'<small class="acs-public-result-note">Vencedor: '+esc(winner)+'</small>':"")+'</td>'+
      '<td><span class="acs-public-outcome win">'+esc(winnerPath)+'</span></td>'+
      '<td><span class="acs-public-outcome lose">'+esc(loserPath)+'</span></td>'+
      '<td><span class="acs-public-status '+statusClass(node.status)+'">'+esc(statusLabel(node))+'</span></td></tr>';
  }
  async function load() {
    if(loading||!supabaseClient)return;
    loading=true;
    const panel=$("#tournamentPublicSchedulePanel");
    const host=$("#tournamentPublicSchedule");
    const stamp=$("#tournamentPublicScheduleUpdated");
    if(!panel||!host){loading=false;return;}
    try {
      const [stageRes,nodeRes,regRes]=await Promise.all([
        supabaseClient.from("tournament_stages").select("*").eq("tournament_id",tournamentId).order("stage_order"),
        supabaseClient.from("tournament_bracket_nodes").select("*").eq("tournament_id",tournamentId).order("round_number").order("match_number"),
        supabaseClient.from("tournament_registrations").select("team_id,teams(id,name,tag)").eq("tournament_id",tournamentId).eq("status","approved")
      ]);
      if(stageRes.error)throw stageRes.error;
      if(nodeRes.error)throw nodeRes.error;
      if(regRes.error)throw regRes.error;
      const stages=stageRes.data||[];
      const nodes=nodeRes.data||[];
      const registered=regRes.data||[];
      const teamNames=new Map(registered.map(row=>[row.team_id,row.teams?.name||"Equipe"]));
      const groupsRes=stages.length?await supabaseClient.from("tournament_groups").select("id,stage_id,name,sort_order").in("stage_id",stages.map(stage=>stage.id)).order("sort_order"):{data:[],error:null};
      if(groupsRes.error)throw groupsRes.error;
      const standingsRes=stages.length?await supabaseClient.from("tournament_standings").select("group_id,team_id,played,wins,losses,points,rank").in("stage_id",stages.map(stage=>stage.id)).order("rank"):{data:[],error:null};
      if(standingsRes.error)throw standingsRes.error;
      const groups=groupsRes.data||[],standings=standingsRes.data||[];
      const groupMap=new Map(groups.map(group=>[group.id,group]));
      const byId=new Map(nodes.map(node=>[node.id,node]));
      const groupNodes=nodes.filter(node=>node.bracket_side==="groups"&&node.group_id);
      const playoffNodes=nodes.filter(node=>node.bracket_side!=="groups");
      if(!nodes.length) {
        panel.hidden=true;
        $("#tournamentBracket")?.classList.remove("acs-public-table-replaced");
        return;
      }
      panel.hidden=false;
      $("#tournamentBracket")?.classList.add("acs-public-table-replaced");
      const sections=groups.map(group=>renderGroupSection(group,groupNodes,standings,teamNames,byId,groupMap));
      const bracketGroups=new Map();
      playoffNodes.forEach(node=>{
        const key=node.bracket_side+":"+node.round_number;
        if(!bracketGroups.has(key))bracketGroups.set(key,[]);
        bracketGroups.get(key).push(node);
      });
      const bracketHtml=[...bracketGroups.entries()].sort((a,b)=>{
        const rank={upper:1,lower:2,grand_final:3,final:3,main:4};
        const aNode=a[1][0],bNode=b[1][0];
        return (rank[aNode.bracket_side]||9)-(rank[bNode.bracket_side]||9)||
          Number(aNode.round_number)-Number(bNode.round_number);
      }).map(([key,rows])=>{
        const first=rows[0];
        const label=phaseLabel(first,groupMap);
        return '<tbody class="acs-public-table-section"><tr><th colspan="7">'+esc(label)+
          '<small>'+rows.length+' partida(s)</small></th></tr></tbody>'+
          '<tbody>'+rows.sort((a,b)=>Number(a.match_number)-Number(b.match_number)).map(node=>publicMatchRow(node,teamNames,byId,null,groupMap)).join("")+'</tbody>';
      }).join("");
      host.innerHTML='<div class="acs-public-table-scroll"><table class="acs-public-schedule-table"><thead><tr>'+
        '<th>Fase</th><th>Jogo</th><th>Data / horário</th><th>Confronto</th><th>Avança se vencer</th><th>Avança se perder</th><th>Status</th>'+
        '</tr></thead>'+sections.join("")+bracketHtml+'</table></div>'+
        '<p class="acs-public-table-footnote">A tabela é atualizada a partir dos jogos, resultados e conexões salvos no campeonato.</p>';
      if(stamp)stamp.textContent="Atualizado em "+new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short"}).format(new Date());
    } catch(error) {
      host.innerHTML='<div class="market-empty">Não foi possível carregar o calendário: '+esc(error?.message||"erro inesperado")+'</div>';
    } finally {
      loading=false;
      if(refreshQueued){refreshQueued=false;load();}
    }
  }
  $("#refreshTournamentPublicSchedule")?.addEventListener("click",load);
  window.addEventListener("acs:tournament-board-updated",()=>{if(loading)refreshQueued=true;else load();});
  window.addEventListener("acs:auth-state-changed",()=>load());
  load();
})();