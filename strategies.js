(() => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
  const MAPS = [
    {name:"Ancient",id:"de_ancient",radar:"https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars/de_ancient_radar_psd.png"},
    {name:"Anubis",id:"de_anubis",radar:"https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars/de_anubis_radar_psd.png"},
    {name:"Cache",id:"de_cache",radar:"https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars/de_cache_radar_psd.png"},
    {name:"Dust II",id:"de_dust2",radar:"https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars/de_dust2_radar_psd.png"},
    {name:"Inferno",id:"de_inferno",radar:"https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars/de_inferno_radar_psd.png"},
    {name:"Mirage",id:"de_mirage",radar:"https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars/de_mirage_radar_psd.png"},
    {name:"Nuke",id:"de_nuke",radar:"https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars/de_nuke_radar_psd.png",lowerRadar:"https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars/de_nuke_lower_radar_psd.png"}
  ];
  const COLORS = ["#f0c66a","#73b7ee","#e98c83","#8acb9f","#c59ae8","#f19bbf","#a9c6d8","#d1d77c","#e6a37b","#8ed1cf"];
  const ACTION_LABELS = {move:"Movimentação",run:"Corrida",hold:"Segurar posição",smoke:"Smoke",flash:"Flashbang",molotov:"Molotov / Incendiária",he:"Granada HE",plant:"Plant"};
  const DEFAULT_SITES = {
    "Ancient":{T:{x:50,y:91},CT:{x:49,y:8},A:{x:76,y:28},B:{x:23,y:34}},
    "Anubis":{T:{x:50,y:91},CT:{x:48,y:9},A:{x:22,y:29},B:{x:78,y:30}},
    "Cache":{T:{x:50,y:91},CT:{x:50,y:9},A:{x:77,y:28},B:{x:24,y:31}},
    "Dust II":{T:{x:50,y:92},CT:{x:50,y:8},A:{x:77,y:28},B:{x:23,y:30}},
    "Inferno":{T:{x:50,y:90},CT:{x:50,y:8},A:{x:77,y:27},B:{x:25,y:66}},
    "Mirage":{T:{x:50,y:92},CT:{x:50,y:8},A:{x:76,y:27},B:{x:24,y:34}},
    "Nuke":{T:{x:50,y:91},CT:{x:50,y:8},A:{x:76,y:28},B:{x:24,y:68}}
  };
  let supabase = null;
  let currentUser = null;
  let strategies = [];
  let activeStrategy = null;
  let players = [];
  let sitePositions = {};
  let durationSeconds = 30;
  let currentTime = 0;
  let selectedPlayerId = null;
  let playing = false;
  let animationId = null;
  let lastFrame = 0;
  let draggingSite = null;
  let toastTimer = null;

  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[char]));
  const mapByName = name => MAPS.find(map => map.name === name) || MAPS[5];
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : "p-" + Date.now() + "-" + Math.random().toString(36).slice(2));
  const defaultPayload = () => ({version:1,durationSeconds:30,players:[],sitePositions:{}});
  function notify(message) {
    const host=$("#strategyToast");
    host.textContent=message;
    host.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>host.classList.remove("is-visible"),2600);
  }
  function setSaveState(message, dirty=false) {
    $("#saveState").textContent=message;
    $("#boardStatus").textContent=dirty?"ALTERAÇÕES PENDENTES":"SALVO";
    $("#boardStatus").style.color=dirty?"#e5c16a":"#83c8a2";
  }
  function defaultSites(mapName) {
    return JSON.parse(JSON.stringify(DEFAULT_SITES[mapName] || DEFAULT_SITES.Mirage));
  }
  function readPayload(payload) {
    const value = payload && typeof payload === "object" ? payload : defaultPayload();
    durationSeconds = Math.max(5, Math.min(180, Number(value.durationSeconds) || 30));
    players = Array.isArray(value.players) ? value.players.map((player,index)=>({
      id:player.id || newId(),
      name:String(player.name || "Jogador " + (index+1)).slice(0,24),
      side:player.side === "CT" ? "CT" : "T",
      color:player.color || COLORS[index % COLORS.length],
      points:Array.isArray(player.points) ? player.points.map(point=>({
        t:Math.max(0,Number(point.t)||0),x:Math.max(0,Math.min(100,Number(point.x)||0)),
        y:Math.max(0,Math.min(100,Number(point.y)||0)),action:ACTION_LABELS[point.action]?point.action:"move"
      })).sort((a,b)=>a.t-b.t) : []
    })) : [];
    sitePositions = {...defaultSites(activeStrategy?.map_name),...(value.sitePositions||{})};
    ["T","CT","A","B"].forEach(key=>{
      if(!sitePositions[key] || !Number.isFinite(Number(sitePositions[key].x)) || !Number.isFinite(Number(sitePositions[key].y))) sitePositions[key]=defaultSites(activeStrategy?.map_name)[key];
      sitePositions[key]={x:Math.max(0,Math.min(100,Number(sitePositions[key].x))),y:Math.max(0,Math.min(100,Number(sitePositions[key].y)))};
    });
    currentTime=0;
    selectedPlayerId=players[0]?.id||null;
  }
  function payloadSnapshot() {
    return {version:1,durationSeconds,players:players.map(player=>({
      id:player.id,name:player.name,side:player.side,color:player.color,
      points:player.points.map(point=>({t:Number(point.t),x:Number(point.x),y:Number(point.y),action:point.action}))
    })),sitePositions};
  }
  function activeMap() { return mapByName(activeStrategy?.map_name || $("#editorMap").value); }
  function setAccountUi() {
    $("#accountDot").classList.toggle("is-connected",!!currentUser);
    $("#accountLabel").textContent=currentUser ? (currentUser.email || "Conta ACS") : "Não conectado";
    $("#accountAction").hidden=!currentUser;
    if(!currentUser) {
      $("#strategyLoginModal").hidden=false;
      $("#libraryView").classList.add("strategy-auth-locked");
    } else {
      $("#strategyLoginModal").hidden=true;
      $("#libraryView").classList.remove("strategy-auth-locked");
    }
  }
  async function loadLibrary() {
    if(!currentUser || !supabase) return;
    $("#strategyLibrary").innerHTML='<div class="strategy-empty"><b>Carregando...</b><span>Buscando suas estratégias salvas.</span></div>';
    const {data,error}=await supabase.from("acs_strategies")
      .select("id,title,map_name,side,description,payload,created_at,updated_at")
      .order("updated_at",{ascending:false});
    if(error) { notify("Não foi possível carregar a biblioteca: "+error.message); return; }
    strategies=data||[];
    renderLibrary();
  }
  function renderLibrary() {
    const query=$("#strategySearch").value.trim().toLocaleLowerCase("pt-BR");
    const map=$("#strategyMapFilter").value;
    const rows=strategies.filter(item=>(!map||item.map_name===map) &&
      (!query||item.title.toLocaleLowerCase("pt-BR").includes(query)||String(item.description||"").toLocaleLowerCase("pt-BR").includes(query)));
    $("#strategyCount").textContent=rows.length+" estratégia"+(rows.length===1?"":"s");
    if(!rows.length) {
      $("#strategyLibrary").innerHTML='<div class="strategy-empty"><b>Sua biblioteca está pronta.</b><span>Crie sua primeira estratégia para começar a organizar execuções, defaults e defesas.</span></div>';
      return;
    }
    $("#strategyLibrary").innerHTML=rows.map(item=>{
      const map=mapByName(item.map_name);
      const side=item.side==="T"?"Terroristas":item.side==="CT"?"Contra-terroristas":"T e CT";
      const updated=item.updated_at?new Date(item.updated_at).toLocaleDateString("pt-BR"):"";
      const count=Array.isArray(item.payload?.players)?item.payload.players.length:0;
      return `<article class="strategy-card" data-strategy-card="${esc(item.id)}">
        <div class="strategy-card-radar"><img src="${map.radar}" alt="Radar de ${esc(map.name)}" loading="lazy"><span class="strategy-card-map-tag">${esc(map.name.toUpperCase())}</span></div>
        <div class="strategy-card-info"><h3>${esc(item.title)}</h3><p>${esc(item.description||"Sem descrição adicionada.")}</p><div class="strategy-card-meta"><span>${side}</span><span>${count} jogador(es)</span><span>${updated}</span></div></div>
        <div class="strategy-card-actions"><button class="strategy-btn strategy-btn-secondary" type="button" data-open-strategy="${esc(item.id)}">ABRIR EDITOR ↗</button><button class="strategy-btn strategy-btn-quiet" type="button" data-delete-strategy="${esc(item.id)}" aria-label="Excluir estratégia">×</button></div>
      </article>`;
    }).join("");
    $$("[data-open-strategy]").forEach(button=>button.addEventListener("click",()=>openStrategy(button.dataset.openStrategy)));
    $$("[data-delete-strategy]").forEach(button=>button.addEventListener("click",()=>deleteStrategy(button.dataset.deleteStrategy)));
  }
  function showLibrary() {
    stopPlayback();
    $("#editorView").hidden=true;
    $("#libraryView").hidden=false;
    activeStrategy=null;
    loadLibrary();
  }
  function openCreateModal() {
    $("#newStrategyTitle").value="";
    $("#newStrategyDescription").value="";
    $("#newStrategyMap").value="Mirage";
    $("#newStrategySide").value="both";
    updateCreatePreview();
    $("#createStrategyModal").hidden=false;
    $("#newStrategyTitle").focus();
  }
  function updateCreatePreview() {
    const map=mapByName($("#newStrategyMap").value);
    $("#newStrategyPreview").src=map.radar;
    $("#newStrategyPreviewName").textContent=map.name.toUpperCase();
  }
  function createStrategyFromForm(event) {
    event.preventDefault();
    if(!currentUser){$("#strategyLoginModal").hidden=false;return;}
    const title=$("#newStrategyTitle").value.trim();
    if(!title){notify("Dê um nome para a estratégia.");return;}
    activeStrategy={id:null,title,map_name:$("#newStrategyMap").value,side:$("#newStrategySide").value,
      description:$("#newStrategyDescription").value.trim(),payload:defaultPayload()};
    readPayload(activeStrategy.payload);
    $("#createStrategyModal").hidden=true;
    openEditor();
  }
  function openStrategy(id) {
    const item=strategies.find(row=>row.id===id);
    if(!item) return;
    activeStrategy=JSON.parse(JSON.stringify(item));
    readPayload(activeStrategy.payload);
    openEditor();
  }
  function openEditor() {
    $("#libraryView").hidden=true;
    $("#editorView").hidden=false;
    $("#editorTitle").value=activeStrategy.title||"";
    $("#editorMap").value=activeStrategy.map_name;
    $("#editorSide").value=activeStrategy.side||"both";
    $("#editorDescription").value=activeStrategy.description||"";
    $("#editorStrategyName").textContent=activeStrategy.title||"Nova estratégia";
    $("#durationInput").value=durationSeconds;
    $("#timelineRange").max=durationSeconds;
    $("#timelineRange").value=0;
    $("#nukeLayerRow").hidden=activeMap().name!=="Nuke";
    $("#nukeLowerLayer").checked=false;
    setSaveState(activeStrategy.id?"Carregada da sua biblioteca":"Nova estratégia — ainda não salva",false);
    renderBoard();
  }
  function renderPlayerList() {
    $("#playerCount").textContent=players.length+" / 10";
    $("#strategyPlayerList").innerHTML=players.length?players.map(player=>`
      <div class="strategy-player-item ${player.id===selectedPlayerId?"is-selected":""}" data-select-player="${esc(player.id)}">
        <i class="strategy-player-swatch" style="background:${esc(player.color)}"></i>
        <span><b>${esc(player.name)}</b><small>${player.side==="T"?"TERRORISTA":"CONTRA-TERRORISTA"} · ${player.points.length} pontos</small></span>
        <button type="button" data-remove-player="${esc(player.id)}" title="Remover jogador">×</button>
      </div>`).join(""):'<div class="strategy-muted">Adicione os jogadores da execução.</div>';
    $$("[data-select-player]").forEach(item=>item.addEventListener("click",event=>{
      if(event.target.closest("[data-remove-player]")) return;
      selectedPlayerId=item.dataset.selectPlayer;
      renderPlayerList(); renderBoard();
    }));
    $$("[data-remove-player]").forEach(button=>button.addEventListener("click",event=>{
      event.stopPropagation();
      players=players.filter(player=>player.id!==button.dataset.removePlayer);
      grenades=grenades.filter(item=>item.playerId!==button.dataset.removePlayer);
      if(selectedGrenadeId && !grenades.some(item=>item.id===selectedGrenadeId)) selectedGrenadeId=null;
      if(selectedPlayerId===button.dataset.removePlayer) selectedPlayerId=players[0]?.id||null;
      markDirty();renderPlayerList();renderBoard();
    }));
    const selected=players.find(player=>player.id===selectedPlayerId);
    $("#selectedPlayerLabel").textContent=selected?"Selecionado: "+selected.name:"Nenhum jogador selecionado";
    $("#boardInstruction").textContent=selected?"Clique no mapa para adicionar um ponto de "+(ACTION_LABELS[$("#nextAction").value]||"movimentação")+" para "+selected.name+".":"Adicione e selecione um jogador para começar a desenhar rotas.";
  }
  function addPlayer() {
    const name=$("#newPlayerName").value.trim();
    if(!name){notify("Informe o nickname do jogador.");return;}
    if(players.length>=10){notify("Uma estratégia pode ter até 10 jogadores.");return;}
    const player={id:newId(),name,side:$("#newPlayerSide").value,color:COLORS[players.length%COLORS.length],points:[]};
    players.push(player);selectedPlayerId=player.id;$("#newPlayerName").value="";
    markDirty();renderPlayerList();renderBoard();
  }
  function renderSiteMarkers() {
    const names={T:"BASE TR",CT:"BASE CT",A:"BOMB A",B:"BOMB B"};
    $("#strategySiteMarkers").innerHTML=Object.keys(names).map(key=>{
      const pos=sitePositions[key];
      return `<div class="strategy-site-marker" data-site-marker="${key}" style="left:${pos.x}%;top:${pos.y}%;" title="Arraste para ajustar ${names[key]}"><b>${names[key]}</b></div>`;
    }).join("");
  }
  function getPositionAt(player,time) {
    const points=player.points.slice().sort((a,b)=>a.t-b.t);
    if(!points.length) return null;
    if(time<=points[0].t) return points[0];
    if(time>=points[points.length-1].t) return points[points.length-1];
    let right=points.findIndex(point=>point.t>=time);
    const left=points[right-1],next=points[right];
    if(!next||!left) return points[points.length-1];
    const span=Math.max(.001,next.t-left.t),ratio=(time-left.t)/span;
    return {x:left.x+(next.x-left.x)*ratio,y:left.y+(next.y-left.y)*ratio,action:ratio<.5?left.action:next.action};
  }
  function renderPaths() {
    const paths=players.map(player=>{
      const pts=player.points.slice().sort((a,b)=>a.t-b.t);
      if(pts.length<2) return "";
      const d=pts.map((point,index)=>(index?"L":"M")+(point.x*10).toFixed(1)+" "+(point.y*10).toFixed(1)).join(" ");
      const selected=player.id===selectedPlayerId;
      return `<path d="${d}" stroke="${esc(player.color)}" opacity="${selected?1:.45}" stroke-width="${selected?4:2.4}"><title>${esc(player.name)}</title></path>`;
    }).join("");
    $("#strategyPathLayer").innerHTML=paths;
  }
  function renderTokens() {
    $("#strategyTokenLayer").innerHTML=players.map(player=>{
      const pos=getPositionAt(player,currentTime);
      if(!pos) return "";
      const initials=player.name.trim().split(/\s+/).map(part=>part[0]).join("").slice(0,2).toUpperCase();
      return `<div class="strategy-player-token ${player.side==="T"?"is-t":"is-ct"}" style="left:${pos.x}%;top:${pos.y}%;background:${esc(player.color)};outline:${player.id===selectedPlayerId?"2px solid #fff":"none"}" title="${esc(player.name)} · ${esc(ACTION_LABELS[pos.action]||"Movimentação")}">${esc(initials)}<span>${esc(player.name)}</span></div>`;
    }).join("");
  }
  function renderBoard() {
    const map=activeMap();
    const lower=map.name==="Nuke" && $("#nukeLowerLayer").checked && map.lowerRadar;
    $("#strategyRadar").src=lower?map.lowerRadar:map.radar;
    $("#strategyRadar").alt="Radar limpo de "+map.name+(lower?" — subsolo":"");
    $("#boardMapName").textContent=map.name.toUpperCase()+(lower?" / SUBSOLO":"");
    $("#nukeLayerRow").hidden=map.name!=="Nuke";
    renderSiteMarkers();renderPaths();renderTokens();renderPlayerList();updateClock();
  }
  function markDirty() {
    if(activeStrategy) setSaveState("Alterações ainda não salvas",true);
  }
  function mapPointFromEvent(event) {
    const rect=$("#strategyMapBoard").getBoundingClientRect();
    return {x:Math.max(0,Math.min(100,(event.clientX-rect.left)/rect.width*100)),y:Math.max(0,Math.min(100,(event.clientY-rect.top)/rect.height*100))};
  }
  function addWaypoint(event) {
    if(draggingSite || event.target.closest("[data-site-marker]")) return;
    const player=players.find(item=>item.id===selectedPlayerId);
    if(!player){notify("Selecione um jogador antes de adicionar uma posição.");return;}
    const point=mapPointFromEvent(event);
    const action=$("#nextAction").value;
    const roundedTime=Math.round(currentTime*4)/4;
    const existing=player.points.findIndex(item=>Math.abs(item.t-roundedTime)<.12);
    const frame={t:roundedTime,x:point.x,y:point.y,action};
    if(existing>=0) player.points[existing]=frame; else player.points.push(frame);
    player.points.sort((a,b)=>a.t-b.t);
    markDirty();renderBoard();notify(player.name+": ponto adicionado em "+formatTime(roundedTime)+".");
  }
  function startSiteDrag(event) {
    const marker=event.target.closest("[data-site-marker]");
    if(!marker) return;
    draggingSite=marker.dataset.siteMarker;
    marker.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }
  function moveSiteDrag(event) {
    if(!draggingSite) return;
    const position=mapPointFromEvent(event);
    sitePositions[draggingSite]=position;
    const marker=$(`[data-site-marker="${draggingSite}"]`);
    if(marker){marker.style.left=position.x+"%";marker.style.top=position.y+"%";}
    markDirty();
  }
  function endSiteDrag() { if(draggingSite){draggingSite=null;renderSiteMarkers();} }
  function formatTime(seconds) {
    const m=Math.floor(seconds/60),s=seconds%60;
    return String(m).padStart(2,"0")+":"+s.toFixed(1).padStart(4,"0");
  }
  function updateClock() {
    $("#timelineClock").textContent=formatTime(currentTime);
    $("#timelineRange").value=String(currentTime);
    $("#timelineRange").max=String(durationSeconds);
  }
  function setTime(value) {
    currentTime=Math.max(0,Math.min(durationSeconds,Number(value)||0));
    renderTokens();updateClock();
  }
  function stopPlayback() {
    playing=false;
    if(animationId) cancelAnimationFrame(animationId);
    animationId=null;lastFrame=0;
    if($("#playButton")) $("#playButton").textContent="▶";
  }
  function playbackFrame(timestamp) {
    if(!playing) return;
    if(!lastFrame) lastFrame=timestamp;
    currentTime=Math.min(durationSeconds,currentTime+(timestamp-lastFrame)/1000);
    lastFrame=timestamp;
    renderTokens();updateClock();
    if(currentTime>=durationSeconds){stopPlayback();return;}
    animationId=requestAnimationFrame(playbackFrame);
  }
  function togglePlayback() {
    if(playing){stopPlayback();return;}
    if(currentTime>=durationSeconds) currentTime=0;
    playing=true;$("#playButton").textContent="Ⅱ";
    animationId=requestAnimationFrame(playbackFrame);
  }
  function updateDuration() {
    durationSeconds=Math.max(5,Math.min(180,Number($("#durationInput").value)||30));
    $("#durationInput").value=durationSeconds;
    if(currentTime>durationSeconds) currentTime=durationSeconds;
    markDirty();updateClock();
  }
  function undoWaypoint() {
    const player=players.find(item=>item.id===selectedPlayerId);
    if(!player||!player.points.length){notify("Esse jogador ainda não tem pontos.");return;}
    player.points.sort((a,b)=>a.t-b.t).pop();
    markDirty();renderBoard();
  }
  async function saveStrategy() {
    if(!currentUser){$("#strategyLoginModal").hidden=false;return;}
    const title=$("#editorTitle").value.trim();
    if(!title){notify("Informe o nome da estratégia antes de salvar.");$("#editorTitle").focus();return;}
    const mapName=$("#editorMap").value;
    const row={title,map_name:mapName,side:$("#editorSide").value,description:$("#editorDescription").value.trim(),payload:payloadSnapshot(),updated_at:new Date().toISOString()};
    $("#saveStrategyButton").disabled=true;
    try {
      let result;
      if(activeStrategy?.id) {
        result=await supabase.from("acs_strategies").update(row).eq("id",activeStrategy.id).select("id,title,map_name,side,description,payload,created_at,updated_at").single();
      } else {
        result=await supabase.from("acs_strategies").insert(row).select("id,title,map_name,side,description,payload,created_at,updated_at").single();
      }
      if(result.error) throw result.error;
      activeStrategy=result.data;
      $("#editorStrategyName").textContent=title;
      $("#editorMap").value=mapName;
      setSaveState("Salvo na sua biblioteca",false);
      notify("Estratégia salva na sua conta ACS.");
      await loadLibraryCacheOnly();
    } catch(error) {
      notify("Falha ao salvar: "+(error.message||"erro inesperado"));
    } finally {
      $("#saveStrategyButton").disabled=false;
    }
  }
  async function loadLibraryCacheOnly() {
    const {data,error}=await supabase.from("acs_strategies").select("id,title,map_name,side,description,payload,created_at,updated_at").order("updated_at",{ascending:false});
    if(!error) strategies=data||[];
  }
  async function deleteStrategy(id) {
    const item=strategies.find(row=>row.id===id);
    if(!item||!confirm('Excluir a estratégia "'+item.title+'"?')) return;
    const {error}=await supabase.from("acs_strategies").delete().eq("id",id);
    if(error){notify("Não foi possível excluir: "+error.message);return;}
    strategies=strategies.filter(row=>row.id!==id);renderLibrary();notify("Estratégia excluída.");
  }
  function handleMapChange() {
    const nextName=$("#editorMap").value;
    activeStrategy.map_name=nextName;
    sitePositions=defaultSites(nextName);
    $("#nukeLowerLayer").checked=false;
    markDirty();renderBoard();
  }
  function loginFormSubmit(event) {
    event.preventDefault();
    const email=$("#strategyLoginEmail").value.trim(),password=$("#strategyLoginPassword").value;
    $("#strategyLoginSubmit").disabled=true;$("#strategyLoginError").textContent="";
    supabase.auth.signInWithPassword({email,password}).then(({data,error})=>{
      if(error) throw error;
      currentUser=data.user;
      setAccountUi();
      loadLibrary();
      $("#strategyLoginPassword").value="";
    }).catch(error=>$("#strategyLoginError").textContent=error.message||"Não foi possível entrar.")
      .finally(()=>$("#strategyLoginSubmit").disabled=false);
  }
  function init() {
    if(!window.supabase||!window.ACS_SUPABASE_URL||!window.ACS_SUPABASE_ANON_KEY) {
      notify("Configuração do Supabase ausente. Volte ao ACS e verifique a configuração.");
      return;
    }
    supabase=window.supabase.createClient(window.ACS_SUPABASE_URL,window.ACS_SUPABASE_ANON_KEY);
    $("#createStrategyButton").addEventListener("click",openCreateModal);
    $$("[data-close-create]").forEach(button=>button.addEventListener("click",()=>$("#createStrategyModal").hidden=true));
    $("#createStrategyModal").addEventListener("click",event=>{if(event.target.id==="createStrategyModal")event.currentTarget.hidden=true;});
    $("#createStrategyForm").addEventListener("submit",createStrategyFromForm);
    $("#newStrategyMap").addEventListener("change",updateCreatePreview);
    $("#strategyLoginForm").addEventListener("submit",loginFormSubmit);
    $("#accountAction").addEventListener("click",async()=>{
      if(!currentUser)return;
      const {error}=await supabase.auth.signOut();
      if(error)notify("Não foi possível sair: "+error.message);
      else {currentUser=null;strategies=[];setAccountUi();renderLibrary();}
    });
    $("#strategySearch").addEventListener("input",renderLibrary);
    $("#strategyMapFilter").addEventListener("change",renderLibrary);
    $("#backToLibrary").addEventListener("click",showLibrary);
    $("#addPlayerButton").addEventListener("click",addPlayer);
    $("#newPlayerName").addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();addPlayer();}});
    $("#editorTitle").addEventListener("input",()=>{$("#editorStrategyName").textContent=$("#editorTitle").value||"Nova estratégia";markDirty();});
    $("#editorDescription").addEventListener("input",markDirty);
    $("#editorSide").addEventListener("change",markDirty);
    $("#editorMap").addEventListener("change",handleMapChange);
    $("#saveStrategyButton").addEventListener("click",saveStrategy);
    $("#timelineRange").addEventListener("input",event=>{stopPlayback();setTime(event.target.value);});
    $("#durationInput").addEventListener("change",updateDuration);
    $("#playButton").addEventListener("click",togglePlayback);
    $("#rewindButton").addEventListener("click",()=>{stopPlayback();setTime(0);});
    $("#endButton").addEventListener("click",()=>{stopPlayback();setTime(durationSeconds);});
    $("#undoWaypointButton").addEventListener("click",undoWaypoint);
    $("#nukeLowerLayer").addEventListener("change",renderBoard);
    $("#strategyMapBoard").addEventListener("click",addWaypoint);
    $("#strategyMapBoard").addEventListener("pointerdown",startSiteDrag);
    $("#strategyMapBoard").addEventListener("pointermove",moveSiteDrag);
    $("#strategyMapBoard").addEventListener("pointerup",endSiteDrag);
    $("#strategyMapBoard").addEventListener("pointercancel",endSiteDrag);
    document.addEventListener("keydown",event=>{
      if(event.key==="Escape") {$("#createStrategyModal").hidden=true;}
    });
    supabase.auth.onAuthStateChange((_event,session)=>{
      currentUser=session?.user||null;
      setAccountUi();
      if(currentUser) setTimeout(loadLibrary,0);
      else strategies=[];
    });
    supabase.auth.getSession().then(({data,error})=>{
      if(error) notify("Falha ao verificar sessão: "+error.message);
      currentUser=data?.session?.user||null;
      setAccountUi();
      if(currentUser) loadLibrary();
      updateCreatePreview();
    });
  }

  // Strategy Lab v2 state and grenade behavior.
  let grenades = [];
  let renderGrenades = function() {};
  let selectedGrenadeId = null;
  let myTeams = [];
  let utilityRows = [];
  let exportBusy = false;
  const GRENADE_META = {
    smoke: {label:"Smoke", duration:18, projectile:0, effect:4, side:"T"},
    flash: {label:"Flashbang", duration:1, projectile:1, effect:5, side:"T"},
    he: {label:"HE", duration:1, projectile:2, effect:6, side:"T"},
    molotov: {label:"Molotov", duration:7, projectile:3, effect:7, side:"T"}
  };
  const GRENADE_SPRITE_URL = "assets/strategy/grenade-sprites.png";
  const renderPlayerListV1 = renderPlayerList;
  const renderTokensV1 = renderTokens;

  function spritePosition(index) {
    return ((index % 4) * 100 / 3) + "% " + (Math.floor(index / 4) * 100) + "%";
  }
  function spriteBackground(index) {
    return "background-image:url('" + GRENADE_SPRITE_URL + "');background-position:" + spritePosition(index) + ";";
  }
  function normalizePoint(point) {
    return {
      t: Math.max(0, Number(point.t) || 0),
      x: Math.max(0, Math.min(100, Number(point.x) || 0)),
      y: Math.max(0, Math.min(100, Number(point.y) || 0)),
      action: ["move","run","hold","plant"].includes(point.action) ? point.action : "move"
    };
  }
  readPayload = function(payload) {
    const value = payload && typeof payload === "object" ? payload : defaultPayload();
    durationSeconds = Math.max(5, Math.min(180, Number(value.durationSeconds) || 30));
    const legacyGrenades = [];
    players = Array.isArray(value.players) ? value.players.map((player,index) => {
      const original = Array.isArray(player.points) ? player.points : [];
      const movement = [];
      original.forEach((point,pointIndex) => {
        if (GRENADE_META[point.action]) {
          const previous = original.slice(0,pointIndex).reverse().find(item => !GRENADE_META[item.action]);
          legacyGrenades.push({
            id:newId(), type:point.action, playerId:player.id,
            at:Math.max(0,Number(point.t)||0),
            from:previous ? {x:Number(previous.x)||0,y:Number(previous.y)||0} : {x:Number(point.x)||0,y:Number(point.y)||0},
            to:{x:Math.max(0,Math.min(100,Number(point.x)||0)),y:Math.max(0,Math.min(100,Number(point.y)||0))},
            flightSeconds:.9
          });
        } else movement.push(normalizePoint(point));
      });
      return {
        id:player.id || newId(),
        name:String(player.name || "Jogador " + (index+1)).slice(0,24),
        side:player.side === "CT" ? "CT" : "T",
        color:player.color || COLORS[index % COLORS.length],
        points:movement.sort((a,b)=>a.t-b.t)
      };
    }) : [];
    const rawGrenades = Array.isArray(value.grenades) ? value.grenades : legacyGrenades;
    grenades = rawGrenades.filter(item => GRENADE_META[item.type]).map(item => ({
      id:item.id || newId(),
      type:item.type,
      playerId:item.playerId || players[0]?.id || null,
      at:Math.max(0,Number(item.at)||0),
      flightSeconds:Math.max(.25,Math.min(3,Number(item.flightSeconds)||.9)),
      from:{
        x:Math.max(0,Math.min(100,Number(item.from?.x)||0)),
        y:Math.max(0,Math.min(100,Number(item.from?.y)||0))
      },
      to:{
        x:Math.max(0,Math.min(100,Number(item.to?.x)||0)),
        y:Math.max(0,Math.min(100,Number(item.to?.y)||0))
      }
    })).sort((a,b)=>a.at-b.at);
    sitePositions = {...defaultSites(activeStrategy?.map_name),...(value.sitePositions||{})};
    const defaults = defaultSites(activeStrategy?.map_name);
    ["T","CT","A","B"].forEach(key => {
      if(!sitePositions[key] || !Number.isFinite(Number(sitePositions[key].x)) || !Number.isFinite(Number(sitePositions[key].y))) sitePositions[key] = defaults[key];
      sitePositions[key] = {
        x:Math.max(0,Math.min(100,Number(sitePositions[key].x))),
        y:Math.max(0,Math.min(100,Number(sitePositions[key].y)))
      };
    });
    currentTime = 0;
    selectedPlayerId = players[0]?.id || null;
    selectedGrenadeId = null;
  };

  payloadSnapshot = function() {
    return {
      version:2,
      durationSeconds,
      players:players.map(player => ({
        id:player.id,name:player.name,side:player.side,color:player.color,
        points:player.points.map(point => ({
          t:Number(point.t),x:Number(point.x),y:Number(point.y),action:point.action
        }))
      })),
      grenades:grenades.map(item => ({
        id:item.id,type:item.type,playerId:item.playerId,at:Number(item.at),
        flightSeconds:Number(item.flightSeconds),
        from:{x:Number(item.from.x),y:Number(item.from.y)},
        to:{x:Number(item.to.x),y:Number(item.to.y)}
      })),
      sitePositions
    };
  };

  async function loadMyTeams() {
    if(!currentUser || !supabase) return [];
    const profiles = await supabase.from("players").select("id").eq("user_id",currentUser.id);
    if(profiles.error) { notify("Não foi possível consultar suas equipes: "+profiles.error.message); return myTeams; }
    const playerIds = (profiles.data||[]).map(item=>item.id);
    if(!playerIds.length) { myTeams=[]; populateSharedTeamSelect(); return myTeams; }
    const result = await supabase.from("team_members")
      .select("team_id,role,teams(id,name,tag)")
      .in("player_id",playerIds);
    if(result.error) { notify("Não foi possível consultar suas equipes: "+result.error.message); return myTeams; }
    const unique = new Map();
    (result.data||[]).forEach(row => {
      const team = Array.isArray(row.teams) ? row.teams[0] : row.teams;
      if(team?.id) unique.set(team.id,{id:team.id,name:team.name,tag:team.tag||"",role:row.role});
    });
    myTeams=[...unique.values()].sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
    populateSharedTeamSelect();
    return myTeams;
  }
  function populateSharedTeamSelect() {
    const select=$("#sharedTeamSelect");
    if(!select) return;
    const selected=select.value || activeStrategy?.shared_team_id || "";
    select.innerHTML='<option value="">Privado — somente eu</option>' + myTeams.map(team =>
      '<option value="'+esc(team.id)+'">'+esc(team.tag ? "["+team.tag+"] "+team.name : team.name)+'</option>'
    ).join("");
    select.value=myTeams.some(team=>team.id===selected)?selected:"";
  }
  function canEditActiveStrategy() {
    return !activeStrategy?.id || activeStrategy.user_id === currentUser?.id;
  }
  function applyReadOnlyUI() {
    const readOnly = !canEditActiveStrategy();
    ["editorTitle","editorMap","editorSide","editorDescription","sharedTeamSelect","newPlayerName","newPlayerSide","nextAction","durationInput"]
      .forEach(id => { const el=$("#"+id); if(el) el.disabled=readOnly; });
    ["addPlayerButton","undoWaypointButton","saveStrategyButton","utilityLibraryButton","saveGrenadeUtilityButton"]
      .forEach(id => { const el=$("#"+id); if(el) el.disabled=readOnly; });
    $("[data-remove-player]").forEach(button=>{button.disabled=readOnly;});
    $("#historyButton").hidden=readOnly || !activeStrategy?.id;
    $("#saveStrategyButton").hidden=readOnly;
    $("#strategyMapBoard").classList.toggle("is-readonly",readOnly);
    $("#editorView").classList.toggle("strategy-auth-readonly",readOnly);
  }

  loadLibrary = async function() {
    if(!currentUser || !supabase) return;
    $("#strategyLibrary").innerHTML='<div class="strategy-empty"><b>Carregando...</b><span>Buscando estratégias pessoais e compartilhadas.</span></div>';
    await loadMyTeams();
    const {data,error}=await supabase.from("acs_strategies")
      .select("id,user_id,shared_team_id,title,map_name,side,description,payload,created_at,updated_at")
      .order("updated_at",{ascending:false});
    if(error) {
      $("#strategyLibrary").innerHTML='<div class="strategy-empty"><b>Não foi possível abrir a biblioteca.</b><span>'+esc(error.message)+'</span></div>';
      return;
    }
    strategies=data||[];
    renderLibrary();
  };
  renderLibrary = function() {
    const query=$("#strategySearch").value.trim().toLocaleLowerCase("pt-BR");
    const map=$("#strategyMapFilter").value;
    const rows=strategies.filter(item=>
      (!map || item.map_name===map) &&
      (!query || item.title.toLocaleLowerCase("pt-BR").includes(query) || String(item.description||"").toLocaleLowerCase("pt-BR").includes(query))
    );
    $("#strategyCount").textContent=rows.length+" estratégia"+(rows.length===1?"":"s");
    if(!rows.length) {
      $("#strategyLibrary").innerHTML='<div class="strategy-empty"><b>Sua biblioteca está pronta.</b><span>Crie uma estratégia, salve lineups de granadas ou compartilhe uma tática com sua equipe.</span></div>';
      return;
    }
    $("#strategyLibrary").innerHTML=rows.map(item => {
      const mapData=mapByName(item.map_name);
      const side=item.side==="T"?"Terroristas":item.side==="CT"?"Contra-terroristas":"T e CT";
      const updated=item.updated_at?new Date(item.updated_at).toLocaleDateString("pt-BR"):"";
      const playerCount=Array.isArray(item.payload?.players)?item.payload.players.length:0;
      const grenadeCount=Array.isArray(item.payload?.grenades)?item.payload.grenades.length:0;
      const owner=item.user_id===currentUser?.id;
      const team=myTeams.find(t=>t.id===item.shared_team_id);
      const sharedLabel=item.shared_team_id ? '<span class="strategy-library-shared">'+(owner?"COMPARTILHADA":"DA EQUIPE")+(team?" · "+esc(team.tag||team.name):"")+'</span>' : "";
      return '<article class="strategy-card" data-strategy-card="'+esc(item.id)+'">'+
        '<div class="strategy-card-radar"><img src="'+mapData.radar+'" alt="Radar de '+esc(mapData.name)+'" loading="lazy"><span class="strategy-card-map-tag">'+esc(mapData.name.toUpperCase())+'</span></div>'+
        '<div class="strategy-card-info"><h3>'+esc(item.title)+'</h3><p>'+esc(item.description||"Sem descrição adicionada.")+'</p>'+
        '<div class="strategy-card-meta"><span>'+side+'</span><span>'+playerCount+' jogadores</span><span>'+grenadeCount+' granadas</span><span>'+updated+'</span></div>'+sharedLabel+'</div>'+
        '<div class="strategy-card-actions"><button class="strategy-btn strategy-btn-secondary" type="button" data-open-strategy="'+esc(item.id)+'">ABRIR EDITOR ↗</button>'+
        (owner?'<button class="strategy-btn strategy-btn-quiet" type="button" data-delete-strategy="'+esc(item.id)+'" aria-label="Excluir estratégia">×</button>':"")+
        '</div></article>';
    }).join("");
    $("[data-open-strategy]").forEach(button=>button.addEventListener("click",()=>openStrategy(button.dataset.openStrategy)));
    $("[data-delete-strategy]").forEach(button=>button.addEventListener("click",()=>deleteStrategy(button.dataset.deleteStrategy)));
  };

  openEditor = function() {
    $("#libraryView").hidden=true;
    $("#editorView").hidden=false;
    $("#editorTitle").value=activeStrategy.title||"";
    $("#editorMap").value=activeStrategy.map_name;
    $("#editorSide").value=activeStrategy.side||"both";
    $("#editorDescription").value=activeStrategy.description||"";
    $("#editorStrategyName").textContent=activeStrategy.title||"Nova estratégia";
    $("#durationInput").value=durationSeconds;
    $("#timelineRange").max=durationSeconds;
    $("#timelineRange").value=0;
    $("#nukeLayerRow").hidden=activeMap().name!=="Nuke";
    $("#nukeLowerLayer").checked=false;
    $("#sharedTeamSelect").value=activeStrategy.shared_team_id||"";
    loadMyTeams().then(()=> {
      if($("#sharedTeamSelect")) $("#sharedTeamSelect").value=activeStrategy.shared_team_id||"";
    });
    setSaveState(activeStrategy.id?"Carregada da sua biblioteca":"Nova estratégia — ainda não salva",false);
    applyReadOnlyUI();
    renderBoard();
  };

  function grenadeDuration(item) {
    return Number(item.effectDuration) || GRENADE_META[item.type]?.duration || 1;
  }
  function renderGrenadeList() {
    const host=$("#strategyGrenadeList");
    if(!host) return;
    $("#grenadeCount").textContent=String(grenades.length);
    if(!grenades.length) {
      host.innerHTML='<div class="strategy-muted">Nenhum arremesso adicionado. Escolha uma granada no menu de ação e clique no alvo do radar.</div>';
    } else {
      host.innerHTML=grenades.slice().sort((a,b)=>a.at-b.at).map(item => {
        const meta=GRENADE_META[item.type];
        return '<div class="strategy-grenade-item '+(item.id===selectedGrenadeId?"is-selected":"")+'" data-select-grenade="'+esc(item.id)+'">'+
          '<i class="strategy-grenade-swatch" style="'+spriteBackground(meta.projectile)+'"></i>'+
          '<span><b>'+meta.label+' · '+formatTime(item.at)+'</b><small>Voo '+item.flightSeconds.toFixed(1)+' s · efeito '+grenadeDuration(item)+' s</small></span>'+
          '<button type="button" data-remove-grenade="'+esc(item.id)+'" title="Remover arremesso">×</button></div>';
      }).join("");
    }
    $("[data-select-grenade]").forEach(row=>row.addEventListener("click",event=>{
      if(event.target.closest("[data-remove-grenade]")) return;
      const item=grenades.find(g=>g.id===row.dataset.selectGrenade);
      if(!item) return;
      selectedGrenadeId=item.id;
      selectedPlayerId=item.playerId;
      setTime(item.at);
      renderBoard();
    }));
    $("[data-remove-grenade]").forEach(button=>button.addEventListener("click",event=>{
      event.stopPropagation();
      grenades=grenades.filter(g=>g.id!==button.dataset.removeGrenade);
      if(selectedGrenadeId===button.dataset.removeGrenade) selectedGrenadeId=null;
      markDirty();renderBoard();
    }));
    const saveButton=$("#saveGrenadeUtilityButton");
    if(saveButton) saveButton.disabled=!selectedGrenadeId || !canEditActiveStrategy();
  }

  function addGrenadeEvent(type,target,origin,playerId,at) {
    const meta=GRENADE_META[type];
    if(!meta) return;
    const item={
      id:newId(),type,playerId,
      at:Math.max(0,Number(at)||0),
      flightSeconds:.9,
      effectDuration:meta.duration,
      from:{x:Math.max(0,Math.min(100,Number(origin.x)||0)),y:Math.max(0,Math.min(100,Number(origin.y)||0))},
      to:{x:Math.max(0,Math.min(100,Number(target.x)||0)),y:Math.max(0,Math.min(100,Number(target.y)||0))}
    };
    grenades.push(item);
    grenades.sort((a,b)=>a.at-b.at);
    selectedGrenadeId=item.id;
    markDirty();
    renderBoard();
    notify(meta.label+" arremessada. Impacto em "+formatTime(item.at+item.flightSeconds)+".");
  }
  renderGrenades = function() {
    const host=$("#strategyGrenadeLayer");
    if(!host) return;
    const now=currentTime;
    let html="";
    grenades.forEach(item=>{
      const meta=GRENADE_META[item.type];
      if(!meta) return;
      const elapsed=now-item.at;
      if(elapsed<0) return;
      const flight=Math.max(.25,Number(item.flightSeconds)||.9);
      if(elapsed<flight) {
        const progress=Math.max(0,Math.min(1,elapsed/flight));
        const x=item.from.x+(item.to.x-item.from.x)*progress;
        const y=item.from.y+(item.to.y-item.from.y)*progress-Math.sin(progress*Math.PI)*11;
        const angle=Math.atan2(item.to.y-item.from.y,item.to.x-item.from.x)*180/Math.PI;
        html+='<div class="strategy-grenade-projectile" style="left:'+x+'%;top:'+y+'%;'+
          spriteBackground(meta.projectile)+'transform:translate(-50%,-50%) rotate('+angle+'deg)" title="'+meta.label+' em voo"></div>';
      } else {
        const effectElapsed=elapsed-flight;
        if(effectElapsed>=grenadeDuration(item)) return;
        const size= item.type==="smoke"?112:item.type==="molotov"?112:item.type==="flash"?78:76;
        const pulse=item.type==="smoke" ? 1+Math.sin(effectElapsed*2.2)*.035 : item.type==="molotov" ? 1+Math.sin(effectElapsed*8)*.035 : 1;
        const opacity=item.type==="smoke" ? .84 : 1;
        html+='<div class="strategy-grenade-impact" data-grenade-type="'+item.type+'" style="left:'+item.to.x+'%;top:'+item.to.y+'%;width:'+size+'px;height:'+size+'px;'+
          spriteBackground(meta.effect)+'transform:translate(-50%,-50%) scale('+pulse+');opacity:'+opacity+';animation:none" title="'+meta.label+' · efeito ativo"></div>';
      }
    });
    host.innerHTML=html;
  };

  renderPlayerList = function() {
    renderPlayerListV1();
    const player=players.find(item=>item.id===selectedPlayerId);
    const action=$("#nextAction").value;
    if(GRENADE_META[action]) {
      $("#boardInstruction").textContent=player
        ? "Clique no alvo da "+GRENADE_META[action].label+". O arremesso parte da posição atual de "+player.name+" e a animação mostra o voo e o impacto."
        : "Selecione um jogador e marque pelo menos uma posição antes de escolher o alvo da granada.";
    } else {
      $("#boardInstruction").textContent=player
        ? "Clique no radar para definir a próxima posição de "+player.name+" no tempo atual."
        : "Adicione e selecione um jogador para começar a desenhar rotas.";
    }
  };
  renderTokens = function() {
    renderTokensV1();
    renderGrenades();
  };
  renderPaths = function() {
    const pathParts=players.map(player=>{
      const points=player.points.slice().sort((a,b)=>a.t-b.t);
      if(points.length<2) return "";
      const d=points.map((point,index)=>(index?"L":"M")+(point.x*10).toFixed(1)+" "+(point.y*10).toFixed(1)).join(" ");
      const selected=player.id===selectedPlayerId;
      return '<path d="'+d+'" stroke="'+esc(player.color)+'" opacity="'+(selected?1:.45)+'" stroke-width="'+(selected?4:2.4)+'"><title>'+esc(player.name)+'</title></path>';
    }).join("");
    const throwPaths=grenades.filter(item=>currentTime>=item.at && currentTime<item.at+item.flightSeconds).map(item=>{
      const x1=item.from.x*10,y1=item.from.y*10,x2=item.to.x*10,y2=item.to.y*10;
      const cx=(x1+x2)/2,cy=Math.min(y1,y2)-170;
      const color=item.type==="molotov"?"#ff9a48":item.type==="flash"?"#dcefff":item.type==="he"?"#f6a35e":"#b9ccd8";
      return '<path d="M '+x1+' '+y1+' Q '+cx+' '+cy+' '+x2+' '+y2+'" stroke="'+color+'" stroke-width="2.6" stroke-dasharray="6 7" opacity=".9"><title>Trajetória '+GRENADE_META[item.type].label+'</title></path>';
    }).join("");
    $("#strategyPathLayer").innerHTML=pathParts+throwPaths;
  };
  renderBoard = function() {
    const map=activeMap();
    const lower=map.name==="Nuke" && $("#nukeLowerLayer").checked && map.lowerRadar;
    $("#strategyRadar").src=lower?map.lowerRadar:map.radar;
    $("#strategyRadar").alt="Radar limpo de "+map.name+(lower?" — subsolo":"");
    $("#boardMapName").textContent=map.name.toUpperCase()+(lower?" / SUBSOLO":"");
    $("#nukeLayerRow").hidden=map.name!=="Nuke";
    renderSiteMarkers();
    renderPaths();
    renderTokens();
    renderPlayerList();
    renderGrenadeList();
    updateClock();
    applyReadOnlyUI();
  };
  addWaypoint = function(event) {
    if(draggingSite || event.target.closest("[data-site-marker]")) return;
    if(!canEditActiveStrategy()) { notify("Esta estratégia está compartilhada em modo de leitura."); return; }
    const player=players.find(item=>item.id===selectedPlayerId);
    if(!player) { notify("Selecione um jogador antes de marcar uma posição ou lançar uma granada."); return; }
    const point=mapPointFromEvent(event);
    const action=$("#nextAction").value;
    const time=Math.round(currentTime*4)/4;
    if(GRENADE_META[action]) {
      const origin=getPositionAt(player,time);
      if(!origin) {
        notify("Defina a posição do jogador na linha do tempo antes de arremessar.");
        return;
      }
      addGrenadeEvent(action,point,origin,player.id,time);
      return;
    }
    const frame={t:time,x:point.x,y:point.y,action:["move","run","hold","plant"].includes(action)?action:"move"};
    const existing=player.points.findIndex(item=>Math.abs(item.t-time)<.12);
    if(existing>=0) player.points[existing]=frame;
    else player.points.push(frame);
    player.points.sort((a,b)=>a.t-b.t);
    selectedGrenadeId=null;
    markDirty();renderBoard();
    notify(player.name+": posição adicionada em "+formatTime(time)+".");
  };
  startSiteDrag = function(event) {
    if(!canEditActiveStrategy()) return;
    const marker=event.target.closest("[data-site-marker]");
    if(!marker) return;
    draggingSite=marker.dataset.siteMarker;
    marker.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };
  setTime = function(value) {
    currentTime=Math.max(0,Math.min(durationSeconds,Number(value)||0));
    renderTokens();renderPaths();renderGrenadeList();updateClock();
  };
  playbackFrame = function(timestamp) {
    if(!playing) return;
    if(!lastFrame) lastFrame=timestamp;
    currentTime=Math.min(durationSeconds,currentTime+(timestamp-lastFrame)/1000);
    lastFrame=timestamp;
    renderTokens();renderPaths();updateClock();
    if(currentTime>=durationSeconds){stopPlayback();return;}
    animationId=requestAnimationFrame(playbackFrame);
  };

  loadLibraryCacheOnly = async function() {
    const {data,error}=await supabase.from("acs_strategies")
      .select("id,user_id,shared_team_id,title,map_name,side,description,payload,created_at,updated_at")
      .order("updated_at",{ascending:false});
    if(!error) strategies=data||[];
  };
  saveStrategy = async function() {
    if(!currentUser) { $("#strategyLoginModal").hidden=false; return; }
    if(!canEditActiveStrategy()) { notify("Somente o proprietário pode salvar esta estratégia."); return; }
    const title=$("#editorTitle").value.trim();
    if(!title) { notify("Informe o nome da estratégia antes de salvar."); $("#editorTitle").focus(); return; }
    const sharedTeam=$("#sharedTeamSelect").value||null;
    const row={
      title,
      map_name:$("#editorMap").value,
      side:$("#editorSide").value,
      description:$("#editorDescription").value.trim(),
      payload:payloadSnapshot(),
      shared_team_id:sharedTeam,
      updated_at:new Date().toISOString()
    };
    $("#saveStrategyButton").disabled=true;
    try {
      let result;
      if(activeStrategy?.id) {
        result=await supabase.from("acs_strategies").update(row).eq("id",activeStrategy.id)
          .select("id,user_id,shared_team_id,title,map_name,side,description,payload,created_at,updated_at").single();
      } else {
        result=await supabase.from("acs_strategies").insert({...row,user_id:currentUser.id})
          .select("id,user_id,shared_team_id,title,map_name,side,description,payload,created_at,updated_at").single();
      }
      if(result.error) throw result.error;
      activeStrategy=result.data;
      $("#editorStrategyName").textContent=title;
      setSaveState("Salvo na sua biblioteca",false);
      notify(sharedTeam?"Estratégia salva e compartilhada com a equipe.":"Estratégia salva na sua biblioteca.");
      await loadLibraryCacheOnly();
      renderLibrary();
    } catch(error) {
      notify("Falha ao salvar: "+(error.message||"erro inesperado"));
    } finally {
      $("#saveStrategyButton").disabled=false;
      applyReadOnlyUI();
    }
  };

  async function openHistory() {
    if(!activeStrategy?.id || !canEditActiveStrategy()) return;
    $("#strategyHistoryModal").hidden=false;
    $("#strategyHistoryList").innerHTML='<div class="strategy-empty"><b>Carregando histórico...</b></div>';
    const {data,error}=await supabase.from("acs_strategy_versions")
      .select("id,title,map_name,side,description,payload,created_at")
      .eq("strategy_id",activeStrategy.id)
      .order("created_at",{ascending:false});
    if(error) {
      $("#strategyHistoryList").innerHTML='<div class="strategy-empty"><b>Não foi possível abrir o histórico.</b><span>'+esc(error.message)+'</span></div>';
      return;
    }
    const rows=data||[];
    $("#strategyHistoryList").innerHTML=rows.length?rows.map(item=>{
      const date=new Date(item.created_at).toLocaleString("pt-BR");
      const nades=Array.isArray(item.payload?.grenades)?item.payload.grenades.length:0;
      return '<article class="strategy-history-card"><div><h3>'+esc(item.title)+'</h3><p>'+esc(item.map_name)+' · '+(item.side==="T"?"T":item.side==="CT"?"CT":"T e CT")+' · '+nades+' granadas</p><small>'+esc(date)+'</small></div><button class="strategy-btn strategy-btn-secondary" type="button" data-restore-version="'+item.id+'">RESTAURAR</button></article>';
    }).join(""):'<div class="strategy-empty"><b>Esta estratégia ainda não tem versões anteriores.</b><span>O histórico é criado automaticamente nos salvamentos.</span></div>';
    $("[data-restore-version]").forEach(button=>button.addEventListener("click",async()=>{
      const version=rows.find(item=>String(item.id)===button.dataset.restoreVersion);
      if(!version || !confirm("Restaurar esta versão? O estado atual será preservado no histórico.")) return;
      activeStrategy={...activeStrategy,title:version.title,map_name:version.map_name,side:version.side,description:version.description,payload:version.payload};
      readPayload(version.payload);
      $("#editorTitle").value=version.title;
      $("#editorMap").value=version.map_name;
      $("#editorSide").value=version.side;
      $("#editorDescription").value=version.description||"";
      $("#strategyHistoryModal").hidden=true;
      renderBoard();markDirty();
      await saveStrategy();
      notify("Versão restaurada. O estado anterior continua no histórico.");
    }));
  }

  function openUtilityLibrary() {
    if(!currentUser) { $("#strategyLoginModal").hidden=false; return; }
    $("#utilityMapFilter").value=activeStrategy?.map_name||"";
    $("#utilityTypeFilter").value="";
    $("#utilityLibraryModal").hidden=false;
    $("#utilityTitle").value="";
    $("#utilityDescription").value="";
    loadUtilities();
  }
  async function loadUtilities() {
    if(!currentUser || !supabase) return;
    const host=$("#utilityLibraryList");
    host.innerHTML='<div class="strategy-empty"><b>Carregando lineups...</b></div>';
    let query=supabase.from("acs_utilities")
      .select("id,user_id,title,map_name,grenade_type,side,description,throw_position,target_position,created_at")
      .eq("user_id",currentUser.id)
      .order("created_at",{ascending:false});
    const map=$("#utilityMapFilter").value;
    const type=$("#utilityTypeFilter").value;
    if(map) query=query.eq("map_name",map);
    if(type) query=query.eq("grenade_type",type);
    const {data,error}=await query;
    if(error) { host.innerHTML='<div class="strategy-empty"><b>Não foi possível carregar lineups.</b><span>'+esc(error.message)+'</span></div>'; return; }
    utilityRows=data||[];
    renderUtilities();
  }
  function renderUtilities() {
    const host=$("#utilityLibraryList");
    if(!utilityRows.length) {
      host.innerHTML='<div class="strategy-empty"><b>Nenhum lineup encontrado.</b><span>Selecione um arremesso no radar e salve-o para montar sua biblioteca.</span></div>';
      return;
    }
    host.innerHTML=utilityRows.map(item=>{
      const meta=GRENADE_META[item.grenade_type];
      const typeIndex=meta?meta.projectile:0;
      const start=item.throw_position||{};
      const target=item.target_position||{};
      const side=item.side==="T"?"T":item.side==="CT"?"CT":"T/CT";
      return '<article class="strategy-utility-card"><i class="strategy-utility-type" style="'+spriteBackground(typeIndex)+'"></i>'+
        '<div><h3>'+esc(item.title)+'</h3><p>'+esc(item.map_name)+' · '+(meta?.label||item.grenade_type)+' · '+side+'</p>'+
        '<small>Arremesso '+Number(start.x||0).toFixed(0)+'%, '+Number(start.y||0).toFixed(0)+'% → alvo '+Number(target.x||0).toFixed(0)+'%, '+Number(target.y||0).toFixed(0)+'%</small>'+
        (item.description?'<small>'+esc(item.description)+'</small>':"")+'</div>'+
        '<div class="strategy-utility-card-actions"><button class="strategy-btn strategy-btn-secondary" type="button" data-apply-utility="'+esc(item.id)+'">APLICAR</button><button class="strategy-btn strategy-btn-quiet" type="button" data-delete-utility="'+esc(item.id)+'">EXCLUIR</button></div></article>';
    }).join("");
    $("[data-apply-utility]").forEach(button=>button.addEventListener("click",()=>{
      const item=utilityRows.find(row=>row.id===button.dataset.applyUtility);
      if(item) applyUtility(item);
    }));
    $("[data-delete-utility]").forEach(button=>button.addEventListener("click",async()=>{
      const item=utilityRows.find(row=>row.id===button.dataset.deleteUtility);
      if(!item || !confirm('Excluir o lineup "'+item.title+'"?')) return;
      const {error}=await supabase.from("acs_utilities").delete().eq("id",item.id).eq("user_id",currentUser.id);
      if(error) notify("Não foi possível excluir o lineup: "+error.message);
      else { utilityRows=utilityRows.filter(row=>row.id!==item.id);renderUtilities(); }
    }));
  }
  function applyUtility(item) {
    if(!canEditActiveStrategy()) { notify("Esta estratégia está compartilhada em modo de leitura."); return; }
    const player=players.find(row=>row.id===selectedPlayerId);
    if(!player) { notify("Selecione o jogador que vai executar o lineup."); return; }
    const origin=item.throw_position||{x:0,y:0};
    const target=item.target_position||{x:0,y:0};
    const time=Math.round(currentTime*4)/4;
    const frame={t:time,x:Number(origin.x)||0,y:Number(origin.y)||0,action:"hold"};
    const existing=player.points.findIndex(point=>Math.abs(point.t-time)<.12);
    if(existing>=0) player.points[existing]=frame; else player.points.push(frame);
    player.points.sort((a,b)=>a.t-b.t);
    addGrenadeEvent(item.grenade_type,target,origin,player.id,time);
    $("#utilityLibraryModal").hidden=true;
  }
  async function saveGrenadeAsUtility(event) {
    event.preventDefault();
    const item=grenades.find(row=>row.id===selectedGrenadeId);
    if(!item) { notify("Selecione um arremesso no quadro antes de salvar um lineup."); return; }
    const title=$("#utilityTitle").value.trim();
    if(!title) { notify("Dê um nome ao lineup."); return; }
    const {error}=await supabase.from("acs_utilities").insert({
      user_id:currentUser.id,
      title,
      map_name:activeStrategy.map_name,
      grenade_type:item.type,
      side:players.find(row=>row.id===item.playerId)?.side||"both",
      description:$("#utilityDescription").value.trim(),
      throw_position:item.from,
      target_position:item.to
    });
    if(error) { notify("Não foi possível salvar o lineup: "+error.message); return; }
    notify("Lineup salvo na biblioteca de granadas.");
    $("#utilityTitle").value="";
    $("#utilityDescription").value="";
    await loadUtilities();
  }

  function loadExportImage(src) {
    return new Promise((resolve,reject)=>{
      const img=new Image();
      img.crossOrigin="anonymous";
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error("Não foi possível carregar a imagem do mapa ou dos sprites."));
      img.src=src;
    });
  }
  function exportDrawSprite(ctx,sheet,index,x,y,size,alpha) {
    ctx.save();
    ctx.globalAlpha=alpha===undefined?1:alpha;
    ctx.drawImage(sheet,(index%4)*96,Math.floor(index/4)*96,96,96,x-size/2,y-size/2,size,size);
    ctx.restore();
  }
  function exportDrawFrame(ctx,mapImage,sheet,time,size) {
    ctx.clearRect(0,0,size,size);
    ctx.fillStyle="#080d14";ctx.fillRect(0,0,size,size);
    ctx.drawImage(mapImage,0,0,size,size);
    const px=value=>value/100*size;
    const names={T:"BASE TR",CT:"BASE CT",A:"BOMB A",B:"BOMB B"};
    Object.keys(names).forEach(key=>{
      const pos=sitePositions[key];
      ctx.save();ctx.fillStyle=key==="T"?"#e2bd80":key==="CT"?"#8ac8f3":"#f0d46e";
      ctx.strokeStyle="#121b24";ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(px(pos.x),px(pos.y),size*.019,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.font="bold "+Math.max(11,size*.012)+"px Inter, sans-serif";
      ctx.textAlign="center";ctx.fillStyle="#f6fbff";ctx.shadowColor="#000";ctx.shadowBlur=5;
      ctx.fillText(names[key],px(pos.x),px(pos.y)-size*.025);ctx.restore();
    });
    players.forEach(player=>{
      const points=player.points.slice().sort((a,b)=>a.t-b.t);
      if(points.length>1) {
        ctx.save();ctx.strokeStyle=player.color;ctx.globalAlpha=player.id===selectedPlayerId?1:.45;ctx.lineWidth=size*.0035;
        ctx.lineCap="round";ctx.lineJoin="round";ctx.beginPath();
        points.forEach((point,index)=>index?ctx.lineTo(px(point.x),px(point.y)):ctx.moveTo(px(point.x),px(point.y)));
        ctx.stroke();ctx.restore();
      }
      const pos=getPositionAt(player,time);
      if(pos) {
        ctx.save();ctx.fillStyle=player.color;ctx.strokeStyle="#f6fbff";ctx.lineWidth=size*.003;
        ctx.beginPath();ctx.arc(px(pos.x),px(pos.y),size*.018,0,Math.PI*2);ctx.fill();ctx.stroke();
        ctx.font="bold "+Math.max(12,size*.012)+"px Inter,sans-serif";ctx.textAlign="center";ctx.fillStyle="#fff";
        ctx.shadowColor="#000";ctx.shadowBlur=5;ctx.fillText(player.name,px(pos.x),px(pos.y)+size*.04);ctx.restore();
      }
    });
    grenades.forEach(item=>{
      const meta=GRENADE_META[item.type];if(!meta)return;
      const elapsed=time-item.at;if(elapsed<0)return;
      const flight=item.flightSeconds||.9;
      if(elapsed<flight) {
        const progress=elapsed/flight;
        const x=item.from.x+(item.to.x-item.from.x)*progress;
        const y=item.from.y+(item.to.y-item.from.y)*progress-Math.sin(progress*Math.PI)*11;
        const x1=px(item.from.x),y1=px(item.from.y),x2=px(item.to.x),y2=px(item.to.y);
        ctx.save();ctx.strokeStyle=item.type==="molotov"?"#ff9a48":"#c9ddeb";ctx.lineWidth=size*.0025;ctx.setLineDash([size*.006,size*.007]);
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.quadraticCurveTo((x1+x2)/2,Math.min(y1,y2)-size*.17,x2,y2);ctx.stroke();ctx.restore();
        exportDrawSprite(ctx,sheet,meta.projectile,px(x),px(y),size*.055,1);
      } else if(elapsed-flight<grenadeDuration(item)) {
        const effectSize=item.type==="smoke"?.13:item.type==="molotov"?.13:item.type==="flash"?.09:.09;
        exportDrawSprite(ctx,sheet,meta.effect,px(item.to.x),px(item.to.y),size*effectSize,item.type==="smoke"?.82:1);
      }
    });
    ctx.save();ctx.fillStyle="#dbe8f5";ctx.globalAlpha=.7;ctx.font="bold "+Math.max(10,size*.011)+"px Inter,sans-serif";
    ctx.textAlign="right";ctx.fillText("ACS STRATEGY LAB",size-size*.025,size-size*.02);ctx.restore();
  }
  function downloadBlob(blob,filename) {
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),4000);
  }
  async function exportCurrentPng() {
    if(!activeStrategy) return;
    try {
      const map=activeMap();
      const lower=map.name==="Nuke" && $("#nukeLowerLayer").checked && map.lowerRadar;
      const [mapImage,sheet]=await Promise.all([loadExportImage(lower?map.lowerRadar:map.radar),loadExportImage(GRENADE_SPRITE_URL)]);
      const canvas=document.createElement("canvas");canvas.width=1200;canvas.height=1200;
      const ctx=canvas.getContext("2d");
      exportDrawFrame(ctx,mapImage,sheet,currentTime,1200);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      if(!blob) throw new Error("O navegador não conseguiu gerar o PNG.");
      downloadBlob(blob,(activeStrategy.title||"estrategia").replace(/[^a-z0-9-_]+/gi,"-")+".png");
    } catch(error) { notify("Falha ao exportar PNG: "+error.message); }
  }
  async function exportRoundVideo() {
    if(exportBusy || !activeStrategy) return;
    if(!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      notify("Este navegador não oferece gravação WebM. Use a exportação PNG.");
      return;
    }
    const button=$("#exportVideoButton");
    const previous=button.textContent;
    exportBusy=true;button.disabled=true;button.textContent="PREPARANDO...";
    try {
      const map=activeMap();
      const lower=map.name==="Nuke" && $("#nukeLowerLayer").checked && map.lowerRadar;
      const [mapImage,sheet]=await Promise.all([loadExportImage(lower?map.lowerRadar:map.radar),loadExportImage(GRENADE_SPRITE_URL)]);
      const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1080;
      const ctx=canvas.getContext("2d");
      const stream=canvas.captureStream(30);
      const mime=MediaRecorder.isTypeSupported("video/webm;codecs=vp9")?"video/webm;codecs=vp9":
        MediaRecorder.isTypeSupported("video/webm;codecs=vp8")?"video/webm;codecs=vp8":"video/webm";
      const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4500000});
      const chunks=[];
      recorder.ondataavailable=event=>{if(event.data&&event.data.size)chunks.push(event.data);};
      const stopped=new Promise((resolve,reject)=>{
        recorder.onerror=event=>reject(event.error||new Error("Falha na gravação WebM."));
        recorder.onstop=resolve;
      });
      recorder.start(250);
      button.textContent="GRAVANDO...";
      const started=performance.now();
      const frame=timestamp=>{
        const time=Math.min(durationSeconds,(timestamp-started)/1000);
        exportDrawFrame(ctx,mapImage,sheet,time,1080);
        if(time>=durationSeconds) recorder.stop();
        else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      await stopped;
      stream.getTracks().forEach(track=>track.stop());
      const blob=new Blob(chunks,{type:"video/webm"});
      if(!blob.size) throw new Error("A gravação ficou vazia.");
      downloadBlob(blob,(activeStrategy.title||"estrategia").replace(/[^a-z0-9-_]+/gi,"-")+".webm");
      notify("Vídeo WebM exportado.");
    } catch(error) {
      notify("Falha ao exportar vídeo: "+error.message);
    } finally {
      exportBusy=false;button.disabled=false;button.textContent=previous;
    }
  }

  function initStrategyLabV2() {
    $("#historyButton").addEventListener("click",openHistory);
    $("[data-close-history]").forEach(button=>button.addEventListener("click",()=>$("#strategyHistoryModal").hidden=true));
    $("#strategyHistoryModal").addEventListener("click",event=>{if(event.target.id==="strategyHistoryModal")event.currentTarget.hidden=true;});
    $("#utilityLibraryButton").addEventListener("click",openUtilityLibrary);
    $("#saveGrenadeUtilityButton").addEventListener("click",()=>{
      if(!selectedGrenadeId) {notify("Selecione um arremesso na lista de granadas.");return;}
      const item=grenades.find(row=>row.id===selectedGrenadeId);
      openUtilityLibrary();
      $("#utilityTitle").value=item?GRENADE_META[item.type].label+" — "+activeStrategy.map_name:"";
      $("#utilityDescription").value="";
      $("#utilityTitle").focus();
    });
    $("[data-close-utility]").forEach(button=>button.addEventListener("click",()=>$("#utilityLibraryModal").hidden=true));
    $("#utilityLibraryModal").addEventListener("click",event=>{if(event.target.id==="utilityLibraryModal")event.currentTarget.hidden=true;});
    $("#utilityMapFilter").addEventListener("change",loadUtilities);
    $("#utilityTypeFilter").addEventListener("change",loadUtilities);
    $("#refreshUtilitiesButton").addEventListener("click",loadUtilities);
    $("#saveUtilityForm").addEventListener("submit",saveGrenadeAsUtility);
    $("#historyButton").hidden=true;
    $("#exportPngButton").addEventListener("click",exportCurrentPng);
    $("#exportVideoButton").addEventListener("click",exportRoundVideo);
    $("#sharedTeamSelect").addEventListener("change",markDirty);
    $("#nextAction").addEventListener("change",()=>{
      const value=$("#nextAction").value;
      $("#boardInstruction").textContent=GRENADE_META[value]
        ? "Selecione um jogador posicionado e clique no alvo da "+GRENADE_META[value].label+". O arremesso será animado a partir da posição atual."
        : "Selecione um jogador e clique no radar para inserir o próximo ponto de movimentação.";
    });
    $("#durationInput").addEventListener("change",()=>{if(canEditActiveStrategy())markDirty();});
    supabase.auth.onAuthStateChange((_event,session)=>{
      currentUser=session?.user||null;
      if(currentUser) loadMyTeams();
    });
    $("#accountAction").addEventListener("click",()=>{utilityRows=[];myTeams=[];});
    $("#utilityLibraryModal").hidden=true;
    $("#strategyHistoryModal").hidden=true;
  }

  document.addEventListener("DOMContentLoaded",init);
  document.addEventListener("DOMContentLoaded",initStrategyLabV2);
})();