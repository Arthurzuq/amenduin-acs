(() => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
  const MAPS = [
    {name:"Ancient",id:"de_ancient",scale:5,radar:"assets/strategy/radars/de_ancient_radar_psd.png"},
    {name:"Anubis",id:"de_anubis",scale:5.22,radar:"assets/strategy/radars/de_anubis_radar_psd.png"},
    {name:"Cache",id:"de_cache",scale:5.5,radar:"assets/strategy/radars/de_cache_radar_psd.png"},
    {name:"Dust II",id:"de_dust2",scale:4.4,radar:"assets/strategy/radars/de_dust2_radar_psd.png"},
    {name:"Inferno",id:"de_inferno",scale:4.9,radar:"assets/strategy/radars/de_inferno_radar_psd.png"},
    {name:"Mirage",id:"de_mirage",scale:5,radar:"assets/strategy/radars/de_mirage_radar_psd.png"},
    {name:"Nuke",id:"de_nuke",scale:7,radar:"assets/strategy/radars/de_nuke_radar_psd.png",lowerRadar:"assets/strategy/radars/de_nuke_lower_radar_psd.png"}
  ];
  const COLORS = ["#f0c66a","#73b7ee","#e98c83","#8acb9f","#c59ae8","#f19bbf","#a9c6d8","#d1d77c","#e6a37b","#8ed1cf"];
  const ACTION_LABELS = {spawn:"Posição inicial",move:"Movimentação",run:"Corrida",hold:"Segurar posição",smoke:"Smoke",flash:"Flashbang",molotov:"Molotov / Incendiária",he:"Granada HE",plant:"Plant"};
  const DEFAULT_SITES = {
    "Ancient":{T:{x:48.5,y:87},CT:{x:51,y:17},A:{x:31,y:25},B:{x:80,y:40}},
    "Anubis":{T:{x:58,y:93},CT:{x:61,y:22},A:{x:22,y:29},B:{x:78,y:30}},
    "Cache":{T:{x:88.775,y:58.5},CT:{x:9.775,y:47.3},A:{x:32.5,y:26},B:{x:34.5,y:79}},
    "Dust II":{T:{x:39,y:91},CT:{x:62,y:21},A:{x:80,y:16},B:{x:21,y:12}},
    "Inferno":{T:{x:10,y:67},CT:{x:90,y:35},A:{x:81,y:69},B:{x:49,y:22}},
    "Mirage":{T:{x:87,y:36},CT:{x:28,y:70},A:{x:54,y:76},B:{x:23,y:28}},
    "Nuke":{T:{x:19,y:54},CT:{x:82,y:45},A:{x:58,y:48},B:{x:58,y:58}}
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
    $("#timelineRange").addEventListener("input",event=>{stopPlayback();setStage(event.target.value);});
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
      action: ["spawn","move","run","hold","plant"].includes(point.action) ? point.action : "move"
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
    ["editorTitle","editorMap","editorSide","editorDescription","sharedTeamSelect","newPlayerName","newPlayerSide","nextAction","grenadeThrowMode","durationInput"]
      .forEach(id => { const el=$("#"+id); if(el) el.disabled=readOnly; });
    ["addPlayerButton","undoWaypointButton","saveStrategyButton","utilityLibraryButton","saveGrenadeUtilityButton","addStepButton"]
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

  // Strategy Lab v3: true local radar assets, stage clock, route planning and resilient saves.
  const readPayloadV2 = readPayload;
  const payloadSnapshotV2 = payloadSnapshot;
  const openEditorV2 = openEditor;
  const getPositionAtV2 = getPositionAt;
  const walkGridCache = new Map();
  const WALK_GRID_SIZE = 144;
  const MAX_STEPS = 60;
  const ROUND_LENGTH_SECONDS = 115;
  const PLANTED_BOMB_SECONDS = 40;
  let stageCount = 30;
  let stageDurationSeconds = ROUND_LENGTH_SECONDS/30;
  let roundPlantTime = null;

  function closePoint(a,b,epsilon=.25) {
    return !!a && !!b && Math.abs(Number(a.x)-Number(b.x))<=epsilon && Math.abs(Number(a.y)-Number(b.y))<=epsilon;
  }
  readPayload = function(payload) {
    const source = payload && typeof payload === "object" ? payload : defaultPayload();
    const patched = {...source,sitePositions:{...(source.sitePositions||{})}};
    const oldMirage = {T:{x:50,y:92},CT:{x:50,y:8},A:{x:76,y:27},B:{x:24,y:34}};
    if(activeStrategy?.map_name==="Mirage") {
      for(const key of ["T","CT","A","B"]) {
        if(!source.sitePositions?.[key] || closePoint(source.sitePositions[key],oldMirage[key])) {
          patched.sitePositions[key]=defaultSites("Mirage")[key];
        }
      }
    }
    readPayloadV2(patched);
    const savedPlayers=Array.isArray(source.players)?source.players:[];
    players.forEach((player,index)=>{
      const saved=savedPlayers.find(item=>item.id===player.id)||savedPlayers[index];
      if(!saved || !Array.isArray(saved.points)) return;
      player.points.forEach((point,pointIndex)=>{
        const route=saved.points[pointIndex]?.path;
        if(Array.isArray(route) && route.length>=2) point.path=route.map(p=>({x:Number(p.x),y:Number(p.y)}));
      });
    });
    stageCount=Math.max(1,Math.min(MAX_STEPS,Math.round(Number(source.stageCount)||30)));
    stageDurationSeconds=Math.max(.5,Math.min(6,Number(source.stageDurationSeconds)||ROUND_LENGTH_SECONDS/30));
    durationSeconds=stageCount*stageDurationSeconds;
    currentTime=0;
    roundPlantTime=null;
    players.forEach(player=>player.points.forEach(point=>{
      if(point.action==="plant" && (roundPlantTime===null || point.t<roundPlantTime)) roundPlantTime=point.t;
    }));
    if(!Array.isArray(source.grenades)) {
      grenades.forEach(item=>{
        item.arcHeight=Number(item.arcHeight)||7;
        item.throwMode=item.throwMode||"auto";
      });
    } else {
      grenades.forEach(item=>{
        item.arcHeight=Number(item.arcHeight)||7;
        item.throwMode=item.throwMode||"auto";
      });
    }
  };
  payloadSnapshot = function() {
    const base=payloadSnapshotV2();
    base.version=3;
    base.stageCount=stageCount;
    base.stageDurationSeconds=stageDurationSeconds;
    base.roundDurationSeconds=ROUND_LENGTH_SECONDS;
    base.bombDurationSeconds=PLANTED_BOMB_SECONDS;
    base.durationSeconds=durationSeconds;
    base.players=players.map(player=>({
      id:player.id,name:player.name,side:player.side,color:player.color,
      points:player.points.map(point=>({
        t:Number(point.t),x:Number(point.x),y:Number(point.y),action:point.action,
        ...(Array.isArray(point.path)?{path:point.path.map(p=>({x:Number(p.x),y:Number(p.y)}))}:{})
      }))
    }));
    base.grenades=grenades.map(item=>({
      id:item.id,type:item.type,playerId:item.playerId,at:Number(item.at),
      flightSeconds:Number(item.flightSeconds),effectDuration:grenadeDuration(item),
      arcHeight:Number(item.arcHeight)||7,throwMode:item.throwMode||"auto",
      highArc:!!item.highArc,
      from:{x:Number(item.from.x),y:Number(item.from.y)},
      to:{x:Number(item.to.x),y:Number(item.to.y)}
    }));
    base.sitePositions={...sitePositions};
    return base;
  };

  function activeRadarUrl() {
    const map=activeMap();
    return map.name==="Nuke" && $("#nukeLowerLayer").checked && map.lowerRadar ? map.lowerRadar : map.radar;
  }
  function loadImageSameOrigin(src) {
    return new Promise((resolve,reject)=>{
      const image=new Image();
      image.onload=()=>resolve(image);
      image.onerror=()=>reject(new Error("Não foi possível carregar o arquivo local: "+src));
      image.src=src;
    });
  }
  async function getWalkGrid(map=activeMap()) {
    const url=map.name==="Nuke" && $("#nukeLowerLayer").checked && map.lowerRadar ? map.lowerRadar : map.radar;
    const key=map.name+":"+url;
    if(walkGridCache.has(key)) return walkGridCache.get(key);
    const promise=(async()=>{
      const image=await loadImageSameOrigin(url);
      const canvas=document.createElement("canvas");
      canvas.width=WALK_GRID_SIZE;canvas.height=WALK_GRID_SIZE;
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      ctx.drawImage(image,0,0,WALK_GRID_SIZE,WALK_GRID_SIZE);
      const pixels=ctx.getImageData(0,0,WALK_GRID_SIZE,WALK_GRID_SIZE).data;
      const walk=new Uint8Array(WALK_GRID_SIZE*WALK_GRID_SIZE);
      let count=0;
      for(let i=0;i<walk.length;i++){
        const offset=i*4;
        const alpha=pixels[offset+3];
        const luminance=.2126*pixels[offset]+.7152*pixels[offset+1]+.0722*pixels[offset+2];
        // Radar floors are opaque colored regions; the black void/walls are transparent or near-black.
        if(alpha>55 && luminance>27){walk[i]=1;count++;}
      }
      if(count<WALK_GRID_SIZE*WALK_GRID_SIZE*.035) throw new Error("A máscara de navegação do radar não pôde ser interpretada.");
      return {walk,size:WALK_GRID_SIZE,key,url};
    })();
    walkGridCache.set(key,promise);
    try{return await promise;}catch(error){walkGridCache.delete(key);throw error;}
  }
  function pointToGrid(point,size=WALK_GRID_SIZE) {
    return {
      x:Math.max(0,Math.min(size-1,Math.round(Number(point.x)/100*(size-1)))),
      y:Math.max(0,Math.min(size-1,Math.round(Number(point.y)/100*(size-1))))
    };
  }
  function findNearestWalkable(grid,point,radius=9) {
    const size=grid.size;
    const origin=pointToGrid(point,size);
    const index=(origin.y*size)+origin.x;
    if(grid.walk[index]) return origin;
    let best=null,bestDistance=Infinity;
    for(let r=1;r<=radius;r++){
      for(let y=Math.max(0,origin.y-r);y<=Math.min(size-1,origin.y+r);y++){
        for(let x=Math.max(0,origin.x-r);x<=Math.min(size-1,origin.x+r);x++){
          if(Math.max(Math.abs(x-origin.x),Math.abs(y-origin.y))!==r) continue;
          if(!grid.walk[y*size+x]) continue;
          const distance=(x-origin.x)**2+(y-origin.y)**2;
          if(distance<bestDistance){best={x,y};bestDistance=distance;}
        }
      }
      if(best) return best;
    }
    return null;
  }
  function heapPush(heap,node) {
    heap.push(node);
    let i=heap.length-1;
    while(i>0){
      const p=Math.floor((i-1)/2);
      if(heap[p].f<=node.f) break;
      heap[i]=heap[p];i=p;
    }
    heap[i]=node;
  }
  function heapPop(heap) {
    if(!heap.length) return null;
    const root=heap[0],last=heap.pop();
    if(heap.length){
      let i=0;
      while(true){
        let child=i*2+1;
        if(child>=heap.length) break;
        if(child+1<heap.length && heap[child+1].f<heap[child].f) child++;
        if(heap[child].f>=last.f) break;
        heap[i]=heap[child];i=child;
      }
      heap[i]=last;
    }
    return root;
  }
  function walkLineClear(grid,a,b) {
    const size=grid.size;
    const dx=b.x-a.x,dy=b.y-a.y;
    const steps=Math.max(Math.abs(dx),Math.abs(dy))*2;
    for(let i=0;i<=steps;i++){
      const t=steps?i/steps:0;
      const x=Math.max(0,Math.min(size-1,Math.round(a.x+dx*t)));
      const y=Math.max(0,Math.min(size-1,Math.round(a.y+dy*t)));
      if(!grid.walk[y*size+x]) return false;
    }
    return true;
  }
  function smoothGridPath(grid,path) {
    if(path.length<3) return path;
    const result=[path[0]];
    let anchor=0;
    while(anchor<path.length-1){
      let candidate=path.length-1;
      while(candidate>anchor+1 && !walkLineClear(grid,path[anchor],path[candidate])) candidate--;
      result.push(path[candidate]);anchor=candidate;
    }
    return result;
  }
  function findWalkPath(grid,startPoint,targetPoint) {
    const size=grid.size;
    const start=findNearestWalkable(grid,startPoint,10);
    const goal=findNearestWalkable(grid,targetPoint,10);
    if(!start||!goal) return null;
    const startIndex=start.y*size+start.x,goalIndex=goal.y*size+goal.x;
    const gScore=new Float32Array(size*size);gScore.fill(Infinity);gScore[startIndex]=0;
    const cameFrom=new Int32Array(size*size);cameFrom.fill(-1);
    const closed=new Uint8Array(size*size);
    const heap=[];
    const heuristic=(x,y)=>Math.max(Math.abs(goal.x-x),Math.abs(goal.y-y))+(Math.SQRT2-1)*Math.min(Math.abs(goal.x-x),Math.abs(goal.y-y));
    heapPush(heap,{index:startIndex,f:heuristic(start.x,start.y)});
    const neighbors=[[-1,0,1],[1,0,1],[0,-1,1],[0,1,1],[-1,-1,Math.SQRT2],[1,-1,Math.SQRT2],[-1,1,Math.SQRT2],[1,1,Math.SQRT2]];
    let found=false;
    while(heap.length){
      const current=heapPop(heap);
      const index=current.index;
      if(closed[index]) continue;
      if(index===goalIndex){found=true;break;}
      closed[index]=1;
      const x=index%size,y=Math.floor(index/size);
      for(const [dx,dy,cost] of neighbors){
        const nx=x+dx,ny=y+dy;
        if(nx<0||ny<0||nx>=size||ny>=size) continue;
        const next=ny*size+nx;
        if(!grid.walk[next]||closed[next]) continue;
        if(dx&&dy&&(!grid.walk[y*size+nx]||!grid.walk[ny*size+x])) continue;
        const tentative=gScore[index]+cost;
        if(tentative<gScore[next]){
          cameFrom[next]=index;gScore[next]=tentative;
          heapPush(heap,{index:next,f:tentative+heuristic(nx,ny)});
        }
      }
    }
    if(!found) return null;
    const raw=[];
    let cursor=goalIndex;
    raw.push({x:cursor%size,y:Math.floor(cursor/size)});
    while(cursor!==startIndex){
      cursor=cameFrom[cursor];
      if(cursor<0) return null;
      raw.push({x:cursor%size,y:Math.floor(cursor/size)});
    }
    raw.reverse();
    return smoothGridPath(grid,raw).map(p=>({
      x:p.x/(size-1)*100,
      y:p.y/(size-1)*100
    }));
  }
  function lineBlockedByMap(grid,from,to) {
    const a=pointToGrid(from,grid.size),b=pointToGrid(to,grid.size);
    return !walkLineClear(grid,a,b);
  }
  function polylinePosition(path,ratio) {
    if(!Array.isArray(path)||path.length<2) return path?.[0]||null;
    const lengths=[];let total=0;
    for(let i=1;i<path.length;i++){
      const length=Math.hypot(path[i].x-path[i-1].x,path[i].y-path[i-1].y);
      lengths.push(length);total+=length;
    }
    if(total<.0001) return path[path.length-1];
    let remaining=Math.max(0,Math.min(1,ratio))*total;
    for(let i=0;i<lengths.length;i++){
      if(remaining<=lengths[i]||i===lengths.length-1){
        const t=lengths[i]?remaining/lengths[i]:0;
        return {x:path[i].x+(path[i+1].x-path[i].x)*t,y:path[i].y+(path[i+1].y-path[i].y)*t};
      }
      remaining-=lengths[i];
    }
    return path[path.length-1];
  }
  getPositionAt = function(player,time) {
    const points=player.points.slice().sort((a,b)=>a.t-b.t);
    if(!points.length) return null;
    if(time<=points[0].t) return points[0];
    if(time>=points[points.length-1].t) return points[points.length-1];
    const right=points.findIndex(point=>point.t>=time);
    const left=points[right-1],next=points[right];
    if(!next||!left) return points[points.length-1];
    const ratio=(time-left.t)/Math.max(.001,next.t-left.t);
    if(Array.isArray(next.path)&&next.path.length>=2) {
      const pos=polylinePosition(next.path,ratio);
      return {...pos,action:ratio<.5?left.action:next.action};
    }
    return {x:left.x+(next.x-left.x)*ratio,y:left.y+(next.y-left.y)*ratio,action:ratio<.5?left.action:next.action};
  };
  async function migrateLegacyRoutes() {
    const grid=await getWalkGrid();
    for(const player of players){
      player.points.sort((a,b)=>a.t-b.t);
      for(let i=1;i<player.points.length;i++){
        const prev=player.points[i-1],next=player.points[i];
        if(!Array.isArray(next.path)||next.path.length<2){
          const route=findWalkPath(grid,prev,next);
          if(route) next.path=route;
        }
      }
    }
  }
  function getStageIndex(time=currentTime) {
    return Math.max(0,Math.min(stageCount-1,Math.floor(Math.max(0,time)/stageDurationSeconds+1e-7)));
  }
  function setStage(index) {
    const bounded=Math.max(0,Math.min(stageCount-1,Math.round(Number(index)||0)));
    setTime(bounded*stageDurationSeconds);
  }
  function formatClock(seconds) {
    const value=Math.max(0,Math.ceil(Number(seconds)||0));
    return Math.floor(value/60)+":"+String(value%60).padStart(2,"0");
  }
  function findPlantTime() {
    let found=null;
    players.forEach(player=>player.points.forEach(point=>{
      if(point.action==="plant" && (found===null||point.t<found)) found=point.t;
    }));
    return found;
  }
  updateClock = function() {
    const step=getStageIndex(currentTime);
    $("#timelineRange").min="0";
    $("#timelineRange").max=String(Math.max(0,stageCount-1));
    $("#timelineRange").step="1";
    $("#timelineRange").value=String(step);
    $("#timelineClock").textContent="ETAPA "+String(step+1).padStart(2,"0")+" / "+stageCount;
    $("#stepReadout").textContent="ETAPA "+String(step+1).padStart(2,"0")+" / "+stageCount;
    const plantedAt=findPlantTime();
    if(plantedAt!==null && currentTime>=plantedAt){
      $("#roundClockLabel").textContent="BOMBA";
      $("#roundClock").textContent=formatClock(PLANTED_BOMB_SECONDS-(currentTime-plantedAt));
      $("#roundClock").classList.toggle("is-expired",currentTime-plantedAt>=PLANTED_BOMB_SECONDS);
    } else {
      $("#roundClockLabel").textContent="ROUND";
      $("#roundClock").textContent=formatClock(ROUND_LENGTH_SECONDS-currentTime);
      $("#roundClock").classList.remove("is-expired");
    }
    $("#durationInput").value=String(stageDurationSeconds);
  };
  setTime = function(value) {
    currentTime=Math.max(0,Math.min(durationSeconds,Number(value)||0));
    renderTokens();renderPaths();renderGrenadeList();updateClock();
  };
  updateDuration = function() {
    const next=Math.max(.5,Math.min(6,Number($("#durationInput").value)||stageDurationSeconds));
    const currentStage=getStageIndex(currentTime);
    stageDurationSeconds=next;
    durationSeconds=stageCount*stageDurationSeconds;
    currentTime=currentStage*stageDurationSeconds;
    $("#timelineRange").max=String(stageCount-1);
    markDirty();renderBoard();
  };
  openEditor = function() {
    openEditorV2();
    $("#timelineRange").min="0";
    $("#timelineRange").max=String(stageCount-1);
    $("#timelineRange").step="1";
    $("#timelineRange").value="0";
    $("#durationInput").value=String(stageDurationSeconds);
    $("#grenadeThrowMode").value="auto";
    $("#stepReadout").textContent="ETAPA 01 / "+stageCount;
    updateClock();
    getWalkGrid().then(()=>migrateLegacyRoutes().then(()=>renderBoard())).catch(error=>{
      console.error("ACS path planner:",error);
      notify("O radar local abriu, mas a navegação não pôde ser calculada: "+error.message);
    });
  };
  async function addWaypointV3(event) {
    if(draggingSite || event.target.closest("[data-site-marker]")) return;
    if(!canEditActiveStrategy()){notify("Esta estratégia está compartilhada em modo de leitura.");return;}
    const player=players.find(item=>item.id===selectedPlayerId);
    if(!player){notify("Selecione um jogador antes de marcar uma posição ou lançar uma granada.");return;}
    const clickPoint=mapPointFromEvent(event);
    const time=getStageIndex(currentTime)*stageDurationSeconds;
    const action=$("#nextAction").value;
    if(GRENADE_META[action]){
      const origin=getPositionAt(player,time);
      if(!origin){notify("Defina a posição inicial do jogador antes de arremessar.");return;}
      try{
        const grid=await getWalkGrid();
        const target=findNearestWalkable(grid,clickPoint,8);
        if(!target){notify("O alvo está fora da área jogável do radar.");return;}
        const snapped={x:target.x/(grid.size-1)*100,y:target.y/(grid.size-1)*100};
        await addGrenadeEvent(action,snapped,origin,player.id,time,grid);
      }catch(error){notify("Não foi possível calcular o arremesso: "+error.message);}
      return;
    }
    try{
      const grid=await getWalkGrid();
      const origin=getPositionAt(player,time);
      const targetNode=findNearestWalkable(grid,clickPoint,8);
      if(!targetNode){notify("Esse ponto está fora da área caminhável. Escolha uma posição dentro do mapa.");return;}
      const target={x:targetNode.x/(grid.size-1)*100,y:targetNode.y/(grid.size-1)*100};
      let route=null;
      if(origin){
        const startNode=findNearestWalkable(grid,origin,8);
        if(!startNode){notify("A posição atual do jogador não está numa área caminhável.");return;}
        const start={x:startNode.x/(grid.size-1)*100,y:startNode.y/(grid.size-1)*100};
        route=findWalkPath(grid,start,target);
        if(!route){notify("Não encontrei um caminho livre entre essas posições. Escolha outro destino.");return;}
      }
      const frame={t:time,x:target.x,y:target.y,action:["move","run","hold","plant"].includes(action)?action:"move"};
      if(route && route.length>=2) frame.path=route;
      const existing=player.points.findIndex(item=>Math.abs(item.t-time)<.08);
      if(existing>=0) player.points[existing]=frame;else player.points.push(frame);
      player.points.sort((a,b)=>a.t-b.t);
      roundPlantTime=findPlantTime();
      selectedGrenadeId=null;
      markDirty();renderBoard();
      notify(player.name+": "+(action==="plant"?"plant registrado": "ação adicionada")+" na etapa "+(getStageIndex(time)+1)+".");
    }catch(error){
      console.error("ACS walk path:",error);
      notify("Não foi possível calcular o caminho: "+error.message);
    }
  }
  addWaypoint = addWaypointV3;

  function chooseThrowMode(distance,requested) {
    if(requested && requested!=="auto") return requested;
    if(distance<440) return "underhand";
    if(distance<980) return "both";
    return "full";
  }
  function estimateGrenadeFlight(type,from,to,grid) {
    const dx=(to.x-from.x)/100*1024,dy=(to.y-from.y)/100*1024;
    const worldDistance=Math.hypot(dx,dy)*(activeMap().scale||5);
    const requested=$("#grenadeThrowMode")?.value||"auto";
    const mode=chooseThrowMode(worldDistance,requested);
    const speeds={underhand:420,both:610,full:760,jumpthrow:810};
    const speed=speeds[mode]||760;
    const typeFactor={smoke:1.0,flash:.95,he:.92,molotov:1.08}[type]||1;
    const highArc=grid?lineBlockedByMap(grid,from,to):false;
    const jumpBonus=mode==="jumpthrow"?.18:0;
    const overhead=highArc?.28:0;
    const flightSeconds=Math.max(.38,Math.min(2.8,worldDistance/(speed*typeFactor)+.24+jumpBonus+overhead));
    const baseArc=mode==="underhand"?4.5:mode==="both"?7:mode==="jumpthrow"?14:10;
    const arcHeight=Math.max(4,Math.min(20,baseArc+worldDistance/500));
    return {mode,worldDistance,flightSeconds,arcHeight:highArc?Math.min(23,arcHeight+6):arcHeight,highArc};
  }
  function parabolaOffset(progress,arcHeight) {
    const p=Math.max(0,Math.min(1,progress));
    return 4*(Number(arcHeight)||7)*p*(1-p);
  }
  addGrenadeEvent = async function(type,target,origin,playerId,at,knownGrid=null) {
    const meta=GRENADE_META[type];
    if(!meta) return;
    const grid=knownGrid||await getWalkGrid();
    const trajectory=estimateGrenadeFlight(type,origin,target,grid);
    const item={
      id:newId(),type,playerId,at:Math.max(0,Number(at)||0),
      flightSeconds:trajectory.flightSeconds,effectDuration:meta.duration,
      arcHeight:trajectory.arcHeight,throwMode:trajectory.mode,highArc:trajectory.highArc,
      worldDistance:trajectory.worldDistance,
      from:{x:Number(origin.x),y:Number(origin.y)},to:{x:Number(target.x),y:Number(target.y)}
    };
    grenades.push(item);grenades.sort((a,b)=>a.at-b.at);
    selectedGrenadeId=item.id;
    markDirty();renderBoard();
    notify(meta.label+": voo estimado em "+trajectory.flightSeconds.toFixed(2)+" s"+(trajectory.highArc?" · arco por cima do obstáculo":"")+".");
  };
  applyUtility = async function(item) {
    if(!canEditActiveStrategy()){notify("Esta estratégia está compartilhada em modo de leitura.");return;}
    const player=players.find(row=>row.id===selectedPlayerId);
    if(!player){notify("Selecione o jogador que vai executar o lineup.");return;}
    const origin=item.throw_position||{x:0,y:0},target=item.target_position||{x:0,y:0};
    const time=getStageIndex(currentTime)*stageDurationSeconds;
    const grid=await getWalkGrid();
    const snappedStart=findNearestWalkable(grid,origin,8);
    const snappedTarget=findNearestWalkable(grid,target,8);
    if(!snappedStart||!snappedTarget){notify("Esse lineup não fica dentro da área caminhável do radar.");return;}
    const start={x:snappedStart.x/(grid.size-1)*100,y:snappedStart.y/(grid.size-1)*100};
    const finish={x:snappedTarget.x/(grid.size-1)*100,y:snappedTarget.y/(grid.size-1)*100};
    const frame={t:time,x:start.x,y:start.y,action:"hold"};
    const existing=player.points.findIndex(point=>Math.abs(point.t-time)<.08);
    if(existing>=0)player.points[existing]=frame;else player.points.push(frame);
    player.points.sort((a,b)=>a.t-b.t);
    await addGrenadeEvent(item.grenade_type,finish,start,player.id,time,grid);
    $("#utilityLibraryModal").hidden=true;
  };
  renderGrenades = function() {
    const host=$("#strategyGrenadeLayer");
    if(!host)return;
    const now=currentTime;
    let html="";
    grenades.forEach(item=>{
      const meta=GRENADE_META[item.type];if(!meta)return;
      const elapsed=now-item.at;if(elapsed<0)return;
      const flight=Math.max(.25,Number(item.flightSeconds)||.9);
      if(elapsed<flight){
        const p=elapsed/flight;
        const x=item.from.x+(item.to.x-item.from.x)*p;
        const y=item.from.y+(item.to.y-item.from.y)*p-parabolaOffset(p,item.arcHeight||8);
        const angle=Math.atan2(item.to.y-item.from.y,item.to.x-item.from.x)*180/Math.PI;
        html+='<div class="strategy-grenade-projectile" style="left:'+x+'%;top:'+y+'%;'+spriteBackground(meta.projectile)+'transform:translate(-50%,-50%) rotate('+angle+'deg)" title="'+meta.label+' em voo"></div>';
      }else{
        const effectElapsed=elapsed-flight;
        if(effectElapsed>=grenadeDuration(item))return;
        const size=item.type==="smoke"?112:item.type==="molotov"?112:item.type==="flash"?78:76;
        const pulse=item.type==="smoke"?1+Math.sin(effectElapsed*2.2)*.035:item.type==="molotov"?1+Math.sin(effectElapsed*8)*.035:1;
        const opacity=item.type==="smoke"?.84:1;
        html+='<div class="strategy-grenade-impact" data-grenade-type="'+item.type+'" style="left:'+item.to.x+'%;top:'+item.to.y+'%;width:'+size+'px;height:'+size+'px;'+spriteBackground(meta.effect)+'transform:translate(-50%,-50%) scale('+pulse+');opacity:'+opacity+';animation:none" title="'+meta.label+' · efeito ativo"></div>';
      }
    });
    host.innerHTML=html;
  };
  renderPaths = function() {
    const paths=players.map(player=>{
      const points=player.points.slice().sort((a,b)=>a.t-b.t);
      if(points.length<2)return "";
      const commands=[];
      points.forEach((point,index)=>{
        if(index===0){commands.push("M"+(point.x*10).toFixed(2)+" "+(point.y*10).toFixed(2));return;}
        const route=Array.isArray(point.path)&&point.path.length>=2?point.path:[points[index-1],point];
        route.forEach((pos,j)=>{if(index===1&&j===0)return; if(j===0&&index>1)return;commands.push("L"+(pos.x*10).toFixed(2)+" "+(pos.y*10).toFixed(2));});
      });
      const selected=player.id===selectedPlayerId;
      return '<path d="'+commands.join(" ")+'" stroke="'+esc(player.color)+'" opacity="'+(selected?1:.45)+'" stroke-width="'+(selected?4:2.4)+'"><title>'+esc(player.name)+'</title></path>';
    }).join("");
    const throws=grenades.filter(item=>currentTime>=item.at&&currentTime<item.at+item.flightSeconds).map(item=>{
      const p=(currentTime-item.at)/item.flightSeconds;
      const x1=item.from.x*10,y1=item.from.y*10,x2=item.to.x*10,y2=item.to.y*10;
      const peak=Math.max(8,(item.arcHeight||8)*10);
      const cx=(x1+x2)/2,cy=(y1+y2)/2-(Number(item.arcHeight)||8)*20;
      const color=item.type==="molotov"?"#ff9a48":item.type==="flash"?"#dcefff":item.type==="he"?"#f6a35e":"#b9ccd8";
      return '<path d="M '+x1+' '+y1+' Q '+cx+' '+cy+' '+x2+' '+y2+'" stroke="'+color+'" stroke-width="2.6" stroke-dasharray="6 7" opacity=".9"><title>Trajetória '+GRENADE_META[item.type].label+(item.highArc?" · arco alto":"")+'</title></path>';
    }).join("");
    $("#strategyPathLayer").innerHTML=paths+throws;
  };
  renderBoard = function() {
    const map=activeMap();
    const lower=map.name==="Nuke"&&$("#nukeLowerLayer").checked&&map.lowerRadar;
    $("#strategyRadar").src=lower?map.lowerRadar:map.radar;
    $("#strategyRadar").alt="Radar limpo de "+map.name+(lower?" — subsolo":"");
    $("#boardMapName").textContent=map.name.toUpperCase()+(lower?" / SUBSOLO":"");
    $("#nukeLayerRow").hidden=map.name!=="Nuke";
    renderSiteMarkers();renderPaths();renderTokens();renderPlayerList();renderGrenadeList();
    updateClock();applyReadOnlyUI();
  };
  saveStrategy = async function() {
    if(!supabase){notify("Supabase não está conectado. Atualize a página e entre novamente.");return;}
    if(!currentUser){$("#strategyLoginModal").hidden=false;return;}
    if(activeStrategy?.id && !canEditActiveStrategy()){notify("Somente o proprietário pode salvar esta estratégia.");return;}
    const title=$("#editorTitle").value.trim();
    if(!title){notify("Informe o nome da estratégia antes de salvar.");$("#editorTitle").focus();return;}
    const button=$("#saveStrategyButton"),previous=button.textContent;
    button.disabled=true;button.textContent="SALVANDO...";
    try{
      const auth=await supabase.auth.getUser();
      if(auth.error)throw auth.error;
      const user=auth.data?.user;
      if(!user?.id)throw new Error("Sua sessão expirou. Entre novamente no ACS.");
      const teamId=$("#sharedTeamSelect").value||null;
      if(teamId&&!myTeams.some(team=>team.id===teamId))throw new Error("A equipe selecionada não está vinculada à sua conta.");
      const payload=payloadSnapshot();
      const row={
        title,map_name:$("#editorMap").value,side:$("#editorSide").value,
        description:$("#editorDescription").value.trim(),payload,
        shared_team_id:teamId,updated_at:new Date().toISOString()
      };
      let result;
      if(activeStrategy?.id){
        result=await supabase.from("acs_strategies").update(row).eq("id",activeStrategy.id).eq("user_id",user.id)
          .select("id,user_id,shared_team_id,title,map_name,side,description,payload,created_at,updated_at").maybeSingle();
      }else{
        result=await supabase.from("acs_strategies").insert({...row,user_id:user.id})
          .select("id,user_id,shared_team_id,title,map_name,side,description,payload,created_at,updated_at").single();
      }
      if(result.error)throw result.error;
      if(!result.data)throw new Error("Nenhuma estratégia foi salva. Confirme se você é o proprietário e tente novamente.");
      activeStrategy=result.data;
      $("#editorStrategyName").textContent=title;
      setSaveState("Salvo na biblioteca",false);
      notify(teamId?"Estratégia salva e compartilhada com a equipe.":"Estratégia salva na sua biblioteca.");
      await loadLibraryCacheOnly();
      renderLibrary();
    }catch(error){
      console.error("ACS Strategy Lab save error:",error);
      const detail=[error.message,error.code?("Código "+error.code):"",error.details,error.hint].filter(Boolean).join(" · ");
      setSaveState("Falha ao salvar",true);
      notify("Falha ao salvar: "+(detail||"erro desconhecido"));
    }finally{
      button.disabled=false;button.textContent=previous;
      applyReadOnlyUI();
    }
  };
  exportDrawFrame = function(ctx,mapImage,sheet,time,size) {
    ctx.clearRect(0,0,size,size);ctx.fillStyle="#080d14";ctx.fillRect(0,0,size,size);
    ctx.drawImage(mapImage,0,0,size,size);
    const px=value=>value/100*size;
    const names={T:"BASE TR",CT:"BASE CT",A:"BOMB A",B:"BOMB B"};
    Object.keys(names).forEach(key=>{
      const pos=sitePositions[key];ctx.save();ctx.fillStyle=key==="T"?"#e2bd80":key==="CT"?"#8ac8f3":"#f0d46e";
      ctx.strokeStyle="#121b24";ctx.lineWidth=3;ctx.beginPath();ctx.arc(px(pos.x),px(pos.y),size*.019,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.font="bold "+Math.max(11,size*.012)+"px Inter,sans-serif";ctx.textAlign="center";ctx.fillStyle="#f6fbff";ctx.shadowColor="#000";ctx.shadowBlur=5;
      ctx.fillText(names[key],px(pos.x),px(pos.y)-size*.025);ctx.restore();
    });
    players.forEach(player=>{
      const points=player.points.slice().sort((a,b)=>a.t-b.t);
      if(points.length>1){
        ctx.save();ctx.strokeStyle=player.color;ctx.globalAlpha=player.id===selectedPlayerId?1:.45;ctx.lineWidth=size*.0035;ctx.lineCap="round";ctx.lineJoin="round";ctx.beginPath();
        points.forEach((point,index)=>{
          if(index===0){ctx.moveTo(px(point.x),px(point.y));return;}
          const route=Array.isArray(point.path)&&point.path.length>=2?point.path:[points[index-1],point];
          route.forEach((pos,j)=>{if(j===0&&index>0)return;ctx.lineTo(px(pos.x),px(pos.y));});
        });
        ctx.stroke();ctx.restore();
      }
      const pos=getPositionAt(player,time);
      if(pos){
        ctx.save();ctx.fillStyle=player.color;ctx.strokeStyle="#f6fbff";ctx.lineWidth=size*.003;
        ctx.beginPath();ctx.arc(px(pos.x),px(pos.y),size*.018,0,Math.PI*2);ctx.fill();ctx.stroke();
        ctx.font="bold "+Math.max(12,size*.012)+"px Inter,sans-serif";ctx.textAlign="center";ctx.fillStyle="#fff";ctx.shadowColor="#000";ctx.shadowBlur=5;
        ctx.fillText(player.name,px(pos.x),px(pos.y)+size*.04);ctx.restore();
      }
    });
    grenades.forEach(item=>{
      const meta=GRENADE_META[item.type];if(!meta)return;
      const elapsed=time-item.at;if(elapsed<0)return;
      const flight=Math.max(.25,Number(item.flightSeconds)||.9);
      if(elapsed<flight){
        const p=elapsed/flight;
        const x=item.from.x+(item.to.x-item.from.x)*p;
        const y=item.from.y+(item.to.y-item.from.y)*p-parabolaOffset(p,item.arcHeight||8);
        const x1=px(item.from.x),y1=px(item.from.y),x2=px(item.to.x),y2=px(item.to.y);
        ctx.save();ctx.strokeStyle=item.type==="molotov"?"#ff9a48":"#c9ddeb";ctx.lineWidth=size*.0025;ctx.setLineDash([size*.006,size*.007]);
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.quadraticCurveTo((x1+x2)/2,(y1+y2)/2-2*(Number(item.arcHeight)||8)/100*size,x2,y2);ctx.stroke();ctx.restore();
        exportDrawSprite(ctx,sheet,meta.projectile,px(x),px(y),size*.055,1);
      }else if(elapsed-flight<grenadeDuration(item)){
        const effectSize=item.type==="smoke"?.13:item.type==="molotov"?.13:item.type==="flash"?.09:.09;
        exportDrawSprite(ctx,sheet,meta.effect,px(item.to.x),px(item.to.y),size*effectSize,item.type==="smoke"?.82:1);
      }
    });
    const plantAt=findPlantTime();
    ctx.save();
    ctx.fillStyle="#07111c";ctx.globalAlpha=.88;ctx.fillRect(size*.025,size*.025,size*.24,size*.095);
    ctx.globalAlpha=1;ctx.fillStyle="#9bb5cb";ctx.font="bold "+Math.max(10,size*.012)+"px Inter,sans-serif";
    ctx.fillText(plantAt!==null&&time>=plantAt?"BOMBA":"ROUND",size*.04,size*.055);
    ctx.fillStyle="#fff";ctx.font="bold "+Math.max(17,size*.025)+"px Inter,sans-serif";
    ctx.fillText(formatClock(plantAt!==null&&time>=plantAt?PLANTED_BOMB_SECONDS-(time-plantAt):ROUND_LENGTH_SECONDS-time),size*.04,size*.098);
    ctx.restore();
    ctx.save();ctx.fillStyle="#dbe8f5";ctx.globalAlpha=.7;ctx.font="bold "+Math.max(10,size*.011)+"px Inter,sans-serif";
    ctx.textAlign="right";ctx.fillText("ACS STRATEGY LAB",size-size*.025,size-size*.02);ctx.restore();
  };
  exportRoundVideo = async function() {
    if(exportBusy||!activeStrategy)return;
    const button=$("#exportVideoButton"),previous=button.textContent;
    if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){notify("Este navegador não oferece captura de canvas. Use a exportação PNG.");return;}
    exportBusy=true;button.disabled=true;button.textContent="CARREGANDO RADAR...";
    let stream=null,recorder=null,frameId=null;
    try{
      // Both the radar and sprite sheet are same-origin assets, preventing canvas taint.
      const [mapImage,sheet]=await Promise.all([loadImageSameOrigin(activeRadarUrl()),loadImageSameOrigin(GRENADE_SPRITE_URL)]);
      const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1080;
      const ctx=canvas.getContext("2d",{alpha:false});
      if(!ctx)throw new Error("O navegador não criou o canvas de vídeo.");
      exportDrawFrame(ctx,mapImage,sheet,0,1080);
      stream=canvas.captureStream(30);
      const options=[
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm"
      ];
      const mime=options.find(type=>MediaRecorder.isTypeSupported(type));
      recorder=mime?new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4500000}):new MediaRecorder(stream);
      const chunks=[];
      const stopped=new Promise((resolve,reject)=>{
        recorder.ondataavailable=event=>{if(event.data&&event.data.size)chunks.push(event.data);};
        recorder.onerror=event=>reject(event.error||new Error("Falha do MediaRecorder."));
        recorder.onstop=resolve;
      });
      recorder.start(500);
      button.textContent="GRAVANDO VÍDEO...";
      const started=performance.now();
      await new Promise((resolve,reject)=>{
        const tick=timestamp=>{
          try{
            const elapsed=(timestamp-started)/1000;
            const time=Math.min(durationSeconds,elapsed);
            exportDrawFrame(ctx,mapImage,sheet,time,1080);
            if(time>=durationSeconds){resolve();return;}
            frameId=requestAnimationFrame(tick);
          }catch(error){reject(error);}
        };
        frameId=requestAnimationFrame(tick);
      });
      if(recorder.state==="recording")recorder.stop();
      await stopped;
      const actualType=recorder.mimeType||"video/webm";
      const blob=new Blob(chunks,{type:actualType});
      if(!blob.size)throw new Error("O navegador terminou a gravação sem gerar frames.");
      downloadBlob(blob,(activeStrategy.title||"estrategia").replace(/[^a-z0-9-_]+/gi,"-")+".webm");
      notify("Vídeo completo do round exportado.");
    }catch(error){
      console.error("ACS video export:",error);
      if(recorder?.state==="recording")try{recorder.stop();}catch(_){}
      notify("Não foi possível gerar o vídeo: "+(error.message||"erro desconhecido"));
    }finally{
      if(frameId)cancelAnimationFrame(frameId);
      if(stream)stream.getTracks().forEach(track=>track.stop());
      exportBusy=false;button.disabled=false;button.textContent=previous;
    }
  };
  async function initStrategyLabV3() {
    $("#prevStepButton").addEventListener("click",()=>{stopPlayback();setStage(selectedStageIndex-1);});
    $("#nextStepButton").addEventListener("click",()=>{stopPlayback();setStage(selectedStageIndex+1);});
    // The v4 action-stage initializer owns the add-stage control.
    $("#grenadeThrowMode").addEventListener("change",markDirty);
    $("#durationInput").value=String(stageDurationSeconds);
    $("#timelineRange").min="0";$("#timelineRange").max=String(stageCount-1);$("#timelineRange").step="1";
    supabase.auth.onAuthStateChange((_event,session)=>{currentUser=session?.user||null;});
  }
  document.addEventListener("DOMContentLoaded",initStrategyLabV3);

  // Strategy Lab v4 — actions determine stage and round duration.
  const readPayloadV4Base = readPayload;
  const payloadSnapshotV4Base = payloadSnapshot;
  const openEditorV4Base = openEditor;
  const addWaypointV4Base = addWaypoint;
  const renderBoardV4Base = renderBoard;
  const addGrenadeEventV4Base = addGrenadeEvent;
  const applyUtilityV4Base = applyUtility;
  const updateClockV4Base = updateClock;
  const getPositionAtV4Base = getPositionAt;
  let selectedStageIndex = 0;
  let stageStarts = [0];
  let stageDurations = [];
  let stageActionCounts = [];
  let lastRenderedStage = -1;
  let stageScheduleReady = false;

  const ACTION_TIME_MODEL = {
    spawn: {speed:215, wait:0, label:"Posição inicial", hint:"Ponto inicial do jogador; não consome tempo de movimentação"},
    move: {speed:215, wait:0, label:"Movimentação (rifle)", hint:"Velocidade de referência: AK-47"},
    run: {speed:250, wait:0, label:"Corrida (faca)", hint:"Velocidade de referência: faca"},
    hold: {speed:215, wait:2, label:"Parada / segurar posição", hint:"Deslocamento + 2 s parado"},
    plant: {speed:215, wait:3.2, label:"Plant da bomba", hint:"Deslocamento + 3,2 s de plant"}
  };
  const GRENADE_PREPARATION_SECONDS = .25;

  function clampNumber(value,min,max,fallback=min) {
    const n=Number(value);
    return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;
  }
  function pointStage(point) {
    return clampNumber(point.stageIndex,0,MAX_STEPS-1,0)|0;
  }
  function pointSequence(point) {
    return clampNumber(point.sequence,0,9999,0)|0;
  }
  function stageEventList(stage,playerId=null) {
    const rows=[];
    players.forEach(player=>{
      if(playerId && player.id!==playerId)return;
      player.points.forEach(point=>{
        if(pointStage(point)===stage) rows.push({kind:"point",player,record:point,sequence:pointSequence(point)});
      });
    });
    grenades.forEach(item=>{
      if(pointStage(item)===stage && (!playerId || item.playerId===playerId)) {
        rows.push({kind:"grenade",player:players.find(player=>player.id===item.playerId),record:item,sequence:pointSequence(item)});
      }
    });
    return rows.sort((a,b)=>a.sequence-b.sequence);
  }
  function playerEventsInStage(playerId,stage) {
    return stageEventList(stage,playerId);
  }
  function nextSequenceForPlayer(playerId,stage) {
    const events=playerEventsInStage(playerId,stage);
    return events.reduce((max,row)=>Math.max(max,row.sequence),-1)+1;
  }
  function nextSequenceForPlayerStage(playerId,stage) {
    return nextSequenceForPlayer(playerId,stage);
  }
  function lastPlayerPointBefore(player,stage,sequence=Infinity) {
    return player.points
      .filter(point=>pointStage(point)<stage || (pointStage(point)===stage && pointSequence(point)<sequence))
      .sort((a,b)=>pointStage(a)-pointStage(b) || pointSequence(a)-pointSequence(b))
      .at(-1)||null;
  }
  function playerElapsedInStage(playerId,stage) {
    return playerEventsInStage(playerId,stage).reduce((total,row)=>total+Math.max(0,Number(row.record.durationSeconds)||0),0);
  }
  function routeDistanceWorld(route) {
    if(!Array.isArray(route)||route.length<2)return 0;
    const scale=activeMap().scale||5;
    let distance=0;
    for(let i=1;i<route.length;i++){
      distance+=Math.hypot(route[i].x-route[i-1].x,route[i].y-route[i-1].y)*(1024/100)*scale;
    }
    return distance;
  }
  function estimateMovementSeconds(route,action,hasOrigin=true) {
    if(!hasOrigin)return 0;
    const config=ACTION_TIME_MODEL[action]||ACTION_TIME_MODEL.move;
    const worldDistance=routeDistanceWorld(route);
    return worldDistance<.01?0:worldDistance/config.speed;
  }
  function stageActionExtraSeconds(action) {
    return ACTION_TIME_MODEL[action]?.wait||0;
  }
  function getStageStart(index) {
    return stageStarts[clampNumber(index,0,stageCount,0)|0]||0;
  }
  function getPlayerActionQueueStart(playerId,stage) {
    return getStageStart(stage)+playerElapsedInStage(playerId,stage);
  }
  function findStageForTimelineTime(time) {
    let candidate=0;
    for(let i=0;i<stageCount;i++){
      const start=stageStarts[i]||0;
      const end=stageStarts[i+1]??start;
      if(stageDurations[i]>.0001 && time>=start-1e-6 && time<end-1e-6) return i;
      if(stageActionCounts[i]>0 && time>=start-1e-6) candidate=i;
    }
    return candidate;
  }
  function recalculateStageSchedule() {
    stageStarts=new Array(stageCount+1).fill(0);
    stageDurations=new Array(stageCount).fill(0);
    stageActionCounts=new Array(stageCount).fill(0);
    players.forEach(player=>{
      player.points.forEach(point=>{
        point.stageIndex=clampNumber(point.stageIndex,0,MAX_STEPS-1,0)|0;
        point.sequence=clampNumber(point.sequence,0,9999,0)|0;
      });
      player.points.sort((a,b)=>pointStage(a)-pointStage(b)||pointSequence(a)-pointSequence(b));
      player.points.forEach((point,index)=>{
        if(index===0){
          point.action="spawn";
          delete point.path;
          point.travelSeconds=0;
          point.actionSeconds=0;
        }else if(point.action==="spawn"){
          point.action="move";
          delete point.travelSeconds;
          delete point.actionSeconds;
        }
      });
    });
    grenades.forEach(item=>{
      item.stageIndex=clampNumber(item.stageIndex,0,MAX_STEPS-1,0)|0;
      item.sequence=clampNumber(item.sequence,0,9999,0)|0;
    });
    for(let stage=0;stage<stageCount;stage++){
      let longestPlayerQueue=0;
      players.forEach(player=>{
        const events=playerEventsInStage(player.id,stage);
        let elapsed=0;
        let previousPoint=player.points.filter(point=>pointStage(point)<stage).sort((a,b)=>pointStage(a)-pointStage(b)||pointSequence(a)-pointSequence(b)).at(-1)||null;
        events.forEach(row=>{
          const item=row.record;
          stageActionCounts[stage]++;
          if(row.kind==="point"){
            const route=Array.isArray(item.path)&&item.path.length>=2
              ? item.path
              : previousPoint?[previousPoint,item]:[];
            if(!Number.isFinite(Number(item.travelSeconds))){
              item.travelSeconds=estimateMovementSeconds(route,item.action,!!previousPoint);
            }
            item.travelSeconds=clampNumber(item.travelSeconds,0,120,0);
            if(!Number.isFinite(Number(item.actionSeconds))){
              item.actionSeconds=stageActionExtraSeconds(item.action);
            }
            item.actionSeconds=clampNumber(item.actionSeconds,0,30,0);
            item.durationSeconds=item.travelSeconds+item.actionSeconds;
            item.startTime=stageStarts[stage]+elapsed;
            item.arrivalTime=item.startTime+item.travelSeconds;
            item.t=item.arrivalTime+item.actionSeconds;
            elapsed+=item.durationSeconds;
            previousPoint=item;
          }else{
            item.prepSeconds=clampNumber(item.prepSeconds,0,2,GRENADE_PREPARATION_SECONDS);
            item.flightSeconds=clampNumber(item.flightSeconds,.25,4,.9);
            item.durationSeconds=item.prepSeconds+item.flightSeconds;
            item.actionStartTime=stageStarts[stage]+elapsed;
            item.at=item.actionStartTime+item.prepSeconds;
            elapsed+=item.durationSeconds;
          }
        });
        longestPlayerQueue=Math.max(longestPlayerQueue,elapsed);
      });
      stageDurations[stage]=longestPlayerQueue;
      stageStarts[stage+1]=stageStarts[stage]+longestPlayerQueue;
    }
    let total=stageStarts[stageCount]||0;
    grenades.forEach(item=>{
      total=Math.max(total,item.at+item.flightSeconds+grenadeDuration(item));
    });
    const plantAt=findPlantTime();
    if(plantAt!==null) total=Math.max(total,plantAt+PLANTED_BOMB_SECONDS);
    durationSeconds=Math.max(.5,total);
    stageDurationSeconds=ROUND_LENGTH_SECONDS/Math.max(1,stageCount);
    stageScheduleReady=true;
    lastRenderedStage=-1;
    return durationSeconds;
  }
  function findPlantTimeV4() {
    let found=null;
    players.forEach(player=>player.points.forEach(point=>{
      if(point.action==="plant" && (found===null || point.t<found)) found=point.t;
    }));
    return found;
  }
  findPlantTime = findPlantTimeV4;

  function renderStageGrid() {
    const host=$("#stageGrid");
    if(!host)return;
    const active=playing?findStageForTimelineTime(currentTime):selectedStageIndex;
    host.innerHTML=Array.from({length:stageCount},(_,index)=>{
      const count=stageActionCounts[index]||0;
      const seconds=stageDurations[index]||0;
      const classes=[
        "strategy-stage-tile",
        index===selectedStageIndex?"is-selected":"",
        index===active?"is-active":"",
        count?"has-events":"is-empty"
      ].filter(Boolean).join(" ");
      return '<button class="'+classes+'" type="button" data-stage-index="'+index+'" aria-pressed="'+(index===selectedStageIndex)+'" title="Etapa '+(index+1)+' · '+count+' eventos · '+seconds.toFixed(2)+' segundos">'+
        '<span class="strategy-stage-tile-number">'+String(index+1).padStart(2,"0")+'</span>'+
        '<span class="strategy-stage-tile-count">'+count+' '+(count===1?"evento":"eventos")+'</span>'+
        '<span class="strategy-stage-tile-time">'+seconds.toFixed(1)+' s</span></button>';
    }).join("");

    lastRenderedStage=active;
  }
  function renderStageActionList() {
    const host=$("#stageActionList");
    if(!host)return;
    const rows=stageEventList(selectedStageIndex);
    $("#stageEventCount").textContent=rows.length+" "+(rows.length===1?"evento":"eventos");
    $("#stageEstimate").textContent=rows.length+" "+(rows.length===1?"evento":"eventos")+" · "+(stageDurations[selectedStageIndex]||0).toFixed(2)+" s estimados";
    if(!rows.length){
      host.innerHTML='<div class="strategy-muted">Etapa vazia. Selecione um jogador e clique no radar para adicionar a primeira ação.</div>';
      return;
    }
    host.innerHTML=rows.map(row=>{
      const item=row.record;
      const playerName=row.player?.name||"Jogador removido";
      let label,description,duration,icon;
      if(row.kind==="grenade"){
        const meta=GRENADE_META[item.type];
        label=(meta?.label||item.type)+" · "+playerName;
        description="Arremesso "+formatTime(item.at)+" · voo "+item.flightSeconds.toFixed(2)+" s · efeito "+grenadeDuration(item).toFixed(0)+" s";
        duration=item.durationSeconds||0;
        icon=item.type==="smoke"?"S":item.type==="flash"?"F":item.type==="he"?"H":"M";
      }else{
        const action=ACTION_TIME_MODEL[item.action]||ACTION_TIME_MODEL.move;
        label=action.label+" · "+playerName;
        description="Início "+formatTime(item.startTime||0)+" · deslocamento "+(item.travelSeconds||0).toFixed(2)+" s"+
          (item.actionSeconds? " · ação "+item.actionSeconds.toFixed(1)+" s":"");
        duration=item.durationSeconds||0;
        icon=item.action==="spawn"?"S":item.action==="plant"?"P":item.action==="hold"?"H":item.action==="run"?"R":"M";
      }
      return '<div class="strategy-stage-action">'+
        '<i class="strategy-stage-action-icon">'+icon+'</i>'+
        '<span class="strategy-stage-action-main"><b>'+esc(label)+'</b><small>'+esc(description)+'</small></span>'+
        '<strong class="strategy-stage-action-duration">'+duration.toFixed(2)+' s</strong>'+
        '<button class="strategy-stage-action-remove" type="button" '+(canEditActiveStrategy()?"":"disabled ")+'data-remove-stage-action="'+esc(item.id||"")+'" data-kind="'+row.kind+'" data-player="'+esc(row.player?.id||"")+'" title="Remover ação">×</button></div>';
    }).join("");
    $("[data-remove-stage-action]",host).forEach(button=>button.addEventListener("click",async()=>{
      const id=button.dataset.removeStageAction;
      if(button.dataset.kind==="grenade"){
        grenades=grenades.filter(item=>item.id!==id);
        recalculateStageSchedule();
      }else{
        const player=players.find(item=>item.id===button.dataset.player);
        if(!player)return;
        const previousPoints=player.points.map(point=>({...point,path:Array.isArray(point.path)?point.path.map(pos=>({...pos})):point.path}));
        const previousGrenades=grenades.map(item=>({...item,from:{...item.from},to:{...item.to}}));
        player.points=player.points.filter(point=>point.id!==id);
        try{
          await rebuildPlayerQueuePaths(player);
        }catch(error){
          player.points=previousPoints;
          grenades=previousGrenades;
          recalculateStageSchedule();
          notify("Não foi possível remover esse ponto sem invalidar a rota: "+error.message);
          return;
        }
      }
      currentTime=getStageStart(selectedStageIndex);
      markDirty();renderBoard();
    }));
  }

  readPayload = function(payload) {
    const source=payload&&typeof payload==="object"?payload:{};
    readPayloadV4Base(source);
    stageCount=Math.max(30,Math.min(MAX_STEPS,Math.round(Number(source.stageCount)||30)));
    selectedStageIndex=0;
    const legacyStageSeconds=clampNumber(source.stageDurationSeconds,.5,6,ROUND_LENGTH_SECONDS/30);
    const savedPlayers=Array.isArray(source.players)?source.players:[];
    players.forEach((player,index)=>{
      const savedPlayer=savedPlayers.find(item=>item.id===player.id)||savedPlayers[index]||{};
      const savedPoints=(Array.isArray(savedPlayer.points)?savedPlayer.points:[]).filter(point=>!GRENADE_META[point.action]);
      player.points.forEach((point,pointIndex)=>{
        const saved=savedPoints.find(item=>item.id&&item.id===point.id)||savedPoints.find(item=>item.action===point.action&&Math.abs((Number(item.t)||0)-(Number(point.t)||0))<.001&&Math.abs((Number(item.x)||0)-(Number(point.x)||0))<.001&&Math.abs((Number(item.y)||0)-(Number(point.y)||0))<.001)||savedPoints[pointIndex]||{};
        if(source.version>=4){
          point.id=saved.id||point.id||newId();
          point.stageIndex=Number.isInteger(Number(saved.stageIndex))?Number(saved.stageIndex):Math.floor((Number(saved.t)||0)/legacyStageSeconds);
          point.sequence=Number.isInteger(Number(saved.sequence))?Number(saved.sequence):pointIndex;
          point.travelSeconds=Number.isFinite(Number(saved.travelSeconds))?Number(saved.travelSeconds):undefined;
          point.actionSeconds=Number.isFinite(Number(saved.actionSeconds))?Number(saved.actionSeconds):undefined;
          point.durationSeconds=Number.isFinite(Number(saved.durationSeconds))?Number(saved.durationSeconds):undefined;
          point.startTime=Number(saved.startTime)||0;
          point.arrivalTime=Number(saved.arrivalTime)||0;
        }else{
          point.id=saved.id||point.id||newId();
          point.stageIndex=Math.floor((Number(saved.t??point.t)||0)/legacyStageSeconds);
          point.sequence=0;
        }
        const path=Array.isArray(saved.path)?saved.path:undefined;
        if(path&&path.length>=2)point.path=path.map(p=>({x:Number(p.x),y:Number(p.y)}));
      });
    });
    const savedGrenades=Array.isArray(source.grenades)?source.grenades:[];
    grenades.forEach((item,index)=>{
      const saved=savedGrenades.find(row=>row.id&&row.id===item.id)||savedGrenades[index]||{};
      if(source.version>=4){
        item.id=saved.id||item.id||newId();
        item.stageIndex=Number.isInteger(Number(saved.stageIndex))?Number(saved.stageIndex):Math.floor((Number(saved.at)||0)/legacyStageSeconds);
        item.sequence=Number.isInteger(Number(saved.sequence))?Number(saved.sequence):0;
        item.actionStartTime=Number(saved.actionStartTime)||0;
        item.prepSeconds=clampNumber(saved.prepSeconds,0,2,GRENADE_PREPARATION_SECONDS);
        item.durationSeconds=Number(saved.durationSeconds)||0;
        item.throwMode=saved.throwMode||"auto";
        item.highArc=!!saved.highArc;
        item.rangeLimited=!!saved.rangeLimited;
        item.arcHeight=Number(saved.arcHeight)||8;
        item.throwSpeed=Number(saved.throwSpeed)||0;
        item.angleDegrees=Number(saved.angleDegrees)||0;
      }else{
        item.stageIndex=Math.floor((Number(saved.at??item.at)||0)/legacyStageSeconds);
        item.sequence=0;
        item.prepSeconds=GRENADE_PREPARATION_SECONDS;
      }
    });
    if(source.version<4){
      players.forEach(player=>{
        const events=[
          ...player.points.map(record=>({record,time:Number(record.t)||0})),
          ...grenades.filter(item=>item.playerId===player.id).map(record=>({record,time:Number(record.at)||0}))
        ];
        const byStage=new Map();
        events.forEach(event=>{
          const stage=clampNumber(event.record.stageIndex,0,MAX_STEPS-1,0)|0;
          if(!byStage.has(stage))byStage.set(stage,[]);
          byStage.get(stage).push(event);
        });
        byStage.forEach(group=>{
          group.sort((a,b)=>a.time-b.time);
          group.forEach((event,sequence)=>{event.record.sequence=sequence;});
        });
        const firstPoint=player.points.slice().sort((a,b)=>pointStage(a)-pointStage(b)||pointSequence(a)-pointSequence(b))[0];
        if(firstPoint)firstPoint.action="spawn";
      });
    }
    players.forEach(player=>player.points.forEach(point=>{
      point.stageIndex=clampNumber(point.stageIndex,0,MAX_STEPS-1,0)|0;
      point.sequence=clampNumber(point.sequence,0,9999,0)|0;
    }));
    grenades.forEach(item=>{
      item.stageIndex=clampNumber(item.stageIndex,0,MAX_STEPS-1,0)|0;
      item.sequence=clampNumber(item.sequence,0,9999,0)|0;
    });
    const highest=Math.max(0,...players.flatMap(player=>player.points.map(point=>point.stageIndex)),...grenades.map(item=>item.stageIndex));
    stageCount=Math.max(stageCount,Math.min(MAX_STEPS,highest+1));
    recalculateStageSchedule();
    currentTime=0;
  };
  payloadSnapshot = function() {
    const value=payloadSnapshotV4Base();
    value.version=4;
    value.stageModel="estimated-actions";
    value.stageCount=stageCount;
    value.durationSeconds=durationSeconds;
    value.stageStarts=stageStarts.slice(0,stageCount+1);
    value.stageDurations=stageDurations.slice(0,stageCount);
    value.players=players.map(player=>({
      id:player.id,name:player.name,side:player.side,color:player.color,
      points:player.points.map(point=>({
        id:point.id,stageIndex:point.stageIndex,sequence:point.sequence,
        t:Number(point.t)||0,startTime:Number(point.startTime)||0,arrivalTime:Number(point.arrivalTime)||0,
        travelSeconds:Number(point.travelSeconds)||0,actionSeconds:Number(point.actionSeconds)||0,
        durationSeconds:Number(point.durationSeconds)||0,
        x:Number(point.x),y:Number(point.y),action:point.action,
        ...(Array.isArray(point.path)?{path:point.path.map(p=>({x:Number(p.x),y:Number(p.y)}))}:{})
      }))
    }));
    value.grenades=grenades.map(item=>({
      id:item.id,type:item.type,playerId:item.playerId,stageIndex:item.stageIndex,sequence:item.sequence,
      actionStartTime:Number(item.actionStartTime)||0,at:Number(item.at)||0,
      prepSeconds:Number(item.prepSeconds)||GRENADE_PREPARATION_SECONDS,
      flightSeconds:Number(item.flightSeconds)||.9,durationSeconds:Number(item.durationSeconds)||0,
      effectDuration:grenadeDuration(item),arcHeight:Number(item.arcHeight)||8,throwMode:item.throwMode||"auto",
      highArc:!!item.highArc,rangeLimited:!!item.rangeLimited,
      from:{x:Number(item.from.x),y:Number(item.from.y)},to:{x:Number(item.to.x),y:Number(item.to.y)}
    }));
    value.sitePositions={...sitePositions};
    return value;
  };

  getPositionAt = function(player,time) {
    const points=player.points.slice().sort((a,b)=>pointStage(a)-pointStage(b)||pointSequence(a)-pointSequence(b));
    if(!points.length)return null;
    let last=points[0];
    if(time<Number(last.startTime||0))return last;
    for(let i=0;i<points.length;i++){
      const point=points[i];
      const start=Number(point.startTime)||0;
      const arrival=Number(point.arrivalTime??point.t)||0;
      const finish=Number(point.t)||arrival;
      if(time<start){
        return last;
      }
      if(time<=arrival && arrival>start+.0001 && Array.isArray(point.path)&&point.path.length>=2){
        const ratio=clampNumber((time-start)/(arrival-start),0,1,0);
        return {...polylinePosition(point.path,ratio),action:point.action};
      }
      if(time<finish){
        return point;
      }
      last=point;
    }
    return last;
  };

  function getCurrentPositionForNewAction(player,stage,sequence) {
    return lastPlayerPointBefore(player,stage,sequence);
  }
  function allocateEventId() { return newId(); }
  function createPlayerWaypoint(player,target,action,stage,sequence,route,origin) {
    const hasOrigin=!!origin;
    const storedAction=hasOrigin?action:"spawn";
    const travelSeconds=estimateMovementSeconds(route,storedAction,hasOrigin);
    const actionSeconds=stageActionExtraSeconds(storedAction);
    return {
      id:allocateEventId(),stageIndex:stage,sequence,action:storedAction,
      x:target.x,y:target.y,
      ...(route&&route.length>=2?{path:route}:{}),
      travelSeconds,actionSeconds,durationSeconds:travelSeconds+actionSeconds,
      startTime:0,arrivalTime:travelSeconds,t:travelSeconds+actionSeconds
    };
  }
  function stageActionStart(playerId,stage) {
    return getStageStart(stage)+playerElapsedInStage(playerId,stage);
  }
  function ensureActionCanBeAdded() {
    if(!canEditActiveStrategy()){notify("Esta estratégia está compartilhada em modo de leitura.");return false;}
    if(!players.length){notify("Adicione e selecione um jogador antes de criar ações.");return false;}
    if(!players.some(player=>player.id===selectedPlayerId)){notify("Selecione o jogador que executará esta ação.");return false;}
    return true;
  }

  addWaypoint = async function(event) {
    if(draggingSite||event.target.closest("[data-site-marker]"))return;
    if(!ensureActionCanBeAdded())return;
    const player=players.find(item=>item.id===selectedPlayerId);
    const stage=selectedStageIndex;
    const sequence=nextSequenceForPlayer(player.id,stage);
    const action=$("#nextAction").value;
    const clickPoint=mapPointFromEvent(event);
    if(GRENADE_META[action]){
      const previous=getCurrentPositionForNewAction(player,stage,sequence);
      if(!previous){notify("Primeiro marque a posição inicial do jogador em uma etapa.");return;}
      try{
        const grid=await getWalkGrid();
        const targetNode=findNearestWalkable(grid,clickPoint,8);
        if(!targetNode){notify("O alvo está fora da área jogável do radar.");return;}
        const target={x:targetNode.x/(grid.size-1)*100,y:targetNode.y/(grid.size-1)*100};
        const start=stageActionStart(player.id,stage);
        await addGrenadeEvent(action,target,previous,player.id,start,grid,stage,sequence);
        currentTime=start;
      }catch(error){
        console.error("ACS timed grenade:",error);
        notify("Não foi possível calcular o arremesso: "+error.message);
      }
      return;
    }
    try{
      const grid=await getWalkGrid();
      const targetNode=findNearestWalkable(grid,clickPoint,8);
      if(!targetNode){notify("Esse ponto está fora da área caminhável. Escolha uma posição dentro do mapa.");return;}
      const target={x:targetNode.x/(grid.size-1)*100,y:targetNode.y/(grid.size-1)*100};
      const previous=getCurrentPositionForNewAction(player,stage,sequence);
      let route=null;
      if(previous){
        const startNode=findNearestWalkable(grid,previous,8);
        if(!startNode){notify("A posição atual do jogador não está numa área caminhável.");return;}
        const start={x:startNode.x/(grid.size-1)*100,y:startNode.y/(grid.size-1)*100};
        route=findWalkPath(grid,start,target);
        if(!route){notify("Não encontrei um caminho livre entre essas posições. Escolha outro destino.");return;}
      }
      const point=createPlayerWaypoint(player,target,action,stage,sequence,route,previous);
      player.points.push(point);
      recalculateStageSchedule();
      selectedStageIndex=stage;
      currentTime=point.startTime;
      selectedGrenadeId=null;
      markDirty();renderBoard();
      const eventDuration=point.durationSeconds;
      notify(player.name+": "+ACTION_TIME_MODEL[point.action].label+" estimada em "+eventDuration.toFixed(2)+" s · etapa "+(stage+1)+".");
    }catch(error){
      console.error("ACS estimated movement:",error);
      notify("Não foi possível calcular a ação: "+error.message);
    }
  };

  function chooseThrowModeV4(distance,requested) {
    if(requested && requested!=="auto")return requested;
    const maxUnderhand=(202.5*202.5)/320;
    const maxBoth=(438.75*438.75)/320;
    if(distance<=maxUnderhand*.82)return "underhand";
    if(distance<=maxBoth*.82)return "both";
    return "full";
  }
  estimateGrenadeFlight = function(type,from,to,grid,requestedOverride=null) {
    const dx=(to.x-from.x)/100*1024;
    const dy=(to.y-from.y)/100*1024;
    const worldDistance=Math.hypot(dx,dy)*(activeMap().scale||5);
    const requested=requestedOverride||$("#grenadeThrowMode")?.value||"auto";
    let mode=chooseThrowModeV4(worldDistance,requested);
    const speeds={underhand:202.5,both:438.75,full:675,jumpthrow:675};
    let speed=speeds[mode]||675;
    const fullRange=(speed*speed)/320;
    let rangeLimited=worldDistance>fullRange;
    if(requested==="auto"&&rangeLimited&&mode!=="full"){
      mode="full";speed=speeds.full;rangeLimited=worldDistance>(speed*speed)/320;
    }
    const ratio=clampNumber((320*Math.min(worldDistance,(speed*speed)/320*.98))/(speed*speed),0,.98,0);
    const lowAngle=.5*Math.asin(ratio);
    const highArc=!!(grid&&lineBlockedByMap(grid,from,to));
    const angle=highArc?Math.PI/2-lowAngle:lowAngle;
    const horizontalSpeed=Math.max(1,speed*Math.cos(angle));
    let flightSeconds=worldDistance/horizontalSpeed;
    if(rangeLimited)flightSeconds=Math.max(flightSeconds,Math.sqrt(2*worldDistance/320));
    flightSeconds=clampNumber(flightSeconds,.3,3.5,.9);
    const maxHeight=(speed*Math.sin(angle))**2/(2*320);
    const arcHeight=clampNumber(4+Math.sqrt(Math.max(0,maxHeight))/3+(highArc?5:0),4,23,8);
    return {mode,worldDistance,flightSeconds,arcHeight,highArc,rangeLimited,throwSpeed:speed,angleDegrees:angle*180/Math.PI};
  };

  addGrenadeEvent = async function(type,target,origin,playerId,at,knownGrid=null,stage=selectedStageIndex,sequence=null) {
    const meta=GRENADE_META[type];
    if(!meta)return;
    const grid=knownGrid||await getWalkGrid();
    const trajectory=estimateGrenadeFlight(type,origin,target,grid);
    const item={
      id:allocateEventId(),type,playerId,
      stageIndex:stage,sequence:sequence??nextSequenceForPlayerStage(playerId,stage),
      actionStartTime:Math.max(0,Number(at)||0),
      at:Math.max(0,Number(at)||0)+GRENADE_PREPARATION_SECONDS,
      prepSeconds:GRENADE_PREPARATION_SECONDS,
      flightSeconds:trajectory.flightSeconds,effectDuration:meta.duration,
      durationSeconds:GRENADE_PREPARATION_SECONDS+trajectory.flightSeconds,
      arcHeight:trajectory.arcHeight,throwMode:trajectory.mode,highArc:trajectory.highArc,
      rangeLimited:trajectory.rangeLimited,worldDistance:trajectory.worldDistance,
      throwSpeed:trajectory.throwSpeed,angleDegrees:trajectory.angleDegrees,
      from:{x:Number(origin.x),y:Number(origin.y)},to:{x:Number(target.x),y:Number(target.y)}
    };
    grenades.push(item);
    recalculateStageSchedule();
    selectedGrenadeId=item.id;
    selectedStageIndex=stage;
    currentTime=item.actionStartTime;
    markDirty();renderBoard();
    notify(meta.label+": "+trajectory.flightSeconds.toFixed(2)+" s de voo estimado"+(trajectory.highArc?" · trajetória em arco alto":"")+(trajectory.rangeLimited?" · alcance acima da estimativa":"")+".");
  };

  applyUtility = async function(item) {
    if(!ensureActionCanBeAdded())return;
    const player=players.find(row=>row.id===selectedPlayerId);
    const stage=selectedStageIndex;
    const originSaved=item.throw_position||{x:0,y:0};
    const targetSaved=item.target_position||{x:0,y:0};
    const grid=await getWalkGrid();
    const startNode=findNearestWalkable(grid,originSaved,8);
    const targetNode=findNearestWalkable(grid,targetSaved,8);
    if(!startNode||!targetNode){notify("Esse lineup não fica dentro da área caminhável do radar.");return;}
    const origin={x:startNode.x/(grid.size-1)*100,y:startNode.y/(grid.size-1)*100};
    const target={x:targetNode.x/(grid.size-1)*100,y:targetNode.y/(grid.size-1)*100};
    const sequence=nextSequenceForPlayer(player.id,stage);
    const previous=getCurrentPositionForNewAction(player,stage,sequence);
    let route=[];
    if(previous){
      route=findWalkPath(grid,previous,origin);
      if(!route){notify("Não encontrei um caminho até a posição do lineup.");return;}
    }
    player.points.push(createPlayerWaypoint(player,origin,"move",stage,sequence,route,previous));
    const grenadeSequence=sequence+1;
    recalculateStageSchedule();
    const grenadeStart=stageActionStart(player.id,stage);
    await addGrenadeEvent(item.grenade_type,target,origin,player.id,grenadeStart,grid,stage,grenadeSequence);
    $("#utilityLibraryModal").hidden=true;
  };

  setStage = function(index) {
    const stage=Math.max(0,Math.min(stageCount-1,Math.round(Number(index)||0)));
    selectedStageIndex=stage;
    currentTime=getStageStart(stage);
    renderStageGrid();renderStageActionList();
    renderTokens();renderPaths();renderGrenades();updateClock();
    $("#timelineRange").value=String(stage);
  };
  getStageIndex = function(time=currentTime) {
    return findStageForTimelineTime(time);
  };
  setTime = function(value) {
    currentTime=Math.max(0,Math.min(durationSeconds,Number(value)||0));
    if(playing) selectedStageIndex=findStageForTimelineTime(currentTime);
    renderTokens();renderPaths();renderGrenades();updateClock();
  };
  updateClock = function() {
    if(playing) selectedStageIndex=findStageForTimelineTime(currentTime);
    const index=Math.max(0,Math.min(stageCount-1,selectedStageIndex));
    const stageSeconds=stageDurations[index]||0;
    const count=stageActionCounts[index]||0;
    $("#timelineRange").min="0";$("#timelineRange").max=String(stageCount-1);$("#timelineRange").step="1";
    $("#timelineRange").value=String(index);
    $("#timelineClock").textContent="TEMPO ESTIMADO: "+formatTime(durationSeconds);
    $("#stepReadout").textContent="ETAPA "+String(index+1).padStart(2,"0")+" / "+stageCount;
    $("#stageEstimate").textContent=count+" "+(count===1?"ação":"ações")+" · "+stageSeconds.toFixed(2)+" s estimados";
    const plantAt=findPlantTime();
    if(plantAt!==null && currentTime>=plantAt){
      $("#roundClockLabel").textContent="BOMBA";
      $("#roundClock").textContent=formatClock(PLANTED_BOMB_SECONDS-(currentTime-plantAt));
      $("#roundClock").classList.toggle("is-expired",currentTime-plantAt>=PLANTED_BOMB_SECONDS);
    }else{
      $("#roundClockLabel").textContent="ROUND";
      $("#roundClock").textContent=formatClock(ROUND_LENGTH_SECONDS-currentTime);
      $("#roundClock").classList.remove("is-expired");
    }
    if(lastRenderedStage!==index)renderStageGrid();
  }
  updateDuration = function() {
    // Stage length is event-driven; this hidden legacy input is intentionally ignored.
    recalculateStageSchedule();renderBoard();
  };
  function addNewStage() {
    if(!canEditActiveStrategy()){notify("Somente o proprietário pode alterar esta estratégia compartilhada.");return;}
    if(stageCount>=MAX_STEPS){notify("O limite é de "+MAX_STEPS+" etapas por estratégia.");return;}
    stageCount++;
    recalculateStageSchedule();
    setStage(stageCount-1);
    markDirty();
    notify("Etapa "+stageCount+" adicionada. Sua duração será calculada quando você inserir ações.");
  }
  function findPlantTime() {
    return findPlantTimeV4();
  }
  function stageEventSummary(stage) {
    return stageEventList(stage).map(row=>row.record);
  }
  renderBoard = function() {
    const map=activeMap();
    const lower=map.name==="Nuke"&&$("#nukeLowerLayer").checked&&map.lowerRadar;
    $("#strategyRadar").src=lower?map.lowerRadar:map.radar;
    $("#strategyRadar").alt="Radar limpo de "+map.name+(lower?" — subsolo":"");
    $("#boardMapName").textContent=map.name.toUpperCase()+(lower?" / SUBSOLO":"");
    $("#nukeLayerRow").hidden=map.name!=="Nuke";
    renderSiteMarkers();renderPaths();renderTokens();renderPlayerList();
    renderGrenadeList();renderStageGrid();renderStageActionList();updateClock();applyReadOnlyUI();
  }
  renderPlayerList = function() {
    renderPlayerListV1();
    const action=$("#nextAction").value;
    const player=players.find(item=>item.id===selectedPlayerId);
    const needsSpawn=player&&!player.points.length;
    const text=GRENADE_META[action]
      ?(needsSpawn?"Primeiro escolha Movimentação e clique na posição inicial deste jogador. Depois escolha a granada e clique no destino.":"Selecione uma etapa e clique no destino da "+GRENADE_META[action].label+". O arremesso será colocado depois das ações anteriores deste jogador.")
      :"Selecione uma etapa e clique no radar. O ACS calcula a rota e estima o tempo automaticamente.";
    $("#boardInstruction").textContent=text;
  }
  async function rebuildPlayerQueuePaths(player) {
    if(!player)return;
    const grid=await getWalkGrid();
    let previousPoint=null;
    for(let stage=0;stage<stageCount;stage++){
      let rows=playerEventsInStage(player.id,stage).sort((a,b)=>a.sequence-b.sequence);
      if(!previousPoint && rows.length && rows[0].kind==="grenade"){
        const first=rows[0].record;
        const spawn={
          id:newId(),stageIndex:stage,sequence:0,action:"spawn",
          x:Number(first.from?.x)||0,y:Number(first.from?.y)||0,
          travelSeconds:0,actionSeconds:0,durationSeconds:0
        };
        player.points.push(spawn);
        rows.forEach((row,index)=>{
          row.sequence=index+1;
          row.record.sequence=index+1;
        });
        rows.unshift({kind:"point",player,record:spawn,sequence:0});
      }else{
        rows.forEach((row,index)=>{
          row.sequence=index;
          row.record.sequence=index;
        });
      }
      for(const row of rows){
        if(row.kind==="point"){
          const point=row.record;
          if(!previousPoint){
            point.action="spawn";
            delete point.path;
            point.travelSeconds=0;
            point.actionSeconds=0;
          }else{
            if(point.action==="spawn")point.action="move";
            const route=findWalkPath(grid,previousPoint,point);
            if(!route)throw new Error("Não foi possível refazer uma rota sem atravessar paredes.");
            if(route.length>=2)point.path=route;else delete point.path;
            point.travelSeconds=estimateMovementSeconds(route,point.action,true);
            point.actionSeconds=stageActionExtraSeconds(point.action);
          }
          previousPoint=point;
        }else{
          if(!previousPoint)throw new Error("A granada ficou sem uma posição de arremesso.");
          const item=row.record;
          item.from={x:Number(previousPoint.x),y:Number(previousPoint.y)};
          const trajectory=estimateGrenadeFlight(item.type,item.from,item.to,grid,item.throwMode||"auto");
          item.flightSeconds=trajectory.flightSeconds;
          item.arcHeight=trajectory.arcHeight;
          item.throwMode=trajectory.mode;
          item.highArc=trajectory.highArc;
          item.rangeLimited=trajectory.rangeLimited;
          item.worldDistance=trajectory.worldDistance;
          item.throwSpeed=trajectory.throwSpeed;
          item.angleDegrees=trajectory.angleDegrees;
          item.durationSeconds=(Number(item.prepSeconds)||GRENADE_PREPARATION_SECONDS)+trajectory.flightSeconds;
        }
      }
    }
    recalculateStageSchedule();
  }

  async function removeSelectedStageLastAction() {
    const playerId=selectedPlayerId;
    if(!playerId){notify("Selecione um jogador.");return;}
    const events=playerEventsInStage(playerId,selectedStageIndex);
    const last=events.at(-1);
    if(!last){notify("Esse jogador não tem acontecimentos nesta etapa.");return;}
    if(last.kind==="grenade"){
      grenades=grenades.filter(item=>item.id!==last.record.id);
      recalculateStageSchedule();
    }else{
      const player=players.find(item=>item.id===playerId);
      const previousPoints=player.points.map(point=>({...point,path:Array.isArray(point.path)?point.path.map(pos=>({...pos})):point.path}));
      const previousGrenades=grenades.map(item=>({...item,from:{...item.from},to:{...item.to}}));
      player.points=player.points.filter(point=>point.id!==last.record.id);
      try{
        await rebuildPlayerQueuePaths(player);
      }catch(error){
        player.points=previousPoints;
        grenades=previousGrenades;
        recalculateStageSchedule();
        notify("Não foi possível remover esse ponto sem invalidar a rota: "+error.message);
        return;
      }
    }
    currentTime=getStageStart(selectedStageIndex);
    markDirty();renderBoard();
  }
  function migrateLegacyStageRoutes() {
    return getWalkGrid().then(async grid=>{
      await migrateLegacyRoutes();
      recalculateStageSchedule();
      renderBoard();
    });
  }
  const migrateLegacyRoutesV4Base=migrateLegacyRoutes;
  migrateLegacyRoutes = async function() {
    await migrateLegacyRoutesV4Base();
    players.forEach(player=>{
      player.points.sort((a,b)=>pointStage(a)-pointStage(b)||pointSequence(a)-pointSequence(b));
      player.points.forEach(point=>{
        const previous=lastPlayerPointBefore(player,pointStage(point),pointSequence(point));
        if(previous && Array.isArray(point.path) && point.path.length>=2) {
          point.travelSeconds=estimateMovementSeconds(point.path,point.action,true);
        }
      });
    });
    recalculateStageSchedule();
  };
  openEditor = function() {
    openEditorV4Base();
    selectedStageIndex=0;
    recalculateStageSchedule();
    currentTime=getStageStart(0);
    renderBoard();
  };
  function initStrategyLabV4() {
    $("#addStepButton").addEventListener("click",addNewStage);
    $("#stageGrid").addEventListener("click",event=>{
      const button=event.target.closest("[data-stage-index]");
      if(button){stopPlayback();setStage(Number(button.dataset.stageIndex));}
    });
    $("#undoWaypointButton").removeEventListener("click",undoWaypoint);
    $("#undoWaypointButton").addEventListener("click",removeSelectedStageLastAction);
    $("#timelineRange").addEventListener("input",event=>{stopPlayback();setStage(event.target.value);});
    $("#durationInput").value="";
    $("#durationInput").hidden=true;
    $("#stageGrid").setAttribute("aria-label","Selecione o quadrado da etapa que deseja editar");
    recalculateStageSchedule();
    renderStageGrid();renderStageActionList();updateClock();
  }

  const handleMapChangeV4Base=handleMapChange;
  handleMapChange = function() {
    handleMapChangeV4Base();
    walkGridCache.clear();
    players.forEach(player=>player.points.forEach(point=>{
      delete point.path;
      delete point.travelSeconds;
    }));
    recalculateStageSchedule();
    getWalkGrid().then(()=>migrateLegacyRoutes().then(()=>renderBoard())).catch(error=>{
      console.error("ACS map route recalculation:",error);
      notify("Mapa alterado. Não foi possível recalcular todas as rotas: "+error.message);
    });
  };

  document.addEventListener("DOMContentLoaded",initStrategyLabV4);


})();