/* ACS 6.0 — team identity, image uploads and visual tournament board. */
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const tid = document.documentElement.dataset.acsTournamentId || "9a865495-77c1-439f-a468-0ad8d52634b7";
  const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const notify = m => typeof toast === "function" ? toast(m) : alert(m);
  const uuid = () => crypto.randomUUID();
  const imageMime = new Set(["image/png","image/jpeg"]);
  async function uploadImage(file, folder) {
    if (!file) return null;
    if (!imageMime.has(file.type)) throw new Error("Use somente PNG ou JPG.");
    if (file.size > 5 * 1024 * 1024) throw new Error("A imagem deve ter no máximo 5 MB.");
    if (!supabaseClient || !currentUser) throw new Error("Entre na sua conta para enviar imagens.");
    const ext = file.type === "image/png" ? "png" : "jpg";
    const path = folder + "/" + uuid() + "." + ext;
    const {error} = await supabaseClient.storage.from("acs-public-assets").upload(path,file,{contentType:file.type,upsert:false,cacheControl:"3600"});
    if (error) throw error;
    return supabaseClient.storage.from("acs-public-assets").getPublicUrl(path).data.publicUrl;
  }
  window.ACS6 = {uploadImage};

  // Team creation was missing its submit handler in the current client build.
  $("#teamCreateForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    if (!currentUser || !supabaseClient) { $("#authModal")?.classList.add("open"); return; }
    const button=$("#createTeamButton"); button.disabled=true;
    try {
      const {data:teamId,error}=await supabaseClient.rpc("acs_create_team",{
        p_name:$("#newTeamName").value.trim(),p_tag:$("#newTeamTag").value.trim()||null,p_capacity:null
      });
      if(error) throw error;
      let logoUrl=null;
      const file=$("#newTeamLogoFile")?.files?.[0];
      if(file) logoUrl=await uploadImage(file,"teams/"+teamId);
      const {error:updateError}=await supabaseClient.from("teams").update({
        logo_url:logoUrl,frame_color:$("#newTeamFrame").value,name_color:$("#newTeamNameColor").value
      }).eq("id",teamId);
      if(updateError) throw updateError;
      e.target.reset();
      notify("Equipe criada e personalizada.");
      await loadCloudPlayers(); await loadTeamsData();
    } catch(err) { notify("Não foi possível criar a equipe: "+(err?.message||"erro inesperado")); }
    finally { button.disabled=false; }
  });

  const oldRenderTeams=renderTeams;
  renderTeams=function(){
    oldRenderTeams();
    const host=$("#teamsList"); if(!host)return;
    host.innerHTML=cloudTeams.length?cloudTeams.map(team=>{
      const members=teamMembers.filter(m=>m.team_id===team.id);
      const own=currentPlayerProfile();
      const captain=team.captain_player_id===own?.id;
      const logo=team.logo_url?'<img src="'+esc(team.logo_url)+'" alt="Logo '+esc(team.name)+'" loading="lazy">':'<span>'+esc((team.tag||team.name||"ACS").slice(0,3).toUpperCase())+'</span>';
      return '<article class="team-profile-card profile-'+esc(team.frame_color||"blue")+' '+(window.ACS8Cosmetics?.classFor(team.frame_style)||"")+' '+(window.ACS8Cosmetics?.classFor(team.background_style)||"")+'" data-team-profile="'+esc(team.id)+'">'+
        '<div class="team-profile-logo">'+logo+'</div><div class="team-profile-copy"><small>'+esc(team.tag||"ACS TEAM")+'</small><h3 class="name-'+esc(team.name_color||"white")+' '+(window.ACS8Cosmetics?.classFor(team.name_style)||"")+'">'+esc(team.name)+'</h3><p>Equipe competitiva · '+members.length+' integrante(s)</p></div>'+
        (captain?'<button class="btn btn-ghost btn-small" data-team-edit="'+esc(team.id)+'">Personalizar</button>':"")+(captain||isAdmin?'<button class="btn btn-danger btn-small" data-team-delete="'+esc(team.id)+'">Excluir</button>':"")+
      '</article>';
    }).join(""):'<div class="market-empty"><b>Nenhuma equipe cadastrada</b>As equipes aparecerão aqui depois de criadas.</div>';
    $$("[data-team-edit]").forEach(btn=>btn.addEventListener("click",()=>openTeamEditor(btn.dataset.teamEdit)));
    $$("[data-team-delete]").forEach(btn=>btn.addEventListener("click",()=>deleteTeam(btn.dataset.teamDelete)));
    $("[data-team-profile]").forEach(card=>card.addEventListener("click",e=>{
      if(e.target.closest("button"))return;
      const team=cloudTeams.find(item=>item.id===card.dataset.teamProfile);
      if(window.ACS9Community?.openTeam&&team){window.ACS9Community.openTeam(team);return;}
      openTeamProfile(card.dataset.teamProfile);
    }));
  };

  function ensureTeamModal(){
    if($("#teamProfileModal"))return;
    document.body.insertAdjacentHTML("beforeend",'<div class="modal-backdrop" id="teamProfileModal"><div class="modal team-profile-modal"><div id="teamProfileContent"></div></div></div>');
    $("#teamProfileModal").addEventListener("click",e=>{if(e.target.id==="teamProfileModal"||e.target.closest("[data-team-close]"))$("#teamProfileModal").classList.remove("open");});
  }
  function openTeamProfile(id){
    const team=cloudTeams.find(t=>t.id===id);if(!team)return;
    ensureTeamModal();
    const logo=team.logo_url?'<img src="'+esc(team.logo_url)+'" alt="Logo da equipe">':'<span>'+esc((team.tag||team.name).slice(0,3).toUpperCase())+'</span>';
    $("#teamProfileContent").innerHTML='<div class="modal-head"><span class="eyebrow">TEAM PROFILE / ACS</span><button class="icon-button" data-team-close>×</button></div><div class="team-profile-detail profile-'+esc(team.frame_color||"blue")+' '+(window.ACS8Cosmetics?.classFor(team.frame_style)||"")+' '+(window.ACS8Cosmetics?.classFor(team.background_style)||"")+'"><div class="team-profile-logo">'+logo+'</div><div><small>'+esc(team.tag||"ACS TEAM")+'</small><h2 class="name-'+esc(team.name_color||"white")+' '+(window.ACS8Cosmetics?.classFor(team.name_style)||"")+'">'+esc(team.name)+'</h2><p>Perfil oficial da equipe na Liga Amenduin.</p></div></div>';
    $("#teamProfileModal").classList.add("open");
  }
  function openTeamEditor(id){
    const team=cloudTeams.find(t=>t.id===id);if(!team)return;
    ensureTeamModal();
    const frame=(team.frame_color||"blue"),name=(team.name_color||"blue");
    $("#teamProfileContent").innerHTML='<div class="modal-head"><div><span class="eyebrow">TEAM CUSTOMIZATION</span><h2>PERSONALIZAR EQUIPE</h2></div><button class="icon-button" data-team-close>×</button></div>'+
      '<form id="teamEditForm" class="team-edit-form"><label class="field">NOME<input name="name" maxlength="40" required value="'+esc(team.name)+'"></label><label class="field">TAG<input name="tag" maxlength="6" value="'+esc(team.tag||"")+'"></label>'+
      '<label class="field">FOTO DA EQUIPE (PNG/JPG)<input name="logo" type="file" accept="image/png,image/jpeg"></label><label class="field">MOLDURA<select name="frame">'+["blue","red","green","yellow"].map(v=>'<option value="'+v+'" '+(frame===v?"selected":"")+'>'+({blue:"Azul",red:"Vermelho",green:"Verde",yellow:"Amarelo"}[v])+'</option>').join("")+'</select></label>'+
      '<label class="field">COR DO NOME<select name="nameColor">'+["black","red","green","blue","white","yellow"].map(v=>'<option value="'+v+'" '+(name===v?"selected":"")+'>'+({black:"Preto",red:"Vermelho",green:"Verde",blue:"Azul",white:"Branco",yellow:"Amarelo"}[v])+'</option>').join("")+'</select></label>'+
      '<div id="teamCosmeticShop" class="cosmetic-shop-host"></div><div class="modal-actions"><button type="button" class="btn btn-ghost" data-team-close>Cancelar</button><button class="btn btn-primary" type="submit">Salvar personalização</button></div></form>';
    $("#teamProfileModal").classList.add("open");
    $("#teamEditForm").addEventListener("submit",async e=>{
      e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type="submit"]');button.disabled=true;
      try{
        const fd=new FormData(form);let logoUrl=team.logo_url||null;
        const file=fd.get("logo");if(file?.size)logoUrl=await uploadImage(file,"teams/"+team.id);
        const {error}=await supabaseClient.from("teams").update({name:String(fd.get("name")).trim(),tag:String(fd.get("tag")).trim()||null,logo_url:logoUrl,frame_color:fd.get("frame"),name_color:fd.get("nameColor")}).eq("id",team.id);
        if(error)throw error;
        $("#teamProfileModal").classList.remove("open");notify("Perfil da equipe atualizado.");await loadTeamsData();
      }catch(err){notify("Falha ao atualizar a equipe: "+(err?.message||"erro"));}
      finally{button.disabled=false;}
    });
    window.ACS8Cosmetics?.renderEditor("team",team.id,$("#teamCosmeticShop"));
  }

  // Tournament bracket builder: create every match box first, connect result ports, then seed initial slots.
  let board={version:3,nodes:[],edges:[]},approvedTeams=[],boardStageId=null,pendingOutput=null,selectedTeamId=null,saveTimer=null,boardBusy=false,suppressTrayClick=false,dragState=null,connectionDrag=null,suppressConnectorClick=false,bracketRows=[],groupStandings=new Map(),boardLoaded=false;
  const canvas=()=>$("#tournamentBoardCanvas");
  const nodeById=id=>board.nodes.find(n=>n.id===id);
  const teamById=id=>approvedTeams.find(t=>t.id===id)||cloudTeams.find(t=>t.id===id)||{id,name:"Equipe"};
  const rowForNode=id=>{
    const node=nodeById(id);
    return bracketRows.find(r=>r.config?.board_node_id===id||r.id===node?.bracketId||r.id===id)||null;
  };
  const incomingFor=(nodeId,slot)=>board.edges.find(e=>e.to===nodeId&&e.slot===slot)||null;
  const roundRobinPairs=ids=>{
    const list=[...ids];if(list.length%2)list.push(null);
    const fixtures=[],count=list.length;
    for(let round=1;round<count;round++){
      for(let i=0;i<count/2;i++){
        const teamA=list[i],teamB=list[count-1-i];
        if(teamA&&teamB)fixtures.push({teamA,teamB,round});
      }
      list.splice(1,0,list.pop());
    }
    return fixtures;
  };
  function rebuildGroupFixtures(group){
    const oldFixtures=group.fixtures||[];
    const previous=new Map(oldFixtures.map(f=>[[f.teamA,f.teamB].sort().join(":"),f]));
    const kept=new Set();
    group.fixtures=roundRobinPairs(group.teamIds||[]).map(f=>{
      const old=previous.get([f.teamA,f.teamB].sort().join(":"));
      const id=old?.id||old?.bracketId||uuid();
      const bracketId=old?.bracketId||id;
      kept.add(bracketId);
      return {...old,...f,id,bracketId,schedule:old?.schedule||f.schedule};
    });
    clearScheduleReferences(oldFixtures.map(f=>f.bracketId||f.id).filter(id=>id&&!kept.has(id)));
  }
  function normalizeBoard(){
    if(!board||typeof board!=="object")board={version:3,nodes:[],edges:[]};
    if(!Array.isArray(board.nodes))board.nodes=[];
    if(!Array.isArray(board.edges))board.edges=[];
    const originalNodes=board.nodes;
    board.nodes=originalNodes.map((node,index)=>{
      const next={...node};
      if(next.type==="solo")next.type="match";
      if(next.type==="group"){
        next.name=next.name||("Grupo "+String.fromCharCode(65+originalNodes.filter(n=>n.type==="group").indexOf(node)));
        next.teamIds=Array.isArray(next.teamIds)?[...new Set(next.teamIds.filter(Boolean))]:[];
        next.fixtures=Array.isArray(next.fixtures)?next.fixtures:[];
        if(!next.fixtures.length&&next.teamIds.length>1)rebuildGroupFixtures(next);
      }else{
        next.type="match";
        next.slots=next.slots&&typeof next.slots==="object"
          ?{A:next.slots.A||null,B:next.slots.B||null}
          :{A:next.teamIds?.[0]||null,B:next.teamIds?.[1]||null};
      }
      next.x=Number.isFinite(Number(next.x))?Number(next.x):70+(index%4)*390;
      next.y=Number.isFinite(Number(next.y))?Number(next.y):70+Math.floor(index/4)*260;
      return next;
    });
    board.version=3;
  }
  async function loadBoard(){
    if(!supabaseClient)return;
    $("#boardSaveState").textContent="Carregando estrutura...";
    const [teamsRes,docRes,stageRes,rowsRes]=await Promise.all([
      supabaseClient.from("tournament_registrations").select("team_id,teams(id,name,tag,logo_url,frame_color,name_color)").eq("tournament_id",tid).eq("status","approved"),
      supabaseClient.from("tournament_board_documents").select("board_json,updated_at").eq("tournament_id",tid).maybeSingle(),
      supabaseClient.from("tournament_stages").select("id,name,stage_order").eq("tournament_id",tid).eq("name","Quadro personalizado").maybeSingle(),
      supabaseClient.from("tournament_bracket_nodes").select("*").eq("tournament_id",tid)
    ]);
    if(teamsRes.error){$("#boardSaveState").textContent="Erro ao carregar equipes: "+teamsRes.error.message;return;}
    if(docRes.error){$("#boardSaveState").textContent="Erro ao carregar o quadro: "+docRes.error.message;return;}
    if(stageRes.error){$("#boardSaveState").textContent="Erro ao carregar a fase: "+stageRes.error.message;return;}
    if(rowsRes.error){$("#boardSaveState").textContent="Erro ao carregar resultados: "+rowsRes.error.message;return;}
    approvedTeams=(teamsRes.data||[]).map(r=>r.teams).filter(Boolean);
    board=docRes.data?.board_json||{version:3,nodes:[],edges:[]};
    normalizeBoard();
    boardStageId=stageRes.data?.id||null;
    bracketRows=(rowsRes.data||[]).filter(row=>!boardStageId||row.stage_id===boardStageId);
    groupStandings=new Map();
    if(boardStageId){
      const [groupsRes,standingsRes]=await Promise.all([
        supabaseClient.from("tournament_groups").select("*").eq("stage_id",boardStageId).order("sort_order"),
        supabaseClient.from("tournament_standings").select("group_id,team_id,played,wins,draws,losses,points,maps_for,maps_against,rounds_for,rounds_against,rank").eq("stage_id",boardStageId).order("rank")
      ]);
      if(groupsRes.error){$("#boardSaveState").textContent="Erro ao carregar grupos: "+groupsRes.error.message;return;}
      if(standingsRes.error){$("#boardSaveState").textContent="Erro ao carregar classificação: "+standingsRes.error.message;return;}
      const savedGroups=new Map((groupsRes.data||[]).map(group=>[group.id,group]));
      board.nodes.filter(node=>node.type==="group").forEach(group=>{
        const saved=savedGroups.get(group.id);
        if(saved)group.name=saved.name||group.name;
        if(!group.fixtures.length&&group.teamIds.length>1)rebuildGroupFixtures(group);
      });
      (standingsRes.data||[]).forEach(row=>{
        if(!groupStandings.has(row.group_id))groupStandings.set(row.group_id,[]);
        groupStandings.get(row.group_id).push(row);
      });
    }
    selectedTeamId=null;pendingOutput=null;boardLoaded=true;
    renderBoard();
    $("#boardSaveState").textContent=docRes.data?.updated_at
      ?"Última edição: "+new Date(docRes.data.updated_at).toLocaleString("pt-BR")
      :"Crie grupos e partidas, conecte os caminhos e distribua as equipes.";
    if(typeof window.ACS5_REFRESH_BRACKET_CHOICES==="function")await window.ACS5_REFRESH_BRACKET_CHOICES();
  }
  function nodeLabel(node){
    if(node?.type==="group")return node.name||"Fase de grupos";
    const index=board.nodes.filter(n=>n.type!=="group").indexOf(node)+1;
    return node.label||("PARTIDA "+String(index).padStart(2,"0"));
  }
  function resultLabel(result){
    return result==="winner"?"Vencedor":result==="loser"?"Perdedor":String(result||"").replace("place_","")+"º lugar";
  }

  function clearScheduleReferences(matchIds){
    const removed=new Set(matchIds||[]);
    if(!removed.size)return;
    board.nodes.forEach(node=>{
      const matches=node.type==="group"?(node.fixtures||[]):[node];
      matches.forEach(item=>{
        const schedule=item.schedule;
        if(schedule?.mode!=="after")return;
        const dependencies=Array.isArray(schedule.afterMatchIds)
          ?schedule.afterMatchIds
          :(schedule.afterMatchId?[schedule.afterMatchId]:[]);
        const kept=dependencies.filter(id=>!removed.has(id));
        if(kept.length!==dependencies.length){
          item.schedule=kept.length?{mode:"after",afterMatchIds:kept}:{mode:"none"};
        }
      });
    });
  }
  function groupRows(group){
    return bracketRows.filter(row=>row.bracket_side==="groups"&&(row.group_id===group.id||row.config?.group_node_id===group.id));
  }
  function groupHasResults(group){
    return groupRows(group).some(row=>row.match_id||row.status==="completed");
  }
  function groupIsComplete(group){
    const fixtures=group.fixtures||[];
    if(!fixtures.length)return false;
    return fixtures.every(f=>{
      const row=bracketRows.find(item=>item.id===(f.bracketId||f.id));
      return row?.status==="completed"&&!!row.winner_team_id;
    });
  }
  function groupPlacementTeam(group,position){
    if(!groupIsComplete(group))return null;
    return (groupStandings.get(group.id)||[]).find(row=>Number(row.rank)===Number(position))?.team_id||null;
  }
  function sourceToken(edge){
    if(!edge)return "";
    const source=nodeById(edge.from);
    if(source?.type==="group")return "group:"+edge.from+":"+edge.result;
    return "match:"+edge.from+":"+edge.result;
  }
  function resolveEdgeTeam(edge){
    if(!edge)return null;
    const source=nodeById(edge.from);
    if(!source)return null;
    if(source.type==="group"){
      const position=String(edge.result||"").match(/^place_(\d+)$/);
      return position?groupPlacementTeam(source,Number(position[1])):null;
    }
    const row=rowForNode(source.id);
    if(!row||row.status!=="completed"||!row.winner_team_id)return null;
    if(edge.result==="winner")return row.winner_team_id;
    if(edge.result==="loser"){
      if(row.winner_team_id===row.team_a_id)return row.team_b_id||null;
      if(row.winner_team_id===row.team_b_id)return row.team_a_id||null;
    }
    return null;
  }
  function sourceLabel(node,slot){
    const edge=incomingFor(node.id,slot);
    if(edge){
      const source=nodeById(edge.from);
      const sourceName=source?.type==="group"?(source.name||"grupo"):nodeLabel(source);
      const resolved=resolveEdgeTeam(edge);
      return resolved
        ?teamById(resolved).name+" · "+resultLabel(edge.result)+" de "+sourceName
        :"Aguardando "+resultLabel(edge.result).toLowerCase()+" de "+sourceName;
    }
    const teamId=node.slots?.[slot];
    return teamId?teamById(teamId).name:"Escolha quem entra nesta vaga";
  }
  function canUseSource(from,result,to,slot){
    if(from===to)return false;
    const occupiedOutput=board.edges.some(edge=>
      edge.from===from&&edge.result===result&&!(edge.to===to&&edge.slot===slot)
    );
    if(occupiedOutput)return false;
    const previous=board.edges.filter(edge=>!(edge.to===to&&edge.slot===slot));
    const targetSeen=new Set();
    const reaches=(current,targetId)=>{
      if(current===targetId)return true;
      if(targetSeen.has(current))return false;
      targetSeen.add(current);
      return previous.filter(edge=>edge.from===current).some(edge=>reaches(edge.to,targetId));
    };
    return !reaches(to,from);
  }
  function matchSourceOptions(node,slot){
    const currentEdge=incomingFor(node.id,slot);
    const selected=currentEdge?sourceToken(currentEdge):(node.slots?.[slot]?"team:"+node.slots[slot]:"");
    const options=['<option value="">Escolha uma equipe ou colocação...</option>'];
    const lockedByGroup=new Set(board.nodes.filter(item=>item.type==="group")
      .flatMap(group=>group.teamIds||[]));
    const usedInOtherSlot=new Set();
    board.nodes.filter(item=>item.type!=="group").forEach(other=>{
      ["A","B"].forEach(otherSlot=>{
        if(other.id===node.id&&otherSlot===slot)return;
        const edge=incomingFor(other.id,otherSlot);
        const resolved=edge?resolveEdgeTeam(edge):null;
        if(resolved)usedInOtherSlot.add(resolved);
        else if(!edge&&other.slots?.[otherSlot])usedInOtherSlot.add(other.slots[otherSlot]);
      });
    });
    approvedTeams.forEach(team=>{
      const value="team:"+team.id;
      if((lockedByGroup.has(team.id)||usedInOtherSlot.has(team.id))&&selected!==value)return;
      options.push('<option value="'+esc(value)+'" '+(selected===value?"selected":"")+'>'+esc(team.name)+' · equipe direta</option>');
    });
    board.nodes.filter(item=>item.type==="group").forEach(group=>{
      const count=Math.max(2,Math.min(8,(group.teamIds||[]).length||2));
      for(let position=1;position<=count;position++){
        const value="group:"+group.id+":place_"+position;
        const edgeAlreadyUsed=board.edges.some(edge=>edge.from===group.id&&edge.result==="place_"+position&&!(edge.to===node.id&&edge.slot===slot));
        if(edgeAlreadyUsed&&selected!==value)continue;
        options.push('<option value="'+esc(value)+'" '+(selected===value?"selected":"")+'>'+position+'º lugar · '+esc(group.name||"grupo")+'</option>');
      }
    });
    return options.join("");
  }
  function bracketNodeLabel(node){
    if(!node)return "partida removida";
    const lane=node.bracketLane==="upper"?"Upper Bracket":
      node.bracketLane==="lower"?"Lower Bracket":
      node.bracketLane==="final"?"Final":"Faixa a definir";
    const round=node.bracketLane==="final"?"":(" · Rodada "+(Number(node.bracketRound)||"?"));
    return lane+round+" · "+nodeLabel(node);
  }
  function matchSlotEditor(node,slot){
    const row=rowForNode(node.id);
    const slotLocked=["completed","live"].includes(row?.status);
    const edge=incomingFor(node.id,slot);
    if(edge){
      const source=nodeById(edge.from);
      const origin=source?.type==="group"
        ?resultLabel(edge.result)+" do "+(source.name||"grupo")
        :resultLabel(edge.result)+" de "+bracketNodeLabel(source);
      return '<div class="structured-match-slot structured-match-slot-linked"><span>VAGA '+slot+' · PREENCHIDA POR CONEXÃO</span>'+
        '<div class="structured-match-linked-team">'+esc(sourceLabel(node,slot))+'</div>'+
        '<small>Origem: '+esc(origin)+'. Configure a conexão na saída da partida anterior.</small></div>';
    }
    return '<label class="structured-match-slot"><span>VAGA '+slot+' · EQUIPE / GRUPO</span><select data-match-source data-node-id="'+esc(node.id)+'" data-match-slot="'+slot+'" '+(slotLocked?"disabled":"")+'>'+
      matchSourceOptions(node,slot)+'</select><small>'+esc(sourceLabel(node,slot))+'</small></label>';
  }
  function hasPersistedBracketPosition(node){
    if(!node||node.type==="group")return false;
    if(node.bracketLane==="final")return true;
    return ["upper","lower"].includes(node.bracketLane)&&
      Number.isInteger(Number(node.bracketRound))&&Number(node.bracketRound)>0;
  }
  function canRouteOutput(from,result,to,slot){
    if(from===to)return false;
    if(!hasPersistedBracketPosition(nodeById(from))||!hasPersistedBracketPosition(nodeById(to)))return false;
    const withoutCurrent=board.edges.filter(edge=>!(edge.from===from&&edge.result===result));
    if(withoutCurrent.some(edge=>edge.to===to&&edge.slot===slot))return false;
    const target=nodeById(to);
    if(!target||target.type==="group")return false;
    const targetRow=rowForNode(to);
    if(["completed","live"].includes(targetRow?.status))return false;
    const visited=new Set();
    const reaches=(current,targetId)=>{
      if(current===targetId)return true;
      if(visited.has(current))return false;
      visited.add(current);
      return withoutCurrent.filter(edge=>edge.from===current).some(edge=>reaches(edge.to,targetId));
    };
    return !reaches(to,from);
  }
  function routeTargetOptions(node,result){
    const current=board.edges.find(edge=>edge.from===node.id&&edge.result===result);
    const selected=current?current.to+":"+current.slot:"";
    const options=['<option value="">'+(hasPersistedBracketPosition(node)?"Sem destino configurado":"Defina faixa e rodada antes de conectar")+'</option>'];
    if(!hasPersistedBracketPosition(node))return options.join("");
    board.nodes.filter(item=>item.type!=="group"&&item.id!==node.id&&hasPersistedBracketPosition(item)).forEach(target=>{
      ["A","B"].forEach(slot=>{
        const value=target.id+":"+slot;
        if(!canRouteOutput(node.id,result,target.id,slot)&&selected!==value)return;
        if(target.slots?.[slot]&&selected!==value)return;
        options.push('<option value="'+esc(value)+'" '+(selected===value?"selected":"")+'>'+
          esc(bracketNodeLabel(target))+' · Vaga '+slot+'</option>');
      });
    });
    return options.join("");
  }
  function structuredMatchCard(node){
    const row=rowForNode(node.id);
    const status=row?.status==="completed"?"CONCLUÍDA":row?.status==="live"?"EM ANDAMENTO":row?.status==="ready"?"PRONTA":"AGUARDANDO";
    const routeLocked=(result)=>{
      const edge=board.edges.find(item=>item.from===node.id&&item.result===result);
      const targetRow=edge?rowForNode(edge.to):null;
      return !hasPersistedBracketPosition(node)||
        ["completed","live"].includes(row?.status)||["completed","live"].includes(targetRow?.status);
    };
    const lane=node.bracketLane||"";
    const round=Number(node.bracketRound)||0;
    const laneOptions=[
      '<option value="" '+(!lane?"selected":"")+' disabled>Escolha a faixa</option>',
      '<option value="upper" '+(lane==="upper"?"selected":"")+'>Upper Bracket</option>',
      '<option value="lower" '+(lane==="lower"?"selected":"")+'>Lower Bracket</option>',
      '<option value="final" '+(lane==="final"?"selected":"")+'>Final</option>'
    ].join("");
    const roundOptions=[
      '<option value="" '+(!round?"selected":"")+' disabled>Escolha a rodada</option>',
      ...Array.from({length:12},(_,i)=>i+1).map(value=>
        '<option value="'+value+'" '+(round===value?"selected":"")+'>Rodada '+value+'</option>')
    ].join("");
    const winnerEdge=board.edges.find(edge=>edge.from===node.id&&edge.result==="winner");
    const loserEdge=board.edges.find(edge=>edge.from===node.id&&edge.result==="loser");
    const winnerDest=winnerEdge?nodeLabel(nodeById(winnerEdge.to))+" · vaga "+winnerEdge.slot:"Sem destino definido";
    const loserDest=loserEdge?nodeLabel(nodeById(loserEdge.to))+" · vaga "+loserEdge.slot:"Sem destino definido";
    return '<article class="structured-match-card" data-structured-match="'+esc(node.id)+'">'+
      '<header class="structured-match-head"><div><b>'+esc(nodeLabel(node))+'</b><span>'+status+'</span></div>'+
      '<button type="button" class="btn btn-danger btn-small" data-delete-board-node="'+esc(node.id)+'" title="Remover partida">×</button></header>'+
      '<div class="structured-match-classification">'+
        '<label><span>FAIXA</span><select data-match-lane data-node-id="'+esc(node.id)+'">'+laneOptions+'</select></label>'+
        '<label><span>RODADA</span><select data-match-round data-node-id="'+esc(node.id)+'" '+(lane==="final"?"disabled":"")+'>'+roundOptions+'</select></label>'+
      '</div>'+
      '<div class="structured-match-slots">'+matchSlotEditor(node,"A")+matchSlotEditor(node,"B")+'</div>'+
      (row?.winner_team_id?'<p class="structured-match-result">Vencedor: <b>'+esc(teamById(row.winner_team_id).name)+'</b></p>':"")+
      '<div class="structured-match-routing">'+
        '<label><span>DESTINO DO VENCEDOR</span><select data-match-route data-node-id="'+esc(node.id)+'" data-route-result="winner" '+(routeLocked("winner")?"disabled":"")+'>'+routeTargetOptions(node,"winner")+'</select><small>'+(winnerEdge?"→ "+esc(bracketNodeLabel(nodeById(winnerEdge.to)))+" · Vaga "+winnerEdge.slot:"Sem destino conectado")+'</small></label>'+
        '<label><span>DESTINO DO PERDEDOR</span><select data-match-route data-node-id="'+esc(node.id)+'" data-route-result="loser" '+(routeLocked("loser")?"disabled":"")+'>'+routeTargetOptions(node,"loser")+'</select><small>'+(loserEdge?"→ "+esc(bracketNodeLabel(nodeById(loserEdge.to)))+" · Vaga "+loserEdge.slot:"Sem destino conectado")+'</small></label>'+
      '</div></article>';
  }
  function organizerGroupCard(group){
    const standings=groupStandings.get(group.id)||[];
    const fixtures=group.fixtures||[];
    const complete=groupIsComplete(group);
    const teams=(group.teamIds||[]).map(id=>{
      const team=teamById(id);
      return '<div class="structured-group-team"><b>'+esc(team.name)+'</b><button type="button" data-remove-group-team="'+esc(id)+'" data-group-id="'+esc(group.id)+'" '+(groupHasResults(group)?"disabled":"")+' title="Remover">×</button></div>';
    }).join("");
    const available=approvedTeams.filter(team=>!(group.teamIds||[]).includes(team.id));
    const addOptions=available.map(team=>'<option value="'+esc(team.id)+'">'+esc(team.name)+'</option>').join("");
    const table=standings.length
      ?'<div class="structured-group-standings"><div><b>#</b><b>Equipe</b><b>J</b><b>V</b><b>P</b></div>'+
        standings.map(row=>'<div><b>'+esc(row.rank??"—")+'</b><span>'+esc(teamById(row.team_id).name)+'</span><span>'+Number(row.played||0)+'</span><span>'+Number(row.wins||0)+'</span><strong>'+Number(row.points||0)+'</strong></div>').join("")+'</div>'
      :'<p class="structured-group-muted">A classificação aparece quando os resultados forem registrados.</p>';
    const fixturesSummary=fixtures.length
      ?'<details class="structured-group-fixtures"><summary>Confrontos gerados automaticamente · '+fixtures.length+'</summary><div>'+
        fixtures.map((fixture,index)=>{
          const fixtureRow=bracketRows.find(item=>item.id===(fixture.bracketId||fixture.id));
          return '<div><span>R'+Number(fixture.round||1)+' · J'+(index+1)+'</span><b>'+esc(teamById(fixture.teamA).name)+'</b><i>×</i><b>'+esc(teamById(fixture.teamB).name)+'</b><small>'+(fixtureRow?.status==="completed"?"Concluída":"Pendente")+'</small></div>';
        }).join("")+'</div></details>'
      :'';
    const qualifierCount=Math.max(2,Math.min(8,(group.teamIds||[]).length||2));
    const connected=board.edges.filter(edge=>edge.from===group.id&&/^place_[1-8]$/.test(edge.result||""));
    const qualifierMarkup=connected.length
      ?connected.sort((a,b)=>Number(a.result.slice(6))-Number(b.result.slice(6))).map(edge=>
        '<span class="structured-group-qualifier" data-group-output="'+esc(group.id+":"+edge.result)+'">'+
        ordinal(edge.result)+' → '+esc(nodeLabel(nodeById(edge.to)))+' · '+edge.slot+'</span>').join("")
      :'<small class="structured-group-muted">Defina as vagas do grupo nas partidas usando os campos de origem.</small>';
    return '<article class="structured-group-card" data-organizer-group="'+esc(group.id)+'">'+
      '<header><div><small>FASE DE GRUPOS</small><b>'+esc(group.name||"Grupo")+'</b><span>'+(complete?"CONCLUÍDO":"TODOS CONTRA TODOS")+'</span></div>'+
      '<button type="button" class="btn btn-danger btn-small" data-delete-board-node="'+esc(group.id)+'">×</button></header>'+
      '<div class="structured-group-teams">'+(teams||'<small>Nenhuma equipe neste grupo.</small>')+'</div>'+
      '<div class="structured-group-add"><select data-group-team-select><option value="">Adicionar equipe...</option>'+addOptions+'</select>'+
        '<button type="button" class="btn btn-ghost btn-small" data-group-add-team="'+esc(group.id)+'" '+(!available.length||groupHasResults(group)?"disabled":"")+'>Adicionar</button></div>'+
      fixturesSummary+table+
      '<div class="structured-group-advancement"><b>CLASSIFICADOS</b>'+qualifierMarkup+'</div>'+
    '</article>';
  }
  function organizerLaneMarkup(lane,label){
    const laneNodes=board.nodes.filter(node=>node.type!=="group"&&node.bracketLane===lane);
    if(lane==="final"){
      return '<section class="structured-bracket-lane lane-final"><header><div><small>DECISÃO</small><b>FINAL</b></div>'+
        (!laneNodes.length?'<button type="button" class="btn btn-primary btn-small" data-add-final>＋ Criar final</button>':"")+'</header>'+
        '<div class="structured-final-matches">'+(laneNodes.length?laneNodes.map(structuredMatchCard).join(""):'<p class="structured-lane-empty">A partida final será criada aqui.</p>')+'</div></section>';
    }
    const maxRound=Math.max(0,...laneNodes.map(node=>Number(node.bracketRound)).filter(value=>Number.isInteger(value)&&value>0));
    const rounds=Array.from({length:maxRound},(_,index)=>index+1);
    const roundMarkup=rounds.map(round=>{
      const matches=laneNodes.filter(node=>Number(node.bracketRound)===round);
      return '<section class="structured-bracket-round"><header><b>RODADA '+round+'</b>'+
        '<button type="button" class="btn btn-ghost btn-small" data-add-match-lane="'+lane+'" data-round="'+round+'">＋ Partida</button></header>'+
        '<div class="structured-round-match-list">'+
        (matches.length?matches.map(structuredMatchCard).join(""):'<p class="structured-round-empty">Nenhuma partida cadastrada nesta rodada.</p>')+
        '</div></section>';
    }).join("");
    return '<section class="structured-bracket-lane lane-'+lane+'"><header><div><small>CHAVE ELIMINATÓRIA</small><b>'+label+'</b></div>'+
      '<button type="button" class="btn btn-ghost btn-small" data-add-round-lane="'+lane+'">＋ '+(rounds.length?"Próxima rodada":"Criar rodada 1")+'</button></header>'+
      '<div class="structured-bracket-rounds" style="--round-count:'+Math.max(1,maxRound)+'">'+roundMarkup+'</div>'+
      (!rounds.length?'<p class="structured-lane-empty">'+(laneNodes.length?"Partidas desta faixa aguardando definição da rodada.":"Nenhuma partida nesta chave.")+'</p>':"")+
      '</section>';
  }
  function organizerUnassignedMarkup(){
    const pending=board.nodes.filter(node=>node.type!=="group"&&
      (!["upper","lower","final"].includes(node.bracketLane)||
       (node.bracketLane!=="final"&&(!Number.isInteger(Number(node.bracketRound))||Number(node.bracketRound)<1))));
    if(!pending.length)return "";
    return '<section class="structured-unassigned-matches"><header><b>PARTIDAS PARA CLASSIFICAR</b><small>Escolha a faixa e a rodada de cada partida antes de salvar.</small></header>'+
      '<div>'+pending.map(structuredMatchCard).join("")+'</div></section>';
  }
  function renderBoard(){
    const groupsHost=$("#tournamentBoardGroups"),lanesHost=$("#tournamentBoardLanes");
    if(!groupsHost||!lanesHost)return;
    const groups=board.nodes.filter(node=>node.type==="group");
    groupsHost.innerHTML=groups.length?groups.map(organizerGroupCard).join(""):'<div class="structured-no-groups">Nenhum grupo criado. Use “Criar grupo” para iniciar a fase de grupos.</div>';
    lanesHost.innerHTML=organizerUnassignedMarkup()+
      organizerLaneMarkup("upper","UPPER BRACKET")+
      organizerLaneMarkup("lower","LOWER BRACKET")+
      organizerLaneMarkup("final","FINAL");
    bindBoardControls();
  }
    function validateConnection(from,result,to,slot,allowCompleted){
    const source=nodeById(from),target=nodeById(to);
    if(from===to){notify("Uma fase não pode alimentar uma vaga dela mesma.");return false;}
    if(!source||!target||target.type==="group"){notify("Partida de origem ou destino não encontrada.");return false;}
    const validResult=source.type==="group"?/^place_[1-8]$/.test(result):["winner","loser"].includes(result);
    if(!validResult||!["A","B"].includes(slot)){notify("Tipo de conexão inválido.");return false;}
    const seen=new Set();
    const reaches=(current,targetId)=>{
      if(current===targetId)return true;
      if(seen.has(current))return false;
      seen.add(current);
      return board.edges.filter(e=>e.from===current).some(e=>reaches(e.to,targetId));
    };
    if(reaches(to,from)){notify("Essa ligação criaria um ciclo no chaveamento.");return false;}
    const row=rowForNode(from);
    if(source.type!=="group"&&!allowCompleted&&row?.status==="completed"){
      notify("Esta partida já tem resultado. Não altere suas saídas.");
      return false;
    }
    return true;
  }
  function connectOutputToSlot(targetId,slot){
    if(!pendingOutput)return false;
    const from=pendingOutput.id,result=pendingOutput.result;
    if(!validateConnection(from,result,targetId,slot))return false;
    const target=nodeById(targetId);
    if(target?.slots)target.slots[slot]=null;
    board.edges=board.edges.filter(e=>!(e.to===targetId&&e.slot===slot)&&!(e.from===from&&e.result===result));
    board.edges.push({id:uuid(),from,result,to:targetId,slot});
    pendingOutput=null;selectedTeamId=null;queueSave();return true;
  }
  function setStructuredMatchSource(nodeId,slot,value){
    const node=nodeById(nodeId);if(!node)return;
    if(["completed","live"].includes(rowForNode(nodeId)?.status)){
      notify("As vagas de uma partida que já começou ou foi concluída não podem ser alteradas.");
      renderBoard();return;
    }
    const oldEdges=board.edges.filter(edge=>edge.to===nodeId&&edge.slot===slot);
    board.edges=board.edges.filter(edge=>!(edge.to===nodeId&&edge.slot===slot));
    if(!value){
      node.slots[slot]=null;queueSave();return;
    }
    if(value.startsWith("team:")){
      const teamId=value.slice(5);
      setTeamInSlot(teamId,nodeId,slot);
      if(node.slots?.[slot]!==teamId){
        board.edges.push(...oldEdges);
        renderBoard();
      }
      return;
    }
    const parts=value.split(":");
    const kind=parts[0],from=parts[1],result=parts[2];
    if(!from||!result||!validateConnection(from,result,nodeId,slot,true)){
      board.edges.push(...oldEdges);renderBoard();return;
    }
    if(board.edges.some(edge=>edge.from===from&&edge.result===result)){
      notify("Este resultado já está encaminhado para outra vaga. Remova a ligação anterior primeiro.");
      board.edges.push(...oldEdges);renderBoard();return;
    }
    node.slots[slot]=null;
    board.edges.push({id:uuid(),from,result,to:nodeId,slot});
    queueSave();
  }
  function setStructuredMatchRoute(nodeId,result,value){
    const source=nodeById(nodeId);
    if(!source||!["winner","loser"].includes(result))return;
    const sourceRow=rowForNode(nodeId);
    if(["completed","live"].includes(sourceRow?.status)){
      notify("Esta partida já começou ou foi concluída. As conexões dela estão bloqueadas.");
      renderBoard();return;
    }
    const oldEdge=board.edges.find(edge=>edge.from===nodeId&&edge.result===result)||null;
    if(oldEdge){
      const oldTargetRow=rowForNode(oldEdge.to);
      if(["completed","live"].includes(oldTargetRow?.status)){
        notify("O destino desta conexão já começou ou foi concluído. Não é possível alterar este caminho.");
        renderBoard();return;
      }
    }
    const nextEdges=board.edges.filter(edge=>!(edge.from===nodeId&&edge.result===result));
    if(value){
      const [targetId,slot]=value.split(":");
      const target=nodeById(targetId);
      if(!target||target.type==="group"||!["A","B"].includes(slot)){
        notify("Destino inválido. Escolha uma vaga A ou B de outra partida.");
        renderBoard();return;
      }
      if(!hasPersistedBracketPosition(source)||!hasPersistedBracketPosition(target)){
        notify("Defina a faixa e a rodada da partida de origem e da partida de destino antes de conectá-las.");
        renderBoard();return;
      }
      if(["completed","live"].includes(rowForNode(targetId)?.status)){
        notify("A partida de destino já começou ou foi concluída. Escolha outra partida.");
        renderBoard();return;
      }
      const occupied=nextEdges.find(edge=>edge.to===targetId&&edge.slot===slot);
      if(occupied){
        notify("A Vaga "+slot+" de "+bracketNodeLabel(target)+" já recebe outra conexão.");
        renderBoard();return;
      }
      if(target.slots?.[slot]){
        notify("A Vaga "+slot+" de "+bracketNodeLabel(target)+" já tem uma equipe direta. Remova a equipe antes de conectar.");
        renderBoard();return;
      }
      const previousEdges=board.edges;
      board.edges=nextEdges;
      const valid=validateConnection(nodeId,result,targetId,slot,true);
      board.edges=previousEdges;
      if(!valid){renderBoard();return;}
      board.edges=nextEdges;
      board.edges.push({id:uuid(),from:nodeId,result,to:targetId,slot});
      queueSave();return;
    }
    if(!oldEdge)return;
    const oldTarget=nodeById(oldEdge.to);
    board.edges=nextEdges;
    if(oldTarget?.slots)oldTarget.slots[oldEdge.slot]=null;
    queueSave();
  }
  function addStructuredMatch(lane,round){
    if(lane==="final"&&board.nodes.some(node=>node.type!=="group"&&node.bracketLane==="final")){
      notify("A partida final já existe.");return;
    }
    const node={id:uuid(),type:"match",slots:{A:null,B:null},bracketLane:lane,
      bracketRound:lane==="final"?1:Number(round)||1,x:0,y:0};
    board.nodes.push(node);queueSave();
  }
  function addStructuredRound(lane){
    const rounds=board.nodes.filter(node=>node.type!=="group"&&node.bracketLane===lane)
      .map(node=>Number(node.bracketRound)).filter(value=>Number.isInteger(value)&&value>0);
    const next=(rounds.length?Math.max(...rounds):0)+1;
    addStructuredMatch(lane,next);
  }
  function bindBoardControls(){
    $$("[data-remove-group-team]").forEach(btn=>btn.addEventListener("click",()=>{
      const group=nodeById(btn.dataset.groupId);
      if(!group||groupHasResults(group)){notify("Não é possível alterar equipes depois que o grupo já tem resultados.");return;}
      group.teamIds=group.teamIds.filter(id=>id!==btn.dataset.removeGroupTeam);
      rebuildGroupFixtures(group);queueSave();
    }));
    $$("[data-group-add-team]").forEach(btn=>btn.addEventListener("click",()=>{
      const group=nodeById(btn.dataset.groupAddTeam);
      const select=btn.closest("[data-organizer-group]")?.querySelector("[data-group-team-select]");
      if(!group||!select?.value)return;
      setTeamInGroup(select.value,group.id);
    }));
    const lanesHost=$("#tournamentBoardLanes");
    if(lanesHost&&lanesHost.dataset.addActionsBound!=="true"){
      lanesHost.dataset.addActionsBound="true";
      lanesHost.addEventListener("click",event=>{
        const button=event.target.closest("[data-add-match-lane],[data-add-round-lane],[data-add-final]");
        if(!button||!lanesHost.contains(button))return;
        event.preventDefault();
        if(button.dataset.addMatchLane){
          addStructuredMatch(button.dataset.addMatchLane,Number(button.dataset.round));
        }else if(button.dataset.addRoundLane){
          addStructuredRound(button.dataset.addRoundLane);
        }else if(button.hasAttribute("data-add-final")){
          addStructuredMatch("final",1);
        }
      });
    }
    const editorHost=$("#tournamentBoardLanes");
    if(editorHost&&editorHost.dataset.editorChangesBound!=="true"){
      editorHost.dataset.editorChangesBound="true";
      editorHost.addEventListener("change",event=>{
        const control=event.target.closest("[data-match-source],[data-match-route],[data-match-lane],[data-match-round]");
        if(!control||!editorHost.contains(control))return;
        if(control.matches("[data-match-route]")){
          setStructuredMatchRoute(control.dataset.nodeId,control.dataset.routeResult,control.value);
        }else if(control.matches("[data-match-source]")){
          setStructuredMatchSource(control.dataset.nodeId,control.dataset.matchSlot,control.value);
        }else if(control.matches("[data-match-lane]")){
          const node=nodeById(control.dataset.nodeId);if(!node)return;
          if(["completed","live"].includes(rowForNode(node.id)?.status)){
            notify("Não altere a faixa de uma partida que já começou ou foi concluída.");renderBoard();return;
          }
          node.bracketLane=control.value||null;
          if(node.bracketLane==="final")node.bracketRound=1;
          queueSave();
        }else if(control.matches("[data-match-round]")){
          const node=nodeById(control.dataset.nodeId);if(!node)return;
          if(["completed","live"].includes(rowForNode(node.id)?.status)){
            notify("Não altere a rodada de uma partida que já começou ou foi concluída.");renderBoard();return;
          }
          node.bracketRound=control.value?Number(control.value):null;
          queueSave();
        }
      });
    }
    $$("[data-delete-board-node]").forEach(btn=>btn.addEventListener("click",()=>{
      const id=btn.dataset.deleteBoardNode,node=nodeById(id),row=rowForNode(id);
      if(row?.match_id||row?.status==="completed"||(node?.type==="group"&&groupHasResults(node))){
        notify("Não é possível remover uma partida ou grupo que já possui resultados registrados.");return;
      }
      if(!confirm(node?.type==="group"?"Remover este grupo e seus confrontos ainda não disputados?":"Remover esta partida e as conexões ligadas a ela?"))return;
      const removedMatchIds=node?.type==="group"?(node.fixtures||[]).map(f=>f.bracketId||f.id):[id];
      clearScheduleReferences(removedMatchIds);
      board.nodes=board.nodes.filter(n=>n.id!==id);
      board.edges=board.edges.filter(e=>e.from!==id&&e.to!==id);
      queueSave();
    }));
  }
    function setTeamInGroup(teamId,groupId){
    const group=nodeById(groupId);if(!group||group.type!=="group")return;
    if(groupHasResults(group)){notify("Este grupo já possui resultados. Não é possível alterar sua composição.");return;}
    const oldGroup=board.nodes.find(n=>n.type==="group"&&n.id!==groupId&&(n.teamIds||[]).includes(teamId));
    if(oldGroup&&groupHasResults(oldGroup)){notify("O time já está em um grupo com partidas concluídas.");return;}
    const oldMatch=board.nodes.find(n=>n.type!=="group"&&["A","B"].some(slot=>n.slots?.[slot]===teamId));
    if(oldMatch){
      const oldRow=rowForNode(oldMatch.id);
      if(oldRow?.match_id||oldRow?.status==="completed"){notify("O time já participa de uma partida concluída.");return;}
    }
    board.nodes.filter(n=>n.type==="group"&&n.id!==groupId).forEach(n=>{
      n.teamIds=(n.teamIds||[]).filter(id=>id!==teamId);rebuildGroupFixtures(n);
    });
    board.nodes.filter(n=>n.type!=="group").forEach(n=>{
      ["A","B"].forEach(slot=>{if(n.slots?.[slot]===teamId)n.slots[slot]=null;});
    });
    if(!group.teamIds.includes(teamId))group.teamIds.push(teamId);
    rebuildGroupFixtures(group);selectedTeamId=null;pendingOutput=null;queueSave();
  }
  function setTeamInSlot(teamId,nodeId,slot){
    const node=nodeById(nodeId);if(!node||incomingFor(nodeId,slot))return;
    if(["completed","live"].includes(rowForNode(nodeId)?.status)){
      notify("Não altere as equipes de uma partida que já começou ou foi concluída.");return;
    }
    const oldGroup=board.nodes.find(n=>n.type==="group"&&(n.teamIds||[]).includes(teamId));
    if(oldGroup&&groupHasResults(oldGroup)){notify("O time está em uma fase de grupos com resultados concluídos.");return;}
    const existingAssignment=board.nodes.filter(match=>match.type!=="group").flatMap(match=>
      ["A","B"].map(matchSlot=>({match,matchSlot,edge:incomingFor(match.id,matchSlot)}))
    ).find(({match,matchSlot,edge})=>{
      if(match.id===nodeId&&matchSlot===slot)return false;
      if(edge)return resolveEdgeTeam(edge)===teamId;
      return match.slots?.[matchSlot]===teamId;
    });
    if(existingAssignment){
      const previous=existingAssignment.edge?nodeById(existingAssignment.edge.from):null;
      const location=previous
        ?"a Vaga "+existingAssignment.matchSlot+" de "+bracketNodeLabel(existingAssignment.match)+" (vinda de "+bracketNodeLabel(previous)+")"
        :"a Vaga "+existingAssignment.matchSlot+" de "+bracketNodeLabel(existingAssignment.match);
      notify("Esta equipe já está atribuída a "+location+". Não é possível duplicá-la.");
      return;
    }
    if(oldGroup){oldGroup.teamIds=oldGroup.teamIds.filter(id=>id!==teamId);rebuildGroupFixtures(oldGroup);}
    node.slots[slot]=teamId;selectedTeamId=null;pendingOutput=null;queueSave();
  }
  function startConnectionDrag(e,payload){
    if(e.button!==0)return;
    e.preventDefault();
    connectionDrag={...payload,startX:e.clientX,startY:e.clientY,clientX:e.clientX,clientY:e.clientY,moved:false};
    const move=ev=>{
      if(!connectionDrag)return;
      if(Math.abs(ev.clientX-connectionDrag.startX)+Math.abs(ev.clientY-connectionDrag.startY)>7)connectionDrag.moved=true;
      connectionDrag.clientX=ev.clientX;connectionDrag.clientY=ev.clientY;drawWires();
    };
    const up=ev=>{
      document.removeEventListener("pointermove",move);document.removeEventListener("pointerup",up);
      const state=connectionDrag;connectionDrag=null;
      if(!state?.moved){drawWires();return;}
      const target=document.elementFromPoint(ev.clientX,ev.clientY)?.closest("[data-connect-in]");
      if(target){
        pendingOutput={id:state.id,result:state.result};
        if(connectOutputToSlot(target.dataset.nodeId,target.dataset.connectIn)){
          suppressConnectorClick=true;
          setTimeout(()=>{suppressConnectorClick=false;},0);
        }
      }else{
        pendingOutput={id:state.id,result:state.result};
        renderBoard();
        $("#boardSaveState").textContent="Solte a seta sobre uma vaga A/B. A saída também ficou selecionada para conexão por clique.";
      }
      drawWires();
    };
    document.addEventListener("pointermove",move);document.addEventListener("pointerup",up);
  }
  function startBoardDrag(e,payload){
    if(e.button!==0)return;
    dragState={...payload,startX:e.clientX,startY:e.clientY,moved:false};
    const move=ev=>{
      if(!dragState)return;
      if(Math.abs(ev.clientX-dragState.startX)+Math.abs(ev.clientY-dragState.startY)>7)dragState.moved=true;
    };
    const up=ev=>{
      document.removeEventListener("pointermove",move);document.removeEventListener("pointerup",up);
      const state=dragState;dragState=null;
      if(!state||!state.moved)return;
      if(state.kind==="team"){
        suppressTrayClick=true;
        setTimeout(()=>{suppressTrayClick=false;},0);
        const groupTarget=document.elementFromPoint(ev.clientX,ev.clientY)?.closest("[data-group-drop]");
        if(groupTarget){setTeamInGroup(state.teamId,groupTarget.dataset.groupId);return;}
        const target=document.elementFromPoint(ev.clientX,ev.clientY)?.closest("[data-team-slot]");
        if(!target){notify("Solte o time em uma vaga inicial A/B ou dentro de um grupo.");return;}
        setTeamInSlot(state.teamId,target.dataset.nodeId,target.dataset.teamSlot);
      }else if(state.kind==="node"){
        const node=nodeById(state.nodeId);if(!node)return;
        const r=canvas().getBoundingClientRect();
        node.x=Math.max(10,ev.clientX-r.left+canvas().scrollLeft-120);
        node.y=Math.max(10,ev.clientY-r.top+canvas().scrollTop-25);queueSave();
      }
    };
    document.addEventListener("pointermove",move);document.addEventListener("pointerup",up);
  }
  function addGroupNode(){
    const groups=board.nodes.filter(n=>n.type==="group");
    const usedNames=new Set(groups.map(group=>String(group.name||"").trim().toLocaleLowerCase("pt-BR")));
    let letter=0,name="";
    do{
      name=letter<26?"Grupo "+String.fromCharCode(65+letter):"Grupo "+(letter+1);
      letter++;
    }while(usedNames.has(name.toLocaleLowerCase("pt-BR")));
    const index=groups.length;
    const group={id:uuid(),type:"group",name,teamIds:[],fixtures:[],x:65+(index%3)*430,y:620+Math.floor(index/3)*430};
    board.nodes.push(group);selectedTeamId=null;pendingOutput=null;queueSave();
  }
  function addMatchNode(lane,round){
    addStructuredMatch(lane||"upper",Number(round)||1);
  }
  function nodeRound(id,seen){
    if(nodeById(id)?.type==="group")return 0;
    const visited=seen||new Set();
    if(visited.has(id))return 1;
    visited.add(id);
    const incoming=board.edges.filter(e=>e.to===id);
    if(!incoming.length)return 1;
    return Math.max(...incoming.map(e=>nodeRound(e.from,new Set(visited))))+1;
  }
  async function syncBracketRows(){
    const games=board.nodes.filter(n=>n.type!=="group");
    games.forEach(node=>{node.bracketId=node.bracketId||node.id;});
    const configuredGames=games.filter(node=>
      ["upper","lower","final"].includes(node.bracketLane)&&
      (node.bracketLane==="final"||Number.isInteger(Number(node.bracketRound))&&Number(node.bracketRound)>0)
    );
    const groups=board.nodes.filter(n=>n.type==="group");
    if(!games.length&&!groups.length&&!boardStageId)return;
    if(!boardStageId){
      const {data:last,error:lastError}=await supabaseClient.from("tournament_stages").select("stage_order").eq("tournament_id",tid).order("stage_order",{ascending:false}).limit(1);
      if(lastError)throw lastError;
      const {data,error}=await supabaseClient.from("tournament_stages").insert({
        tournament_id:tid,stage_order:Number(last?.[0]?.stage_order||0)+1,name:"Quadro personalizado",
        format:"single_elimination",status:"draft",config:{editor:"custom_board",version:3}
      }).select("id").single();
      if(error)throw error;boardStageId=data.id;
    }
    const [existingRes,groupRes]=await Promise.all([
      supabaseClient.from("tournament_bracket_nodes").select("*").eq("stage_id",boardStageId),
      supabaseClient.from("tournament_groups").select("*").eq("stage_id",boardStageId)
    ]);
    if(existingRes.error)throw existingRes.error;
    if(groupRes.error)throw groupRes.error;
    const existingStageRows=existingRes.data||[];
    const existingRows=existingStageRows.filter(row=>row.bracket_side!=="groups");
    const existingGroupRows=existingStageRows.filter(row=>row.bracket_side==="groups");
    const existingGroups=groupRes.data||[];
    bracketRows=existingStageRows;
    const groupIds=new Set(groups.map(group=>group.id));
    let nextGroupOrder=Math.max(0,...existingGroups.map(group=>Number(group.sort_order)||0))+1;
    const groupRecords=groups.map((group,index)=>{
      const saved=existingGroups.find(item=>item.id===group.id);
      const sortOrder=Number(saved?.sort_order)||nextGroupOrder++;
      group.sortOrder=sortOrder;
      return {
        id:group.id,stage_id:boardStageId,name:group.name||("Grupo "+String.fromCharCode(65+index)),
        sort_order:sortOrder,config:{board_node_id:group.id,team_ids:group.teamIds||[]}
      };
    });
    const groupUpsert=groupRecords.length
      ?await supabaseClient.from("tournament_groups").upsert(groupRecords,{onConflict:"id"})
      :{error:null};
    if(groupUpsert.error)throw groupUpsert.error;

    const rows=[];
    configuredGames.forEach(node=>{
      node.bracketId=node.bracketId||node.id;
      const incomingA=incomingFor(node.id,"A"),incomingB=incomingFor(node.id,"B");
      const current=existingRows.find(row=>row.id===node.bracketId);
      const sourceTeam=edge=>{
        if(!edge)return null;
        const sourceNode=nodeById(edge.from);
        if(sourceNode?.type==="group"){
          const match=String(edge.result||"").match(/^place_(\d+)$/);
          return match?groupPlacementTeam(sourceNode,Number(match[1])):null;
        }
        const sourceRow=existingRows.find(row=>row.config?.board_node_id===edge.from||row.id===sourceNode?.bracketId||row.id===edge.from);
        if(!sourceRow?.winner_team_id)return null;
        if(edge.result==="winner")return sourceRow.winner_team_id;
        if(edge.result==="loser")return sourceRow.winner_team_id===sourceRow.team_a_id?sourceRow.team_b_id:sourceRow.team_a_id;
        return null;
      };
      const teamA=incomingA?sourceTeam(incomingA):(node.slots?.A||null);
      const teamB=incomingB?sourceTeam(incomingB):(node.slots?.B||null);
      const round=Number(node.bracketRound);
      if(!Number.isInteger(round)||round<1)throw new Error("Defina a rodada de "+nodeLabel(node)+".");
      const bracketSide=node.bracketLane==="final"?"grand_final":node.bracketLane;
      const sameRound=configuredGames.filter(item=>
        item.bracketLane===node.bracketLane&&Number(item.bracketRound)===round
      );
      const matchNumber=sameRound.indexOf(node)+1;
      rows.push({
        id:node.bracketId,tournament_id:tid,stage_id:boardStageId,bracket_side:bracketSide,
        round_number:Math.max(1,round),match_number:matchNumber,team_a_id:teamA,team_b_id:teamB,
        team_a_source_node_id:incomingA&&["winner","loser"].includes(incomingA.result)?nodeById(incomingA.from)?.bracketId||incomingA.from:null,
        team_a_source_result:incomingA&&["winner","loser"].includes(incomingA.result)?incomingA.result:null,
        team_b_source_node_id:incomingB&&["winner","loser"].includes(incomingB.result)?nodeById(incomingB.from)?.bracketId||incomingB.from:null,
        team_b_source_result:incomingB&&["winner","loser"].includes(incomingB.result)?incomingB.result:null,
        match_id:current?.match_id||null,winner_team_id:current?.winner_team_id||null,
        status:current?.status==="completed"?"completed":teamA&&teamB?"ready":"pending",
        config:{board_node_id:node.id,bracket_lane:node.bracketLane,bracket_round:round}
      });
    });
    groups.forEach(group=>{
      rebuildGroupFixtures(group);
      let groupMatchIndex=0;
      (group.fixtures||[]).forEach(fixture=>{
        fixture.bracketId=fixture.bracketId||fixture.id;
        const round=Math.max(1,Number(fixture.round)||1);
        const matchNo=Number(group.sortOrder||1)*100000+(++groupMatchIndex);
        const current=existingGroupRows.find(row=>row.id===fixture.bracketId);
        rows.push({
          id:fixture.bracketId,tournament_id:tid,stage_id:boardStageId,group_id:group.id,
          bracket_side:"groups",round_number:round,match_number:matchNo,
          team_a_id:fixture.teamA,team_b_id:fixture.teamB,
          match_id:current?.match_id||null,winner_team_id:current?.winner_team_id||null,
          status:current?.status==="completed"?"completed":fixture.teamA&&fixture.teamB?"ready":"pending",
          config:{group_node_id:group.id,round}
        });
      });
    });

    const mainIds=new Set(games.map(node=>node.bracketId));
    const desiredGroups=new Map(groups.map(group=>[group.id,new Map((group.fixtures||[]).map(fixture=>[fixture.bracketId||fixture.id,fixture]))]));
    const staleMain=existingRows.filter(row=>row.config?.board_node_id&&!mainIds.has(row.id));
    const staleGroupRows=existingGroupRows.filter(row=>{
      const desired=rows.find(item=>item.bracket_side==="groups"&&item.id===row.id);
      if(!desired)return true;
      return row.round_number!==desired.round_number||
        row.match_number!==desired.match_number||
        row.team_a_id!==desired.team_a_id||
        row.team_b_id!==desired.team_b_id;
    });
    const staleGroupRecords=existingGroups.filter(group=>!groupIds.has(group.id));
    const staleHasResults=[...staleMain,...staleGroupRows].some(row=>row.match_id||["completed","live"].includes(row.status));
    if(staleHasResults)throw new Error("Há partidas antigas com resultados. Não removi esses registros.");
    const staleIds=[...staleMain,...staleGroupRows].map(row=>row.id);
    if(staleIds.length){
      const {error}=await supabaseClient.from("tournament_bracket_nodes").delete().in("id",staleIds);
      if(error)throw error;
    }
    if(staleGroupRecords.length){
      const {error}=await supabaseClient.from("tournament_groups").delete().in("id",staleGroupRecords.map(group=>group.id));
      if(error)throw error;
    }
    if(rows.length){
      const {error}=await supabaseClient.from("tournament_bracket_nodes").upsert(rows,{onConflict:"id"});
      if(error)throw error;
    }
    for(const node of configuredGames){
      const winnerEdge=board.edges.find(edge=>edge.from===node.id&&edge.result==="winner");
      const loserEdge=board.edges.find(edge=>edge.from===node.id&&edge.result==="loser");
      const configuredTarget=edge=>{
        if(!edge)return null;
        const target=nodeById(edge.to);
        if(!target||target.type==="group")return null;
        return configuredGames.some(item=>item.id===target.id)?target:null;
      };
      const winnerTarget=configuredTarget(winnerEdge);
      const loserTarget=configuredTarget(loserEdge);
      const {error}=await supabaseClient.from("tournament_bracket_nodes").update({
        next_winner_node_id:winnerTarget?(winnerTarget.bracketId||winnerTarget.id):null,
        next_winner_slot:winnerTarget?winnerEdge.slot:null,
        next_loser_node_id:loserTarget?(loserTarget.bracketId||loserTarget.id):null,
        next_loser_slot:loserTarget?loserEdge.slot:null
      }).eq("id",node.bracketId);
      if(error)throw error;
    }
    const {data:refreshed,error:refreshError}=await supabaseClient.from("tournament_bracket_nodes").select("*").eq("stage_id",boardStageId);
    if(refreshError)throw refreshError;
    bracketRows=refreshed||[];
    await refreshGroupAdvancements(false);
  }
  async function refreshGroupAdvancements(render=true){
    if(!supabaseClient||!boardStageId)return;
    const [rowsRes,standingsRes]=await Promise.all([
      supabaseClient.from("tournament_bracket_nodes").select("*").eq("stage_id",boardStageId),
      supabaseClient.from("tournament_standings").select("group_id,team_id,played,wins,draws,losses,points,maps_for,maps_against,rounds_for,rounds_against,rank").eq("stage_id",boardStageId).order("rank")
    ]);
    if(rowsRes.error)throw rowsRes.error;
    if(standingsRes.error)throw standingsRes.error;
    bracketRows=rowsRes.data||[];
    groupStandings=new Map();
    (standingsRes.data||[]).forEach(row=>{
      if(!groupStandings.has(row.group_id))groupStandings.set(row.group_id,[]);
      groupStandings.get(row.group_id).push(row);
    });
    for(const edge of board.edges.filter(item=>/^place_[1-8]$/.test(item.result||""))){
      const group=nodeById(edge.from),target=nodeById(edge.to);
      if(!group||group.type!=="group"||!target)continue;
      const teamId=groupPlacementTeam(group,Number(edge.result.slice(6)));
      const targetRow=bracketRows.find(row=>row.config?.board_node_id===target.id||row.id===target.bracketId);
      if(!targetRow)continue;
      if(targetRow.status==="completed")continue;
      const teamA=edge.slot==="A"?teamId:targetRow.team_a_id;
      const teamB=edge.slot==="B"?teamId:targetRow.team_b_id;
      if(targetRow.team_a_id===teamA&&targetRow.team_b_id===teamB)continue;
      const {error}=await supabaseClient.from("tournament_bracket_nodes").update({
        team_a_id:teamA,team_b_id:teamB,status:teamA&&teamB?"ready":"pending"
      }).eq("id",targetRow.id);
      if(error)throw error;
      targetRow.team_a_id=teamA;targetRow.team_b_id=teamB;targetRow.status=teamA&&teamB?"ready":"pending";
    }
    if(render)renderBoard();
  }
  async function refreshMatchAdvancements(render=true){
    if(!supabaseClient||!boardStageId)return;
    const {data,error}=await supabaseClient.from("tournament_bracket_nodes")
      .select("*").eq("stage_id",boardStageId);
    if(error)throw error;
    const rows=data||[];
    const findRow=node=>rows.find(row=>
      row.config?.board_node_id===node?.id||
      row.id===node?.bracketId||
      row.id===node?.id
    );
    for(const edge of board.edges.filter(item=>["winner","loser"].includes(item.result))){
      const source=nodeById(edge.from),target=nodeById(edge.to);
      if(!source||!target||source.type==="group"||target.type==="group")continue;
      const sourceRow=findRow(source),targetRow=findRow(target);
      if(!sourceRow||!targetRow)continue;
      if(["completed","live"].includes(targetRow.status))continue;

      let teamId=null;
      if(sourceRow.status==="completed"&&sourceRow.winner_team_id){
        if(edge.result==="winner"){
          teamId=sourceRow.winner_team_id;
        }else if(sourceRow.winner_team_id===sourceRow.team_a_id){
          teamId=sourceRow.team_b_id||null;
        }else if(sourceRow.winner_team_id===sourceRow.team_b_id){
          teamId=sourceRow.team_a_id||null;
        }
      }

      const teamA=edge.slot==="A"?teamId:targetRow.team_a_id;
      const teamB=edge.slot==="B"?teamId:targetRow.team_b_id;
      if(teamA&&teamB&&teamA===teamB){
        throw new Error("A conexão de "+nodeLabel(source)+" colocaria a mesma equipe nas duas vagas de "+nodeLabel(target)+". Revise as ligações.");
      }
      const patch={
        team_a_id:teamA,
        team_b_id:teamB,
        status:teamA&&teamB?"ready":"pending",
        [edge.slot==="A"?"team_a_source_node_id":"team_b_source_node_id"]:source.bracketId||source.id,
        [edge.slot==="A"?"team_a_source_result":"team_b_source_result"]:edge.result
      };
      const changed=targetRow.team_a_id!==teamA||targetRow.team_b_id!==teamB||
        targetRow.status!==patch.status||
        targetRow[edge.slot==="A"?"team_a_source_node_id":"team_b_source_node_id"]!==patch[edge.slot==="A"?"team_a_source_node_id":"team_b_source_node_id"]||
        targetRow[edge.slot==="A"?"team_a_source_result":"team_b_source_result"]!==edge.result;
      if(!changed)continue;
      const {error:updateError}=await supabaseClient.from("tournament_bracket_nodes")
        .update(patch).eq("id",targetRow.id);
      if(updateError)throw updateError;
      Object.assign(targetRow,patch);
    }
    bracketRows=rows;
    if(render)renderBoard();
  }

  async function saveBoard(){
    if(!isAdmin||!currentUser||!supabaseClient){notify("Entre como administrador para salvar o quadro.");return;}
    if(boardBusy)return;
    boardBusy=true;$("#boardSaveButton").disabled=true;$("#boardSaveState").textContent="Salvando estrutura e conexões...";
    try{
      const pendingClassification=[];
      for(const node of board.nodes.filter(item=>item.type!=="group")){
        if(!["upper","lower","final"].includes(node.bracketLane)){
          pendingClassification.push(nodeLabel(node)+" · faixa");
          continue;
        }
        if(node.bracketLane==="final"){
          node.bracketRound=1;
        }else if(!Number.isInteger(Number(node.bracketRound))||Number(node.bracketRound)<1){
          pendingClassification.push(nodeLabel(node)+" · rodada");
          continue;
        }
        const existing=rowForNode(node.id);
        if(existing&&(existing.match_id||existing.status==="completed")){
          const oldLane=existing.config?.bracket_lane;
          const oldRound=existing.config?.bracket_round;
          if(oldLane&&oldLane!==node.bracketLane){
            throw new Error("A faixa de "+nodeLabel(node)+" não pode ser alterada depois de um resultado registrado.");
          }
          if(oldRound&&Number(oldRound)!==Number(node.bracketRound)){
            throw new Error("A rodada de "+nodeLabel(node)+" não pode ser alterada depois de um resultado registrado.");
          }
        }
      }
      const usedSlots=new Set(),sourcePorts=new Set();
      for(const edge of board.edges){
        const targetKey=edge.to+":"+edge.slot,sourceKey=edge.from+":"+edge.result;
        if(usedSlots.has(targetKey)||sourcePorts.has(sourceKey))throw new Error("Cada entrada e cada saída só podem ter uma conexão.");
        usedSlots.add(targetKey);sourcePorts.add(sourceKey);
        if(!validateConnection(edge.from,edge.result,edge.to,edge.slot,true))throw new Error("Revise as conexões do chaveamento.");
      }
      const assigned=[];
      for(const group of board.nodes.filter(item=>item.type==="group")){
        for(const id of group.teamIds||[]){
          if(assigned.includes(id))throw new Error("Uma equipe não pode estar em mais de um grupo ou vaga inicial.");
          assigned.push(id);
        }
      }
      for(const n of board.nodes.filter(item=>item.type!=="group")){
        ["A","B"].forEach(slot=>{
          if(incomingFor(n.id,slot))return;
          const id=n.slots?.[slot];
          if(id){if(assigned.includes(id))throw new Error("Uma equipe não pode estar em mais de um grupo ou vaga inicial.");assigned.push(id);}
        });
      }
      if(pendingClassification.length){
        await syncBracketRows();
        const {error}=await supabaseClient.from("tournament_board_documents").upsert({
          tournament_id:tid,board_json:board,updated_by:currentUser.id,updated_at:new Date().toISOString()
        },{onConflict:"tournament_id"});
        if(error)throw error;
        renderBoard();
        window.dispatchEvent(new Event("acs:tournament-board-updated"));
        if(typeof window.ACS5_REFRESH_BRACKET_CHOICES==="function")await window.ACS5_REFRESH_BRACKET_CHOICES();
        $("#boardSaveState").textContent="Rascunho salvo · "+pendingClassification.length+" definição(ões) de faixa/rodada pendente(s). Os grupos e resultados existentes foram preservados.";
        return;
      }
      await syncBracketRows();
      const {error}=await supabaseClient.from("tournament_board_documents").upsert({tournament_id:tid,board_json:board,updated_by:currentUser.id,updated_at:new Date().toISOString()},{onConflict:"tournament_id"});
      if(error)throw error;
      renderBoard();
      window.dispatchEvent(new Event("acs:tournament-board-updated"));
      if(typeof window.ACS5_REFRESH_BRACKET_CHOICES==="function")await window.ACS5_REFRESH_BRACKET_CHOICES();
      $("#boardSaveState").textContent="Organização salva.";
    }catch(err){$("#boardSaveState").textContent="Falha ao salvar: "+(err?.message||"erro");}
    finally{boardBusy=false;$("#boardSaveButton").disabled=false;}
  }
  function queueSave(){
    renderBoard();$("#boardSaveState").textContent="Alterações pendentes · salvando automaticamente...";
    clearTimeout(saveTimer);
    const attemptSave=()=>{
      if(boardBusy){saveTimer=setTimeout(attemptSave,250);return;}
      saveBoard();
    };
    saveTimer=setTimeout(attemptSave,650);
  }
  async function refreshAfterMatch(){
    if(!supabaseClient||!currentUser||!isAdmin)return;
    await loadBoard();
    await refreshGroupAdvancements(false);
    await refreshMatchAdvancements(false);
    renderBoard();
    window.dispatchEvent(new Event("acs:tournament-board-updated"));
    if(typeof window.ACS5_REFRESH_BRACKET_CHOICES==="function")await window.ACS5_REFRESH_BRACKET_CHOICES();
  }
  async function openBoard(){
    if(!isAdmin){notify("Somente administradores podem organizar o campeonato.");return;}
    go("tournament-board");
  }
  window.ACS6.openBoard=openBoard;
  window.ACS6.refreshAfterMatch=refreshAfterMatch;
  $("#boardSaveButton")?.addEventListener("click",saveBoard);
  $("#boardBackButton")?.addEventListener("click",()=>go("tournaments"));
  $("#boardAddGroupButton")?.addEventListener("click",addGroupNode);
  $("#boardClearButton")?.addEventListener("click",()=>{
    const completed=board.nodes.some(n=>{
      const row=rowForNode(n.id);
      return row?.match_id||row?.status==="completed"||(n.type==="group"&&groupHasResults(n));
    });
    if(completed){notify("O quadro possui resultados registrados. Remova ou ajuste apenas as partidas e grupos ainda não disputados.");return;}
    if(!confirm("Limpar todas as partidas, grupos e conexões? As equipes voltarão à lista de disponíveis."))return;
    board={version:3,nodes:[],edges:[]};pendingOutput=null;selectedTeamId=null;queueSave();
  });
  const oldGo=go;
  go=function(page){oldGo(page);if(page==="tournament-board")loadBoard();};

})();
