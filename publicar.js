/* Botão "Agendar": publica sozinho no Instagram e no Facebook na hora marcada, e o Reels também no YouTube Shorts.
   O app grava a peça na tabela ig_agendamentos do Supabase (arte, legenda, hora) e a função ig-publicar,
   que roda a cada minuto, publica quando a hora chega. Só a dona agenda (regra no banco).
   Usado pelo index.html: bellePublicar.bloco(it) e resumo(it) no detalhe do item. Fala com o app por window.belleApp. */
(function(){
  'use strict';
  var S={rows:null, carregando:false, erro:null, busy:{}, abertos:{}, yt:null};
  var FN_URL=((window.BELLE_CONFIG&&BELLE_CONFIG.SUPABASE_URL)||'')+'/functions/v1/ig-publicar';
  var YT_URL=((window.BELLE_CONFIG&&BELLE_CONFIG.SUPABASE_URL)||'')+'/functions/v1/yt-conectar';
  var REDE={instagram:'Instagram',facebook:'Facebook',youtube:'YouTube Shorts'};
  var TIPO={foto:'Post de imagem',carrossel:'Carrossel',reels:'Reels',story:'Story'};
  function A(){ return window.belleApp; }
  function sb(){ return window.belleSb&&window.belleSb.client(); }
  function dona(){ return window.belleRole==='dona'; }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function pad(n){ return (n<10?'0':'')+n; }
  function quandoTxt(iso){ var d=new Date(iso); return pad(d.getDate())+'/'+pad(d.getMonth()+1)+' às '+pad(d.getHours())+':'+pad(d.getMinutes()); }
  function redraw(){ var a=A(); if(a&&a.rerender) a.rerender(); }
  function isVid(id){ return /\.(mp4|webm|mov|m4v|qt)$/i.test(String(id||'')); }

  async function carregar(){
    if(S.carregando||!sb()||!dona()) return; S.carregando=true;
    try{
      await window.belleSb.ensureSession();
      var desde=new Date(Date.now()-40*864e5).toISOString();
      var r=await sb().from('ig_agendamentos').select('*').or('quando.gte."'+desde+'",status.in.(pendente,processando,erro)').order('quando').order('ordem').limit(1000);
      if(r.error) throw r.error;
      S.rows=r.data||[]; S.erro=null; marcarPublicados();
    }catch(e){
      S.erro=/relation|does not exist|schema cache/i.test(e.message||'')?'falta criar a tabela':(e.message||String(e));
      if(!S.rows) S.rows=[];
    }finally{ S.carregando=false; redraw(); }
  }
  /* ---- YouTube Shorts ---- */
  async function ytChamar(acao){
    var s=await window.belleSb.ensureSession(); if(!s||!s.access_token) s=(await sb().auth.getSession()).data.session;
    var r=await fetch(YT_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+s.access_token},body:JSON.stringify({acao:acao})});
    var j=await r.json().catch(function(){ return {}; }); if(!r.ok) throw new Error(j.erro||'erro '+r.status); return j;
  }
  async function ytStatus(){
    if(S.yt) return; S.yt={carregando:true};
    try{ S.yt=await ytChamar('status'); }catch(e){ S.yt={erro:e.message||String(e)}; }
    redraw();
  }
  /* Título: a 1ª opção do gancho da planilha ("1. ... 2. ..." vira só a primeira). */
  function ytTitulo(it){
    var t=String(it.gancho||it.tema||'').replace(/\s+/g,' ').trim(), m=t.match(/^1\.\s*(.+?)(?:\s+2\.\s.*)?$/); if(m) t=m[1];
    return t.replace(/[<>]/g,'').slice(0,100).trim();
  }
  /* Descrição: a legenda sem o que só vale no Instagram (link da bio, "comente PALAVRA", hashtags) + link do teste com UTM. */
  function ytDescricao(it){
    var ps=String(it.legenda||'').replace(/[<>]/g,'').split(/\n\s*\n/).filter(function(p){
      return p.trim()&&!/link (d|n)a bio/i.test(p)&&!/comente [A-ZÀ-Ú]{4,}/.test(p)&&!/^\s*(#[^\s#]+\s*)+$/.test(p); });
    var slug=String(it.tema||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').slice(0,40).replace(/^_+|_+$/g,'');
    ps.push('Teste o Belle Software grátis por 14 dias: https://app.bellesoftware.com.br/teste.html/?utm_source=youtube&utm_medium=shorts&utm_campaign=reels_'+(slug||it.date));
    return ps.map(function(p){ return p.trim(); }).join('\n\n');
  }
  var YT_HORA='19:00'; /* horário do Short pedido pela Kaká */
  function ytCampos(it,sozinho){
    if(!S.yt){ ytStatus(); return '<p class="hint">Conferindo o YouTube…</p>'; }
    if(S.yt.carregando) return '<p class="hint">Conferindo o YouTube…</p>';
    if(S.yt.erro) return '<p class="hint">Não consegui conferir o YouTube: '+esc(S.yt.erro)+'</p>';
    if(!S.yt.chaves||!S.yt.tabela) return '<p class="hint">YouTube Shorts: ainda falta ligar o acesso do Google.</p>';
    if(!S.yt.conectado) return '<div class="row" style="margin:8px 0"><button class="btn" data-pub="ytcon">Conectar o canal do YouTube</button></div><p class="hint">Conecte uma vez e todo Reels agendado aqui vai também para o YouTube Shorts.</p>';
    return (sozinho?'':'<label style="display:flex;gap:6px;align-items:center;margin-top:10px"><input type="checkbox" id="pub-yt" checked> YouTube Shorts (canal '+esc(S.yt.canal||'Belle Software')+')</label>')
      +'<div class="hgrid" style="margin-top:8px"><label class="f" for="pub-yt-hora">Horário no YouTube<input class="in" id="pub-yt-hora" type="time" value="'+YT_HORA+'"></label></div>'
      +'<label class="f" for="pub-yt-tit">Título no YouTube<input class="in" id="pub-yt-tit" maxlength="100" value="'+esc(ytTitulo(it))+'"></label>'
      +'<label class="f" for="pub-yt-desc">Descrição no YouTube<textarea class="in" id="pub-yt-desc" rows="5">'+esc(ytDescricao(it))+'</textarea></label>';
  }
  /* Linha do Short a partir dos campos da tela. Devolve null (com aviso) se faltar algo. */
  function ytLinha(it,dia,midia){
    var v=function(id){ var e=document.getElementById(id); return e?e.value.trim():''; }, q=new Date(dia+'T'+v('pub-yt-hora')+':00');
    if(isNaN(q)){ A().toast('Escolha o horário do YouTube'); return null; }
    if(!v('pub-yt-tit')){ A().toast('Escreva o título do YouTube'); return null; }
    return {item_id:it.id, rede:'youtube', tipo:'reels', midias:midia, titulo:v('pub-yt-tit').replace(/[<>]/g,''), legenda:v('pub-yt-desc').replace(/[<>]/g,''), quando:q.toISOString(), grupo:null, ordem:0};
  }
  async function ytSozinho(it){
    var a=A(), dia=(document.getElementById('pub-data')||{}).value||it.date, l=ytLinha(it,dia,[{path:plano(it).video,video:true}]); if(!l) return;
    if(new Date(l.quando)<Date.now()-60e3&&!confirm('Esse horário já passou. Publicar no YouTube agora?')) return;
    S.busy[it.id]='Agendando…'; redraw();
    try{ await window.belleSb.ensureSession(); var r=await sb().from('ig_agendamentos').insert([l]); if(r.error) throw r.error;
      a.toast('YouTube agendado para '+quandoTxt(l.quando)); if(new Date(l.quando)<=Date.now()+60e3) chamarServidor(); }
    catch(e){ a.toast('Não consegui agendar: '+(e.message||e)); }
    finally{ delete S.busy[it.id]; await carregar(); }
  }
  /* Volta da tela de permissão do Google. */
  (function(){
    var q=new URLSearchParams(location.search), r=q.get('youtube'); if(!r) return;
    q.delete('youtube'); var resto=q.toString(); history.replaceState(null,'',location.pathname+(resto?'?'+resto:'')+location.hash);
    var n=0, t=setInterval(function(){ if(++n>40) clearInterval(t); if(!A()) return; clearInterval(t);
      A().toast(r==='ok'?'Canal do YouTube conectado':'YouTube não conectou: '+r); },500);
  })();

  function doItem(id){ return (S.rows||[]).filter(function(r){ return r.item_id===id&&r.status!=='cancelado'; }); }

  /* Quando tudo do item saiu, o item vira Publicado no app (e na planilha, pela fila do app). */
  function marcarPublicados(){
    var a=A(); if(!a) return; var por={};
    (S.rows||[]).forEach(function(r){ if(r.status==='cancelado') return; (por[r.item_id]=por[r.item_id]||[]).push(r); });
    Object.keys(por).forEach(function(id){
      var L=por[id]; if(!L.every(function(r){ return r.status==='publicado'; })) return;
      var it=a.itemById(id); if(!it||a.statusOf(it)==='Publicado') return;
      var m=a.M(id); a.saveItem(id,{status:'Publicado',manual:null,antes:m.antes||null},true);
    });
  }

  /* O que dá para publicar neste item, e por que não. */
  function plano(it){
    var a=A(), arts=a.artIds(it), m=a.M(it.id);
    if(it.kind==='destaque') return {nao:'Destaque não é publicado pela API da Meta.'};
    if(it.kind==='story'){
      var st=a.stickersOf(it.sticker).filter(function(s){ return s!=='Compartilhar'&&s!=='Resposta direta (DM)'; });
      if(st.length) return {curto:'Tem '+st.join(', ').toLowerCase()+': postar à mão', nao:'Este story tem '+st.join(', ').toLowerCase()+'. A API da Meta não coloca figurinhas, então ele continua sendo postado à mão.'};
      if(it.share&&!arts.length) return {nao:'Story de compartilhar post não tem arte própria: compartilhe pelo app do Instagram.'};
    }
    if(!arts.length) return {nao:m.semArte?'Item marcado como repost (sem arte).':'Falta a arte. Coloque na pasta e use Atualizar artes.'};
    if(arts.some(function(x){ return /\.webm$/i.test(x); })) return {nao:'Vídeo .webm não é aceito pela Meta. Exporte em .mp4.'};
    if(it.kind==='story') return {tipo:'story'};
    var nv=arts.filter(isVid).length;
    /* A pasta do Reels traz o vídeo e a capa: publica o vídeo e usa a imagem como capa. */
    if(nv===1&&(arts.length===1||/reel/i.test(it.formato||''))) return {tipo:'reels', video:arts.filter(isVid)[0], capa:arts.filter(function(x){ return !isVid(x); })[0]||null};
    if(arts.length>1) return {tipo:'carrossel', aviso:arts.length>20?'Só as 20 primeiras artes entram no carrossel.':''};
    if(/reel/i.test(it.formato||'')) return {nao:'O formato é Reels, mas a arte é imagem. Coloque o vídeo (.mp4) na pasta.'};
    return {tipo:'foto'};
  }
  /* Stories da mesma sequência (o sibsOf do app traz todos os stories do dia). */
  function daSeq(it){ return A().sibsOf(it).filter(function(x){ return (x.seq||'')===(it.seq||''); }); }
  function redesPadrao(it){
    var txt=(it.kind==='feed'?(it.redes||[]).join(' '):(it.onde||''));
    var ig=/insta/i.test(txt), fb=/face/i.test(txt);
    if(!ig&&!fb){ ig=true; fb=true; }
    return {instagram:ig, facebook:fb};
  }

  function linhaHTML(r){
    var cor={pendente:'var(--s-agend)',processando:'var(--s-agend)',publicado:'var(--s-pub)',erro:'#c0392b'}[r.status]||'var(--muted)';
    var txt=r.status==='pendente'?'agendado para '+quandoTxt(r.quando)
      :r.status==='processando'?'a Meta está processando o vídeo'
      :r.status==='publicado'?'publicado em '+quandoTxt(r.publicado_em||r.quando)
      :'não saiu';
    return '<div class="ur" style="margin-bottom:8px"><i class="dot" style="background:'+cor+'"></i><span class="tx">'+REDE[r.rede]+' · '+esc(TIPO[r.tipo]||r.tipo)+(r.grupo?' '+(r.ordem/10+1|0):'')
      +'<small>'+esc(txt)+(r.status==='erro'&&r.erro?'<br>'+esc(r.erro):'')+'</small></span>'
      +(r.status==='publicado'&&r.link?'<a class="go" href="'+esc(r.link)+'" target="_blank" rel="noopener">Ver</a>':'')
      +(r.status==='erro'?'<button class="go" data-pub="retry" data-id="'+esc(r.id)+'">Tentar de novo</button>':'')
      +'</div>';
  }

  function bloco(it){
    if(!dona()||!sb()) return '';
    if(S.rows===null){ carregar(); return '<p class="hint">Carregando…</p>'; }
    if(S.erro==='falta criar a tabela') return '<p class="hint">Ainda falta ligar o servidor de publicação no Supabase (tabela ig_agendamentos).</p>';
    var a=A(), L=doItem(it.id), h='';
    if(S.erro) h+='<p class="hint">Não consegui ler os agendamentos: '+esc(S.erro)+'</p>';
    if(L.length){
      L.forEach(function(r){ h+=linhaHTML(r); });
      var pend=L.some(function(r){ return r.status==='pendente'; });
      h+='<div class="row">'+(pend?'<button class="btn" data-pub="now" data-id="'+esc(it.id)+'">Publicar agora</button><button class="btn danger" data-pub="cancel" data-id="'+esc(it.id)+'">Cancelar agendamento</button>':'')
        +'<button class="btn" data-pub="reload">Atualizar</button></div>';
      var pl=plano(it);
      if(pl.tipo==='reels'&&!L.some(function(r){ return r.rede==='youtube'; })){
        var yc=ytCampos(it,true);
        h+='<h4 style="margin-top:14px">YouTube Shorts</h4>'+yc;
        if(/pub-yt-tit/.test(yc)) h+='<div class="row" style="margin-top:10px"><button class="btn primary" data-pub="ytgo" data-id="'+esc(it.id)+'"'+(S.busy[it.id]?' disabled':'')+'>'+(S.busy[it.id]?esc(S.busy[it.id]):'Agendar no YouTube')+'</button></div>';
      }
      if(pend) h+='<p class="hint">A Agenda publica sozinha na hora marcada (até 1 minuto depois). Não aparece no Planner do Business Suite.</p>';
      return h;
    }
    var p=plano(it);
    if(p.nao) return h+'<p class="txt sm">'+esc(p.nao)+'</p>';
    var m=a.M(it.id), rd=redesPadrao(it), jaMeta=p.tipo==='reels'&&/^(Agendado|Publicado)$/.test(a.statusOf(it));
    if(jaMeta) rd={instagram:false,facebook:false}; /* já agendado por fora: não duplicar na Meta */
    var hora=m.hora||a.suggestHora(it)||'19:00';
    var seq=it.kind==='story'?daSeq(it).filter(function(x){ return !plano(x).nao&&!doItem(x.id).length; }):[];
    h+='<p class="txt sm" style="margin-bottom:8px">'+esc(TIPO[p.tipo])+(p.tipo==='carrossel'?' com '+Math.min(20,a.artIds(it).length)+' artes':'')+'</p>'
      +(p.capa?'<p class="hint">A imagem da pasta vai como capa no Instagram.</p>':'')
      +(jaMeta?'<p class="hint">Este Reels já está como '+esc(a.statusOf(it))+'. Instagram e Facebook ficam desmarcados para não publicar duas vezes.</p>':'')
      +(p.aviso?'<p class="hint">'+esc(p.aviso)+'</p>':'')
      +'<div class="row" style="gap:16px;margin-bottom:8px">'
      +'<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="pub-ig"'+(rd.instagram?' checked':'')+'> Instagram</label>'
      +'<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="pub-fb"'+(rd.facebook?' checked':'')+'> Facebook</label></div>'
      +'<div class="hgrid"><label class="f" for="pub-data">Dia<input class="in" id="pub-data" type="date" value="'+esc(it.date)+'"></label>'
      +'<label class="f" for="pub-hora">Horário<input class="in" id="pub-hora" type="time" value="'+esc(hora)+'"></label></div>';
    if(it.kind==='feed') h+='<label class="f" for="pub-leg">Legenda que vai no post<textarea class="in" id="pub-leg" rows="6">'+esc(it.legenda||'')+'</textarea></label>'
      +(it.legenda?'':'<p class="hint">A planilha não tem legenda para este post. Escreva aqui ou o post sai sem legenda.</p>');
    if(p.tipo==='reels') h+=ytCampos(it,false);
    if(seq.length>1) h+='<label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="pub-seq" checked> Agendar a sequência toda ('+seq.length+' stories, na ordem)</label>';
    h+='<div class="row" style="margin-top:10px"><button class="btn primary" data-pub="go" data-id="'+esc(it.id)+'"'+(S.busy[it.id]?' disabled':'')+'>'+(S.busy[it.id]?esc(S.busy[it.id]):(p.tipo==='reels'&&S.yt&&S.yt.conectado?'Agendar Reels e Short':'Agendar na Meta'))+'</button></div>'
      +'<p class="hint">A arte e a legenda saem exatamente como estão aqui. Figurinhas de link, enquete e perguntas não entram.</p>';
    return h;
  }

  /* Resumo da linha fechada: texto, ou [texto, cor]. */
  function resumo(it){
    if(S.rows===null) return 'Carregando…';
    if(S.erro) return ['Não consegui ler os agendamentos','warm'];
    var L=doItem(it.id), nomes=function(X){ return X.map(function(r){ return REDE[r.rede]; }).filter(function(n,i,a){ return a.indexOf(n)===i; }).join(', '); };
    var de=function(s){ return L.filter(function(r){ return r.status===s; }); }, er=de('erro'), pe=de('pendente');
    if(er.length) return ['Não saiu: '+nomes(er),'hot'];
    if(de('processando').length) return 'Publicando agora';
    if(pe.length) return 'Agendado para '+quandoTxt(pe[0].quando)+' · '+nomes(pe);
    if(L.length) return 'Publicado · '+nomes(L);
    var p=plano(it); if(p.nao) return p.curto||p.nao;
    var st=A().statusOf(it); if(/^(Agendado|Publicado)$/.test(st)) return 'Já está como '+st;
    var rd=redesPadrao(it), h=A().M(it.id).hora;
    return [rd.instagram&&'Instagram',rd.facebook&&'Facebook'].filter(Boolean).join(' e ')+(h?', às '+h:', falta o horário');
  }

  /* Instagram só aceita JPEG em imagem: converte PNG e afins no navegador e guarda em artes/meta/. */
  async function midiaPronta(id){
    if(isVid(id)||/\.jpe?g$/i.test(id)) return {path:id, video:isVid(id)};
    var b=await (await fetch('/_blob/'+id)).blob();
    var bmp=await createImageBitmap(b), c=document.createElement('canvas'); c.width=bmp.width; c.height=bmp.height;
    var g=c.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,c.width,c.height); g.drawImage(bmp,0,0);
    var jpg=await new Promise(function(res){ c.toBlob(res,'image/jpeg',0.92); });
    var path='meta/'+id.replace(/\.[^.]+$/,'')+'.jpg';
    var r=await sb().storage.from('artes').upload(path,jpg,{contentType:'image/jpeg',upsert:true}); if(r.error) throw r.error;
    return {path:path, video:false};
  }
  function chamarServidor(){ fetch(FN_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"origem":"app"}'}).then(function(){ setTimeout(carregar,1500); }).catch(function(){}); }

  async function agendar(it){
    var a=A(), $=function(id){ return document.getElementById(id); };
    var redes=[]; if($('pub-ig')&&$('pub-ig').checked) redes.push('instagram'); if($('pub-fb')&&$('pub-fb').checked) redes.push('facebook');
    var comYt=!!($('pub-yt')&&$('pub-yt').checked);
    if(!redes.length&&!comYt){ a.toast('Marque pelo menos uma rede'); return; }
    if(!redes.length){ ytSozinho(it); return; }
    var dia=($('pub-data')||{}).value||it.date, hora=($('pub-hora')||{}).value;
    if(!hora){ a.toast('Escolha o horário'); return; }
    var quando=new Date(dia+'T'+hora+':00');
    if(isNaN(quando)){ a.toast('Data ou horário inválido'); return; }
    if(quando<Date.now()-60e3&&!confirm('Esse horário já passou. Publicar agora?')) return;
    var itens=[it];
    if(it.kind==='story'&&$('pub-seq')&&$('pub-seq').checked) itens=daSeq(it).filter(function(x){ return !plano(x).nao&&!doItem(x.id).length; });
    var legenda=it.kind==='feed'?(($('pub-leg')||{}).value||''):null;
    /* lê os campos do YouTube antes do redraw, que recria a tela */
    var yt=comYt?ytLinha(it,dia,null):null; if(comYt&&!yt) return;
    S.busy[it.id]='Preparando as artes…'; redraw();
    try{
      await window.belleSb.ensureSession();
      var rows=[], grupo=itens.length>1||it.kind==='story'?'seq:'+dia+':'+(it.seq||it.id):null;
      for(var i=0;i<itens.length;i++){
        var x=itens[i], p=plano(x), arts=p.tipo==='reels'?[p.video,p.capa].filter(Boolean):a.artIds(x), md=[];
        for(var k=0;k<arts.length&&k<20;k++) md.push(await midiaPronta(arts[k]));
        var grupos=p.tipo==='story'?md.map(function(m){ return [m]; }):[md];
        grupos.forEach(function(g,j){ redes.forEach(function(rede){
          rows.push({item_id:x.id, rede:rede, tipo:p.tipo, midias:g, legenda:legenda, quando:quando.toISOString(), grupo:grupo, ordem:i*10+j});
        }); });
        if(yt&&x===it&&p.tipo==='reels'){ yt.midias=[md[0]]; rows.push(yt); }
      }
      S.busy[it.id]='Agendando…'; redraw();
      var r=await sb().from('ig_agendamentos').insert(rows); if(r.error) throw r.error;
      for(var n=0;n<itens.length;n++){ await a.saveItem(itens[n].id,{hora:hora},true); await a.doSched(itens[n],null); }
      a.toast(quando<=Date.now()?'Publicando agora…':'Agendado para '+quandoTxt(quando.toISOString()));
      if(quando<=Date.now()+60e3) chamarServidor();
    }catch(e){ a.toast('Não consegui agendar: '+(e.message||e)); }
    finally{ delete S.busy[it.id]; await carregar(); }
  }

  document.addEventListener('click',async function(e){
    var el=e.target.closest&&e.target.closest('[data-pub]'); if(!el) return;
    var a=A(); if(!a) return; var act=el.dataset.pub, it=el.dataset.id&&a.itemById(el.dataset.id);
    if(act==='reload'){ carregar(); return; }
    if(act==='ytgo'&&it){ ytSozinho(it); return; }
    if(act==='ytcon'){ try{ location.href=(await ytChamar('iniciar')).url; }catch(e2){ a.toast('Não consegui abrir o Google: '+(e2.message||e2)); } return; }
    if(act==='go'&&it){ agendar(it); return; }
    if(act==='retry'){ var r=await sb().from('ig_agendamentos').update({status:'pendente',tentativas:0,erro:null,etapa:{},bloqueado_ate:null,quando:new Date().toISOString()}).eq('id',el.dataset.id);
      if(r.error) a.toast('Não consegui: '+r.error.message); else { a.toast('Tentando de novo…'); chamarServidor(); } carregar(); return; }
    if(!it) return;
    /* Story de sequência: agir no item mexe na sequência toda (mesmo grupo). */
    var meus=doItem(it.id), gr=meus.map(function(r){ return r.grupo; }).filter(Boolean);
    var alvo=(S.rows||[]).filter(function(r){ return r.status==='pendente'&&(r.item_id===it.id||(gr.length&&gr.indexOf(r.grupo)>=0)); });
    var ids=alvo.map(function(r){ return r.id; });
    if(!ids.length) return;
    if(act==='now'){ var r2=await sb().from('ig_agendamentos').update({quando:new Date().toISOString()}).in('id',ids);
      if(r2.error) a.toast('Não consegui: '+r2.error.message); else { a.toast('Publicando agora…'); chamarServidor(); } carregar(); return; }
    if(act==='cancel'){ var r3=await sb().from('ig_agendamentos').update({status:'cancelado'}).in('id',ids).eq('status','pendente');
      if(r3.error){ a.toast('Não consegui cancelar: '+r3.error.message); return; }
      var its={}; alvo.forEach(function(r){ its[r.item_id]=1; });
      for(var id in its){ var x=a.itemById(id); if(x) await a.doUnsched(x); }
      a.toast('Agendamento cancelado'); carregar(); return; }
  });
  setInterval(function(){ if(S.rows&&!document.hidden&&(S.rows||[]).some(function(r){ return r.status==='pendente'||r.status==='processando'; })) carregar(); },60000);

  window.bellePublicar={bloco:bloco, resumo:resumo, recarregar:carregar};
})();
