/* Ponte entre a Agenda Social Belle e o Supabase: login, planilha publicada, dados e artes. */
(function(){
  'use strict';
  var CFG=window.BELLE_CONFIG||{};
  var PX='data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  window.PX=PX;
  function err(code,message){ var e=new Error(message||code); e.code=code; return e; }
  function notify(msg){ window.dispatchEvent(new CustomEvent('belle-msg',{detail:msg})); }
  var sb=null;
  function client(){ if(!sb) sb=window.supabase.createClient(CFG.SUPABASE_URL,CFG.SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true}}); return sb; }

  /* ---------- login (e-mail e senha) ---------- */
  var overlay=null, loginPromise=null, loginResolve=null;
  function showOverlay(msg){
    if(!overlay){
      var mail=(function(){ try{ return localStorage.getItem('belle_mail')||''; }catch(_){ return ''; } })();
      var h=new Date().getHours(), oi=h<12?'Bom dia':h<18?'Boa tarde':'Boa noite';
      var css='#lg-ov{position:fixed;inset:0;z-index:9999;display:flex;background:var(--bg,#F8F3FB);font-family:var(--font-body,system-ui);color:var(--ink,#381B49);overflow:auto}'+
        '#lg-ov *{box-sizing:border-box}'+
        '#lg-art{position:relative;flex:1 1 52%;display:flex;flex-direction:column;justify-content:center;padding:48px 56px;color:#fff;overflow:hidden;background:linear-gradient(140deg,#A11176 0%,#8461F4 62%,#81D8E5 130%)}'+
        '#lg-art:before{content:"";position:absolute;width:520px;height:520px;right:-180px;top:-160px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.22),rgba(255,255,255,0) 68%)}'+
        '#lg-art:after{content:"";position:absolute;width:420px;height:420px;left:-140px;bottom:-180px;border-radius:50%;background:radial-gradient(circle,rgba(129,216,229,.45),rgba(129,216,229,0) 70%)}'+
        '.lg-top{position:relative;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:16px}'+
        '.lg-belle{display:block;height:84px;width:auto;filter:drop-shadow(0 2px 8px rgba(56,27,73,.25))}'+
        '.lg-brand{position:relative;z-index:1;display:flex;align-items:center;gap:12px;font:700 15px var(--font-display,system-ui);letter-spacing:.01em}'+
        '.lg-brand img{width:40px;height:40px;border-radius:12px;box-shadow:0 6px 18px rgba(56,27,73,.25)}'+
        '.lg-brand small{display:block;font:600 12px var(--font-body,system-ui);opacity:.8}'+
        '.lg-b{position:relative;z-index:1;display:block;width:min(400px,72%);height:auto;margin:32px auto;filter:drop-shadow(0 10px 30px rgba(56,27,73,.3))}'+
        '.lg-grid{position:relative;z-index:1;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;width:min(300px,62%);margin:40px auto;transform:rotate(-6deg)}'+
        '.lg-grid i{display:block;aspect-ratio:4/5;border-radius:16px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.22);backdrop-filter:blur(2px)}'+
        '.lg-grid i:nth-child(3){background:#81D8E5;border-color:#81D8E5}'+
        '.lg-grid i:nth-child(5){background:#fff;display:flex;align-items:center;justify-content:center}'+
        '.lg-grid i:nth-child(2),.lg-grid i:nth-child(7){background:rgba(255,255,255,.3)}'+
        '.lg-pitch{position:relative;z-index:1;max-width:440px}'+
        '.lg-pitch h2{margin:0 0 12px;font:800 clamp(26px,3vw,36px)/1.15 var(--font-display,system-ui)}'+
        '.lg-pitch p{margin:0;font-size:15px;line-height:1.55;opacity:.88}'+
        '#lg-side{position:relative;z-index:1;flex:1 1 48%;display:flex;align-items:center;justify-content:center;padding:40px 24px}'+
        '#lg-form{width:100%;max-width:380px}'+
        '.lg-hi{display:inline-flex;align-items:center;gap:6px;margin-bottom:14px;padding:6px 12px;border-radius:999px;background:var(--panel,#fff);border:1px solid var(--line,#E6DCEE);font:600 13px var(--font-display,system-ui);color:var(--accent,#A11176)}'+
        '#lg-form h1{margin:0 0 8px;font:800 30px/1.15 var(--font-display,system-ui);color:var(--ink,#381B49)}'+
        '#lg-msg{margin:0 0 28px;color:var(--body,#5A4869);font-size:15px;line-height:1.5}'+
        '#lg-msg.err{padding:10px 14px;border-radius:12px;background:rgba(240,98,98,.12);color:#C23B3B;font-weight:600}'+
        '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) #lg-msg.err{color:#FF9A9A;background:rgba(240,98,98,.16)}}:root[data-theme="dark"] #lg-msg.err{color:#FF9A9A;background:rgba(240,98,98,.16)}'+
        '.lg-f{display:block;margin-bottom:16px}'+
        '.lg-f span{display:block;margin-bottom:6px;font:600 13px var(--font-display,system-ui);color:var(--ink,#381B49)}'+
        '.lg-in{position:relative;display:block}'+
        '.lg-in input{display:block;width:100%;min-height:52px;padding:0 16px;border:1.5px solid var(--line,#E6DCEE);border-radius:14px;background:var(--panel,#fff);color:var(--ink,#381B49);font:16px var(--font-body,system-ui);outline:0;transition:border-color .15s,box-shadow .15s}'+
        '.lg-in input::placeholder{color:var(--muted,#9A8BA6)}'+
        '.lg-in input:focus{border-color:#8461F4;box-shadow:0 0 0 4px rgba(132,97,244,.16)}'+
        '#lg-pass{padding-right:84px}'+
        '#lg-eye{position:absolute;right:8px;top:50%;transform:translateY(-50%);min-height:36px;padding:0 12px;border:0;border-radius:10px;background:transparent;color:var(--accent,#A11176);font:600 13px var(--font-display,system-ui);cursor:pointer}'+
        '#lg-eye:hover{background:rgba(161,17,118,.08)}'+
        '#lg-btn{width:100%;min-height:54px;margin-top:10px;border:0;border-radius:14px;background:linear-gradient(100deg,#A11176,#8461F4);color:#fff;font:700 16px var(--font-display,system-ui);cursor:pointer;box-shadow:0 10px 24px rgba(161,17,118,.28);transition:transform .15s,box-shadow .15s,opacity .15s}'+
        '#lg-btn:hover{transform:translateY(-1px);box-shadow:0 14px 30px rgba(161,17,118,.34)}'+
        '#lg-btn:disabled{opacity:.7;cursor:wait;transform:none}'+
        '.lg-foot{margin:28px 0 0;text-align:center;font-size:13px;color:var(--muted,#9A8BA6)}'+
        '@media (max-width:860px){#lg-ov{flex-direction:column}.lg-belle{height:54px}#lg-art{flex:0 0 auto;padding:28px 24px 48px}.lg-grid,.lg-b{display:none}#lg-art:before{width:320px;height:320px;right:-120px;top:-140px}.lg-pitch{margin-top:0}.lg-pitch h2{font-size:22px;margin-bottom:6px}.lg-pitch p{font-size:14px}#lg-side{flex:1 0 auto;align-items:flex-start;margin-top:-26px;padding:0 16px 32px}#lg-form{padding:26px 22px;border-radius:22px;background:var(--panel,#fff);box-shadow:0 12px 34px rgba(56,27,73,.12)}#lg-form h1{font-size:25px}}';
      overlay=document.createElement('div'); overlay.id='lg-ov';
      overlay.innerHTML='<style>'+css+'</style>'+
        '<aside id="lg-art">'+
        '<img class="lg-b" src="belle-b-branco.png" alt="" aria-hidden="true">'+
        '<div class="lg-pitch"><h2>Gestão e crescimento para clínicas.</h2><p>Calendário, artes e métricas da Belle em um lugar só.</p></div></aside>'+
        '<main id="lg-side"><form id="lg-form" novalidate>'+
        '<div class="lg-hi">'+oi+(mail?', que bom te ver de novo':'')+' ✨</div>'+
        '<h1>Entrar na Agenda</h1>'+
        '<p id="lg-msg">Entre para ver a planilha e salvar o que você organizar.</p>'+
        '<label class="lg-f"><span>E-mail</span><span class="lg-in"><input id="lg-mail" type="email" autocomplete="username" placeholder="voce@bellesoftware.com.br" required></span></label>'+
        '<label class="lg-f"><span>Senha</span><span class="lg-in"><input id="lg-pass" type="password" autocomplete="current-password" placeholder="Sua senha" required><button id="lg-eye" type="button" aria-label="Mostrar senha">Mostrar</button></span></label>'+
        '<button id="lg-btn" type="submit">Entrar</button>'+
        '<p class="lg-foot">Acesso só para a equipe Belle.</p></form></main>';
      document.body.appendChild(overlay);
      var mi=overlay.querySelector('#lg-mail'), pi=overlay.querySelector('#lg-pass'), eye=overlay.querySelector('#lg-eye'), msgEl=overlay.querySelector('#lg-msg');
      mi.value=mail; setTimeout(function(){ try{ (mail?pi:mi).focus(); }catch(_){} },50);
      eye.addEventListener('click',function(){ var show=pi.type==='password'; pi.type=show?'text':'password'; eye.textContent=show?'Ocultar':'Mostrar'; eye.setAttribute('aria-label',show?'Ocultar senha':'Mostrar senha'); pi.focus(); });
      overlay.querySelector('#lg-form').addEventListener('submit',async function(e){
        e.preventDefault(); var b=overlay.querySelector('#lg-btn');
        if(!mi.value.trim()||!pi.value){ msgEl.className='err'; msgEl.textContent='Preencha o e-mail e a senha.'; return; }
        b.disabled=true; b.textContent='Entrando…';
        var r=await client().auth.signInWithPassword({email:mi.value.trim(),password:pi.value});
        b.disabled=false; b.textContent='Entrar';
        if(r.error){ msgEl.className='err'; msgEl.textContent='E-mail ou senha incorretos. Tente de novo.'; return; }
        msgEl.className=''; setRole(r.data.session); overlay.style.display='none'; if(loginResolve){ var f=loginResolve; loginResolve=null; loginPromise=null; f(r.data.session); }
      });
    }
    if(msg){ var m=overlay.querySelector('#lg-msg'); m.className=''; m.textContent=msg; }
    overlay.style.display='flex';
  }
  function setRole(sess){
    var em=(sess&&sess.user&&sess.user.email||'').toLowerCase(), dona=em===String(CFG.EMAIL||'').toLowerCase();
    window.belleRole=dona?'dona':'leitor'; window.belleEmail=em;
    var apply=function(){ document.body.classList.toggle('ro',!dona); window.dispatchEvent(new CustomEvent('belle-role',{detail:window.belleRole})); };
    if(document.body) apply(); else document.addEventListener('DOMContentLoaded',apply);
    try{ localStorage.setItem('belle_mail',em); }catch(_){}
  }
  async function ensureSession(){
    var s=(await client().auth.getSession()).data.session; if(s){ if(!window.belleRole) setRole(s); return s; }
    if(!loginPromise){ loginPromise=new Promise(function(res){ loginResolve=res; }); if(document.body) showOverlay(); else document.addEventListener('DOMContentLoaded',function(){ showOverlay(); }); }
    return loginPromise;
  }

  /* ---------- planilha (leitura direta das abas Calendário e Stories) ---------- */
  /* Nomes das abas vêm do config.js (ABA_FEED e ABA_STORIES). Se renomear uma aba, mude só lá. */
  var ABA_F=(window.BELLE_CONFIG&&BELLE_CONFIG.ABA_FEED)||'Calendário', ABA_S=(window.BELLE_CONFIG&&BELLE_CONFIG.ABA_STORIES)||'Stories';
  function rg(aba,cells){ return "'"+String(aba).replace(/'/g,"''")+"'!"+cells; }
  function parseCSV(t){
    var rows=[], row=[], f='', q=false;
    for(var i=0;i<t.length;i++){ var c=t[i];
      if(q){ if(c==='"'){ if(t[i+1]==='"'){ f+='"'; i++; } else q=false; } else f+=c; }
      else if(c==='"') q=true; else if(c===','){ row.push(f); f=''; }
      else if(c==='\n'||c==='\r'){ if(c==='\r'&&t[i+1]==='\n') i++; row.push(f); rows.push(row); row=[]; f=''; }
      else f+=c; }
    if(f!==''||row.length){ row.push(f); rows.push(row); } return rows;
  }
  /* Leitura com login (função planilha-ler). Se ela ainda não estiver no ar, devolve null e vale a leitura direta de antes. */
  async function lerComLogin(id,aba){
    try{ var r=await client().functions.invoke('planilha-ler',{body:{planilha:id,aba:aba}}); if(r.error||!r.data||!r.data.values) return null;
      var v=r.data.values; while(v.length&&v[v.length-1].every(function(x){ return x===''; })) v.pop(); return v.length?v:null;
    }catch(_){ return null; }
  }
  /* Métricas com login (tabela painel_dados). Enquanto a linha não existir, lê o arquivo antigo. */
  window.belleDados=async function(chave){
    try{ await ensureSession(); var r=await client().from('painel_dados').select('dados').eq('chave',chave).maybeSingle(); if(!r.error&&r.data) return r.data.dados; }catch(_){}
    var f=await fetch(chave+'?t='+Date.now(),{cache:'no-store'}); if(!f.ok) throw err('tool_error'); return f.json();
  };
  var mcp={
    callTool:async function(server,tool,input){
      if(tool!=='get_values') throw err('tool_error');
      await ensureSession();
      var aba=/^([^!]+)!/.exec(input.range); aba=aba&&aba[1];
      if(aba!==ABA_F&&aba!==ABA_S&&aba!==((window.BELLE_CONFIG&&BELLE_CONFIG.ABA_STORIES_ANTIGA)||'excluir')) throw err('tool_error');
      var lida=await lerComLogin(input.spreadsheetId,aba); if(lida) return {payload:{values:lida}};
      var url='https://docs.google.com/spreadsheets/d/'+input.spreadsheetId+'/gviz/tq?tqx=out:csv&headers=0&sheet='+encodeURIComponent(aba);
      var r=await fetch(url,{cache:'no-store'}); if(!r.ok) throw err('tool_error','Planilha '+r.status);
      var rows=parseCSV(await r.text());
      while(rows.length&&rows[rows.length-1].every(function(x){ return x===''; })) rows.pop();
      /* A leitura direta apaga o título de colunas de data; recoloca "Data" na coluna que tem datas. */
      if(rows.length>1&&rows[0].map(function(h){ return h.trim().toLowerCase(); }).indexOf('data')<0){
        for(var c=0;c<rows[0].length;c++){ if(rows[0][c].trim()) continue; var n=0,t=0;
          for(var k=1;k<rows.length;k++){ var v=(rows[k][c]||'').trim(); if(!v) continue; t++; if(/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v)) n++; }
          if(t&&n/t>=0.5){ rows[0][c]='Data'; break; } }
      }
      return {payload:{values:rows}};
    },
    invalidate:async function(){}
  };

  /* ---------- dados do app (tabela itens) ---------- */
  var state={}, dirty={}, cbs=[], flushTimer=null, flushing=null, lastJson='', started=false;
  function emit(){ var docs=Object.keys(state).map(function(id){ var d=state[id]; return {id:id,data:function(){ return d; }}; }); lastJson=JSON.stringify(state); cbs.forEach(function(cb){ try{ cb({docs:docs}); }catch(_){} }); }
  async function readAll(){
    var out={}, from=0; for(;;){ var r=await client().from('itens').select('id,data').range(from,from+999); if(r.error) throw r.error; r.data.forEach(function(x){ out[x.id]=x.data||{}; }); if(r.data.length<1000) break; from+=1000; }
    return out;
  }
  function schedule(){ clearTimeout(flushTimer); flushTimer=setTimeout(flush,600); }
  function flush(){
    if(flushing){ schedule(); return flushing; }
    var ids=Object.keys(dirty); if(!ids.length) return Promise.resolve();
    flushing=(async function(){
      try{
        var rows=ids.map(function(id){ return {id:id,data:state[id],updated_at:new Date().toISOString()}; });
        var r=await client().from('itens').upsert(rows); if(r.error) throw r.error;
        ids.forEach(function(id){ delete dirty[id]; });
      }catch(e){ notify('Não consegui salvar agora. Vou tentar de novo.'); setTimeout(schedule,5000); }
      finally{ flushing=null; }
    })();
    return flushing;
  }
  async function pull(){
    if(Object.keys(dirty).length||flushing) return;
    try{ var remote=await readAll(); var j=JSON.stringify(remote); if(j!==lastJson){ state=remote; emit(); } }catch(_){}
  }
  async function start(errCb){
    if(started) return; started=true;
    try{
      await ensureSession(); var remote=await readAll();
      if(!Object.keys(remote).length){
        try{ var s=await fetch('seed.json',{cache:'no-store'}); if(s.ok){ remote=await s.json(); Object.keys(remote).forEach(function(id){ dirty[id]=1; }); } }catch(_){}
      }
      state=remote; emit(); if(Object.keys(dirty).length) flush();
      setInterval(pull,60000); document.addEventListener('visibilitychange',function(){ if(!document.hidden) pull(); });
    }catch(e){ started=false; if(errCb) errCb(e); }
  }
  var db={
    collection:function(){ return {onSnapshot:function(cb,errCb){ cbs.push(cb); start(errCb); return function(){}; }}; },
    doc:function(path){ var id=path.split('/')[1]; return {set:function(data){ state[id]=data; dirty[id]=1; schedule(); return Promise.resolve(); }}; }
  };

  /* ---------- artes (armazenamento privado) ---------- */
  var cacheP=null; function cache(){ if(!cacheP) cacheP=(window.caches?caches.open('belle-artes'):Promise.reject()).catch(function(){ return null; }); return cacheP; }
  var urls={}, queue=[], active=0;
  async function fetchBlob(id){
    var c=await cache(), key='/_arte/'+id;
    if(c){ var hit=await c.match(key); if(hit) return hit.blob(); }
    await ensureSession(); var r=await client().storage.from('artes').download(id); if(r.error) throw r.error;
    var b=r.data; if(c){ try{ await c.put(key,new Response(b,{headers:{'Content-Type':b.type}})); }catch(_){} } return b;
  }
  function blobUrl(id){ if(!urls[id]) urls[id]=fetchBlob(id).then(function(b){ return URL.createObjectURL(b); }); return urls[id]; }
  function pump(){ while(active<4&&queue.length){ var job=queue.shift(); active++; job().finally(function(){ active--; pump(); }); } }
  function hydrate(root){
    (root.querySelectorAll?root.querySelectorAll('img[data-blob]:not([data-h])'):[]).forEach(function(img){
      img.dataset.h='1'; var id=img.dataset.blob;
      queue.push(function(){ return blobUrl(id).then(function(u){ img.src=u; }).catch(function(){ delete urls[id]; img.style.visibility='hidden'; }); }); pump();
    });
  }
  function uid(){ return (window.crypto&&crypto.randomUUID)?crypto.randomUUID():String(Date.now())+Math.random().toString(16).slice(2); }
  var assets={
    upload:async function(file){
      await ensureSession(); var ext=((file.name||'').split('.').pop()||'png').toLowerCase().replace(/[^a-z0-9]/g,'')||'png', id=uid()+'.'+ext;
      var r=await client().storage.from('artes').upload(id,file,{contentType:file.type||'image/png',upsert:false}); if(r.error) throw r.error;
      return {id:id};
    },
    delete:async function(id){ await client().storage.from('artes').remove([id]); var c=await cache(); if(c) c.delete('/_arte/'+id); delete urls[id]; }
  };
  var realFetch=window.fetch.bind(window);
  window.fetch=function(u,o){ if(typeof u==='string'&&u.indexOf('/_blob/')===0){ return fetchBlob(u.slice(7)).then(function(b){ return new Response(b,{headers:{'Content-Type':b.type}}); }); } return realFetch(u,o); };
  document.addEventListener('DOMContentLoaded',function(){ hydrate(document); new MutationObserver(function(ms){ ms.forEach(function(m){ m.addedNodes.forEach(function(n){ if(n.nodeType===1){ if(n.matches&&n.matches('img[data-blob]')) hydrate({querySelectorAll:function(){ return [n]; }}); else hydrate(n); } }); }); }).observe(document.body,{childList:true,subtree:true}); });

  /* ---------- downloads ---------- */
  var downloads={
    save:async function(o){
      var f=new File([o.data],o.filename,{type:o.data.type||'image/png'});
      if(navigator.canShare&&navigator.canShare({files:[f]})&&/iPhone|iPad|Android/i.test(navigator.userAgent)){
        try{ await navigator.share({files:[f]}); return {status:'saved'}; }catch(e){ if(e&&e.name==='AbortError') throw err('declined'); }
      }
      var a=document.createElement('a'); a.href=URL.createObjectURL(o.data); a.download=o.filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(a.href); },4000);
      return {status:'saved'};
    }
  };


  /* ---------- Google Agenda: cria os alarmes direto na agenda ---------- */
  var gTok=null, gExp=0, gClient=null;
  function gToken(){
    if(gTok&&gExp>Date.now()+60000) return Promise.resolve(gTok);
    return new Promise(function(res,rej){
      if(!(window.google&&google.accounts&&google.accounts.oauth2)) return rej(err('gis'));
      gClient=gClient||google.accounts.oauth2.initTokenClient({client_id:CFG.GOOGLE_CLIENT_ID,scope:'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/spreadsheets',callback:function(){}});
      gClient.callback=function(r){ if(r.error) return rej(err(r.error)); gTok=r.access_token; gExp=Date.now()+(r.expires_in-60)*1000; res(gTok); };
      gClient.error_callback=function(e){ rej(err(e&&e.type||'popup')); };
      gClient.requestAccessToken({prompt:'',login_hint:CFG.EMAIL});
    });
  }
  async function gcal(method,path,body){
    var t=await gToken();
    var r=await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events'+path,{method:method,headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    if(r.status===401){ gTok=null; }
    return r;
  }
  window.belleCal={
    remove:async function(eventId){
      var r=await gcal('DELETE','/'+encodeURIComponent(eventId));
      if(r.ok||r.status===404||r.status===410) return true;
      throw err('gcal','O Google Agenda recusou a remoção ('+r.status+').');
    },
    upsert:async function(list){
      var out={}; await gToken();
      for(var i=0;i<list.length;i++){ var x=list[i];
        var body=Object.assign({},x.ev,{colorId:'3',reminders:{useDefault:false,overrides:[{method:'popup',minutes:(CFG.AVISO_MIN||5)}]}});
        try{
          var r=null;
          if(x.eventId){ r=await gcal('PATCH','/'+encodeURIComponent(x.eventId),body); if(r.status===404||r.status===410) r=null; else if(r.ok){ var j0=await r.json(); if(j0.status==='cancelled') r=null; else { out[x.key]={id:j0.id}; continue; } } }
          r=await gcal('POST','',body); if(r.ok){ var j=await r.json(); out[x.key]={id:j.id}; } else out[x.key]={error:r.status};
        }catch(e){ out[x.key]={error:String(e&&e.message||e)}; }
      }
      return out;
    }
  };


  /* ---------- Planilha: grava novas datas (só com confirmação no app) ---------- */
  function colL(i){ var s=''; i++; while(i>0){ var m=(i-1)%26; s=String.fromCharCode(65+m)+s; i=Math.floor((i-1)/26); } return s; }
  function nrm(v){ return String(v==null?'':v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').trim(); }
  var WDS=['dom','seg','ter','qua','qui','sex','sáb'];
  window.belleSheets={
    applyDates:async function(sheetId,changes,parseDate){
      var t=await gToken();
      var base='https://sheets.googleapis.com/v4/spreadsheets/'+sheetId+'/values';
      var r=await fetch(base+'/'+encodeURIComponent(rg(ABA_F,'A1:Z400'))+'?valueRenderOption=FORMATTED_VALUE',{headers:{Authorization:'Bearer '+t}});
      if(!r.ok) throw err('sheet','Não consegui ler a planilha para gravar ('+r.status+').');
      var rows=(await r.json()).values||[], hi=-1, dc=-1, wc=-1;
      for(var i=0;i<rows.length&&hi<0;i++){ var h=(rows[i]||[]).map(nrm); var k=h.indexOf('data'); if(k>=0){ hi=i; dc=k; wc=h.indexOf('dia'); } }
      if(hi<0) throw err('sheet','Não achei a coluna Data na aba Calendário.');
      var per={}, pos={};
      for(var j=hi+1;j<rows.length;j++){ var d=parseDate((rows[j]||[])[dc]||''); if(!d) continue; var o=per[d]=(per[d]==null?0:per[d]+1); pos[d+'#'+o]=j+1; }
      var data=[], miss=[];
      changes.forEach(function(c){ var row=pos[c.from+'#'+c.ord]; if(!row){ miss.push(c.from); return; }
        var p=c.to.split('-'); data.push({range:rg(ABA_F,colL(dc)+row),values:[[p[2]+'/'+p[1]+'/'+p[0]]]});
        if(wc>=0){ var dt=new Date(+p[0],+p[1]-1,+p[2],12); data.push({range:rg(ABA_F,colL(wc)+row),values:[[WDS[dt.getDay()]]]}); } });
      if(miss.length) throw err('sheet','A planilha mudou desde a última leitura. Atualize e organize de novo.');
      var w=await fetch(base+':batchUpdate',{method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify({valueInputOption:'USER_ENTERED',data:data})});
      if(!w.ok) throw err('sheet','O Google recusou a gravação na planilha ('+w.status+').');
      return {updated:changes.length};
    }
  };


  /* ---------- Planilha: grava um texto editado no app (só quando a dona salva) ---------- */
  function norm2(v){ return String(v==null?'':v).replace(/\r\n/g,'\n').trim(); }
  window.belleSheets.updateText=async function(o,parseDate,labelled){
    var t=await gToken(), aba=o.kind==='feed'?ABA_F:ABA_S;
    var base='https://sheets.googleapis.com/v4/spreadsheets/'+o.sheetId+'/values';
    var r=await fetch(base+'/'+encodeURIComponent(rg(aba,'A1:Z400'))+'?valueRenderOption=FORMATTED_VALUE',{headers:{Authorization:'Bearer '+t}});
    if(!r.ok) throw err('sheet','Não consegui ler a planilha ('+r.status+').');
    var rows=(await r.json()).values||[], hi=-1, h=[];
    for(var i=0;i<rows.length&&hi<0;i++){ h=(rows[i]||[]).map(nrm); if(h.indexOf('data')>=0) hi=i; }
    if(hi<0&&aba===ABA_S){ hi=0; h=(rows[0]||[]).map(nrm); }
    var dc=h.indexOf('data'); if(dc<0&&aba===ABA_S){ dc=0; }
    var pick={legenda:function(x){return x.indexOf('legenda')===0;},gancho:function(x){return x.indexOf('gancho')===0;},cta:function(x){return x==='cta';},roteiro:function(x){return x.indexOf('roteiro')===0;},copy:function(x){return x==='copy'||x.indexOf('conteudo')===0;}}[o.field];
    var cc=-1; for(var k=0;k<h.length;k++){ if(pick&&pick(h[k])){ cc=k; break; } }
    if(dc<0||cc<0) throw err('sheet','Não achei a coluna na aba '+aba+'.');
    var per={}, row=-1;
    for(var j=hi+1;j<rows.length;j++){ var d=parseDate((rows[j]||[])[dc]||''); if(!d) continue; var n=per[d]=(per[d]==null?0:per[d]+1); if(d===o.date&&n===o.ord){ row=j; break; } }
    if(row<0) throw err('sheet','Não achei a linha deste item. Atualize a planilha e tente de novo.');
    var cur=String((rows[row]||[])[cc]||''), next;
    if(o.kind==='story'&&o.n!=null&&labelled(cur,'STORY')){
      var mp=labelled(cur,'STORY'); if(norm2(mp[o.n])!==norm2(o.old)) throw err('conflito','Esse texto mudou na planilha. Atualize antes de editar.');
      var re=/STORY\s*(\d+)\s*:/gi, hits=[], m; while((m=re.exec(cur))){ hits.push({n:+m[1],start:m.index,end:re.lastIndex}); }
      var hh=null, end=cur.length; for(var q=0;q<hits.length;q++){ if(hits[q].n===o.n){ hh=hits[q]; end=q+1<hits.length?hits[q+1].start:cur.length; break; } }
      var seg=cur.slice(hh.end,end), keep=(seg.match(/\s*APROVADO em [\d\/]+[^\n]*\s*$/i)||[''])[0], body=keep?seg.slice(0,seg.length-keep.length):seg, tail=(body.match(/\s*$/)||[''])[0];
      next=cur.slice(0,hh.end)+' '+norm2(o.value)+(tail||(end<cur.length?'\n':''))+keep+cur.slice(end);
    }else{
      if(norm2(cur)!==norm2(o.old)) throw err('conflito','Esse texto mudou na planilha. Atualize antes de editar.');
      next=o.value;
    }
    var w=await fetch(base+':batchUpdate',{method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify({valueInputOption:'RAW',data:[{range:rg(aba,colL(cc)+(row+1)),values:[[next]]}]})});
    if(!w.ok) throw err('sheet','O Google recusou a gravação ('+w.status+').');
    return true;
  };


  /* ---------- Planilha: novo item, mudar de dia, separar story ---------- */
  async function readTab(sheetId,aba){
    var t=await gToken(), base='https://sheets.googleapis.com/v4/spreadsheets/'+sheetId+'/values';
    var r=await fetch(base+'/'+encodeURIComponent(rg(aba,'A1:Z400'))+'?valueRenderOption=FORMATTED_VALUE',{headers:{Authorization:'Bearer '+t}});
    if(!r.ok) throw err('sheet','Não consegui ler a planilha ('+r.status+').');
    var rows=(await r.json()).values||[], hi=-1, h=[];
    for(var i=0;i<rows.length&&hi<0;i++){ h=(rows[i]||[]).map(nrm); if(h.indexOf('data')>=0) hi=i; }
    if(hi<0&&aba===ABA_S){ hi=0; h=(rows[0]||[]).map(nrm); }
    if(hi<0) throw err('sheet','Não achei a coluna Data na aba '+aba+'.');
    return {t:t,base:base,rows:rows,hi:hi,h:h,dc:h.indexOf('data')};
  }
  function findRow(T,parseDate,date,ord){ var per={}; for(var j=T.hi+1;j<T.rows.length;j++){ var d=parseDate((T.rows[j]||[])[T.dc]||''); if(!d) continue; var n=per[d]=(per[d]==null?0:per[d]+1); if(d===date&&n===ord) return j; } return -1; }
  function colOf(h,f){ for(var k=0;k<h.length;k++){ if(f(h[k])) return k; } return -1; }
  function br(iso){ var p=iso.split('-'); return p[2]+'/'+p[1]+'/'+p[0]; }
  function safe(v){ v=String(v==null?'':v); return /^[=+\-@]/.test(v)?"'"+v:v; }
  var COLS={
    feed:{data:function(x){return x==='data';},dia:function(x){return x==='dia';},status:function(x){return x==='status';},formato:function(x){return x==='formato';},tema:function(x){return x==='tema';},gancho:function(x){return x.indexOf('gancho')===0;},legenda:function(x){return x.indexOf('legenda')===0;},cta:function(x){return x==='cta';},ig:function(x){return x==='ig';}},
    story:{data:function(x){return x==='data';},tipo:function(x){return x==='o que e'||x==='tipo';},copy:function(x){return x==='copy'||x.indexOf('conteudo')===0;},inter:function(x){return x.indexOf('interacao')===0;},seq:function(x){return x.indexOf('sequencia')===0;},ordem:function(x){return x==='ordem';},pilar:function(x){return x==='pilar';},status:function(x){return x==='status';},dest:function(x){return x.indexOf('salvar')===0;},obs:function(x){return x.indexOf('observ')===0;}}
  };
  async function writeAppend(T,aba,arr){
    var w=await fetch(T.base+'/'+encodeURIComponent(rg(aba,'A'+(T.hi+1)))+':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',{method:'POST',headers:{Authorization:'Bearer '+T.t,'Content-Type':'application/json'},body:JSON.stringify({values:[arr]})});
    if(!w.ok) throw err('sheet','O Google recusou a gravação ('+w.status+').');
  }
  function rowFrom(T,kind,f){ var arr=[], map=COLS[kind]; for(var k=0;k<T.h.length;k++) arr.push('');
    Object.keys(f).forEach(function(key){ var c=map[key]?colOf(T.h,map[key]):-1; if(c<0||f[key]==null||f[key]==='') return; arr[c]=key==='data'?br(f[key]):safe(f[key]); });
    if(kind==='feed'){ var dc=colOf(T.h,map.dia); if(dc>=0){ var p=f.data.split('-'); arr[dc]=WDS[new Date(+p[0],+p[1]-1,+p[2],12).getDay()]; } }
    while(arr.length&&arr[arr.length-1]==='') arr.pop(); return arr; }
  window.belleSheets.appendItem=async function(o,parseDate){
    var aba=o.kind==='feed'?ABA_F:ABA_S, T=await readTab(o.sheetId,aba);
    await writeAppend(T,aba,rowFrom(T,o.kind,o.fields)); return true;
  };
  window.belleSheets.moveRow=async function(o,parseDate){
    var aba=o.kind==='feed'?ABA_F:ABA_S, T=await readTab(o.sheetId,aba), row=findRow(T,parseDate,o.date,o.ord);
    if(row<0) throw err('sheet','Não achei a linha deste item. Atualize e tente de novo.');
    var data=[{range:rg(aba,colL(T.dc)+(row+1)),values:[[br(o.to)]]}], wc=colOf(T.h,COLS.feed.dia);
    if(o.kind==='feed'&&wc>=0){ var p=o.to.split('-'); data.push({range:rg(aba,colL(wc)+(row+1)),values:[[WDS[new Date(+p[0],+p[1]-1,+p[2],12).getDay()]]]}); }
    var w=await fetch(T.base+':batchUpdate',{method:'POST',headers:{Authorization:'Bearer '+T.t,'Content-Type':'application/json'},body:JSON.stringify({valueInputOption:'USER_ENTERED',data:data})});
    if(!w.ok) throw err('sheet','O Google recusou a gravação ('+w.status+').'); return true;
  };
  function cutSeg(text,word,n){
    var re=new RegExp(word+'\\s*(\\d+)\\s*:','gi'), hits=[], m; while((m=re.exec(text))){ hits.push({n:+m[1],start:m.index,end:re.lastIndex}); }
    for(var q=0;q<hits.length;q++){ if(hits[q].n===n){ var end=q+1<hits.length?hits[q+1].start:text.length; return {seg:text.slice(hits[q].end,end).trim(),rest:(text.slice(0,hits[q].start)+text.slice(end)).replace(/\n{3,}/g,'\n\n').trim()}; } }
    return null;
  }
  /* Status: grava na coluna Status da planilha o status que o app mostra. list: [{kind,date,ord,status,check}] */
  window.belleSheets.hasToken=function(){ return !!(gTok&&gExp>Date.now()+60000); };
  window.belleSheets.setStatuses=async function(sheetId,list,parseDate){
    var done=[], tabs={};
    for(var i=0;i<list.length;i++){ var o=list[i], aba=o.kind==='feed'?ABA_F:ABA_S;
      var T=tabs[aba]||(tabs[aba]=await readTab(sheetId,aba)), sc=colOf(T.h,COLS[o.kind==='feed'?'feed':'story'].status); if(sc<0) continue;
      var row=findRow(T,parseDate,o.date,o.ord); if(row<0) continue;
      if(o.check&&o.kind!=='feed'){ var cc=colOf(T.h,COLS.story.copy), cur=nrm((T.rows[row]||[])[cc]||'').slice(0,40); if(cur!==nrm(o.check).slice(0,40)) continue; }
      if(String((T.rows[row]||[])[sc]||'').trim()===o.status){ done.push(o); continue; }
      (T.data=T.data||[]).push({range:rg(aba,colL(sc)+(row+1)),values:[[o.status]]}); done.push(o); }
    for(var a in tabs){ var T2=tabs[a]; if(!T2.data||!T2.data.length) continue;
      var w=await fetch(T2.base+':batchUpdate',{method:'POST',headers:{Authorization:'Bearer '+T2.t,'Content-Type':'application/json'},body:JSON.stringify({valueInputOption:'RAW',data:T2.data})});
      if(!w.ok) throw err('sheet','O Google recusou a gravação ('+w.status+').'); }
    return done;
  };
  window.belleSheets.splitStory=async function(o,parseDate,labelled){
    var T=await readTab(o.sheetId,ABA_S), row=findRow(T,parseDate,o.date,o.ord);
    if(row<0) throw err('sheet','Não achei a linha deste story. Atualize e tente de novo.');
    var map=COLS.story, cc=colOf(T.h,map.copy), ic=colOf(T.h,map.inter), r=T.rows[row]||[];
    var cur=String(r[cc]||''), lab=labelled(cur,'STORY'); if(!lab||norm2(lab[o.n])!==norm2(o.old)) throw err('conflito','Esse story mudou na planilha. Atualize antes de mover.');
    var c=cutSeg(cur,'STORY',o.n), inter=String(ic>=0?(r[ic]||''):''), ci=inter&&labelled(inter,'Story')?cutSeg(inter,'Story',o.n):null;
    var f={data:o.to,tipo:r[colOf(T.h,map.tipo)]||'',copy:'STORY 1: '+c.seg,inter:ci?'Story 1: '+ci.seg:'',objetivo:r[colOf(T.h,map.objetivo)]||'',status:r[colOf(T.h,map.status)]||''};
    var data=[{range:rg(ABA_S,colL(cc)+(row+1)),values:[[c.rest]]}]; if(ci) data.push({range:rg(ABA_S,colL(ic)+(row+1)),values:[[ci.rest]]});
    var w=await fetch(T.base+':batchUpdate',{method:'POST',headers:{Authorization:'Bearer '+T.t,'Content-Type':'application/json'},body:JSON.stringify({valueInputOption:'RAW',data:data})});
    if(!w.ok) throw err('sheet','O Google recusou a gravação ('+w.status+').');
    await writeAppend(T,ABA_S,rowFrom(T,'story',f)); return true;
  };
  /* Acesso ao Supabase para a aba Respostas (respostas.js). */
  window.belleSb={client:client, ensureSession:ensureSession};
  window.claude={use:async function(n){ return n==='mcp'?mcp:n==='db'?db:n==='assets'?assets:n==='downloads'?downloads:null; }};
  window.addEventListener('belle-msg',function(e){ var t=document.getElementById('toast'); if(t){ t.textContent=e.detail; t.hidden=false; clearTimeout(window.__bt); window.__bt=setTimeout(function(){ t.hidden=true; },3500); } });

  /* ---------- importação das artes (uma vez, no computador) ---------- */
  async function importArts(files,setStatus){
    var map=await (await fetch('artmap.json',{cache:'no-store'})).json(); var by={};
    files.forEach(function(f){ var rel=(f.webkitRelativePath||f.name).split('/').slice(1).join('/')||f.name; var hit=map[rel]||map[f.name]; if(hit) (by[hit[0]]=by[hit[0]]||[]).push({pos:hit[1],file:f}); });
    var ids=Object.keys(by), total=ids.reduce(function(s,i){ return s+by[i].length; },0), n=0;
    if(!started) await start();
    for(var i=0;i<ids.length;i++){
      var id=ids[i], list=by[id].sort(function(a,b){ return a.pos-b.pos; }), art=[];
      if(state[id]&&state[id].art&&state[id].art.length){ n+=list.length; continue; }
      for(var k=0;k<list.length;k++){ setStatus('Enviando '+(++n)+' de '+total+'…'); art.push((await assets.upload(list[k].file)).id); }
      state[id]=Object.assign({},state[id],{art:art}); dirty[id]=1; await flush();
    }
    emit(); return {itens:ids.length,arquivos:total,ignorados:files.length-total};
  }
  if(location.hash==='#importar'){ document.addEventListener('DOMContentLoaded',function(){
    var box=document.createElement('div'); box.style.cssText='position:fixed;inset:0;z-index:9000;background:var(--bg,#F8F3FB);padding:24px;overflow:auto;font-family:var(--font-body,system-ui);color:var(--ink,#381B49)';
    box.innerHTML='<h2 style="font:800 22px var(--font-display,system-ui)">Importar artes</h2><p style="line-height:1.5">Escolha a pasta <b>Instagram</b> do seu computador (a que tem as pastas por data). As artes são enviadas ao seu armazenamento privado e ligadas aos posts e stories certos. Nada é apagado e artes já existentes são mantidas.</p>'+
      '<p><input id="imp-in" type="file" webkitdirectory multiple></p><p id="imp-st" style="font-weight:700"></p><p><a href="./">Voltar ao app</a></p>';
    document.body.appendChild(box);
    box.querySelector('#imp-in').addEventListener('change',async function(e){ var fs=[].slice.call(e.target.files).filter(function(f){ return /\.(png|jpe?g|webp)$/i.test(f.name); }); var st=box.querySelector('#imp-st');
      try{ var r=await importArts(fs,function(t){ st.textContent=t; }); st.textContent='Pronto: '+r.arquivos+' artes ligadas a '+r.itens+' itens'+(r.ignorados?' ('+r.ignorados+' arquivos sem correspondência foram ignorados)':'')+'.'; }catch(x){ st.textContent='Não deu certo: '+(x&&x.message||x); } });
  }); }
})();
