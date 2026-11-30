/* ACS 6.0 — team identity, image uploads and team profiles. */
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
})();
