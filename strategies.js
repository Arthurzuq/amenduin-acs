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
  document.addEventListener("DOMContentLoaded",init);
})();