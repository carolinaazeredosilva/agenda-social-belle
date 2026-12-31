/* Botão "Agendar": publica sozinho no Instagram e no Facebook na hora marcada, e o Reels também no YouTube Shorts.
   O app grava a peça na tabela ig_agendamentos do Supabase (arte, legenda, hora) e a função ig-publicar,
   que roda a cada minuto, publica quando a hora chega. Só a dona agenda (regra no banco).
   Usado pelo index.html: bellePublicar.bloco(it) e resumo(it) no detalhe do item, dia(d,itens) na lista do dia (posts e stories em blocos separados),
   auditoria() na tela Agendamentos, pendencias() no menu e na Visão geral. Fala com o app por window.belleApp. */
(function(){
  'use strict';
  var S={rows:null, carregando:false, erro:null, busy:{}, abertos:{}, yt:null, aud:null, audBusy:false, sigs:{}};
  var FN_URL=((window.BELLE_CONFIG&&BELLE_CONFIG.SUPABASE_URL)||'')+'/functions/v1/ig-publicar';
  var YT_URL=((window.BELLE_CONFIG&&BELLE_CONFIG.SUPABASE_URL)||'')+'/functions/v1/yt-conectar';
  var REDE={instagram:'Instagram',facebook:'Facebook',youtube:'YouTube Shorts'};
  var TIPO={foto:'Post de imagem',carrossel:'Carrossel',reels:'Reels',story:'Story'};
  /* Perfil aberto. O id do item diz de quem é a peça (gf_... e gs_... são do Gestão): cada perfil só vê e só agenda o que é dele.
     O servidor faz a mesma conta (perfilDe em supabase/functions/_shared/meta.ts) para escolher o Instagram. */
  var CF=window.BELLE_CONFIG||{}, GE=CF.PERFIL==='gestao', CONTA=CF.CONTA||'@bellesoftware';
  function meu(id){ return /^g[fs]_/.test(id||'')===GE; }
  function meuNoAr(L){ return L.filter(function(m){ return (m.id.indexOf('gestao:')===0)===GE; }).map(function(m){ return Object.assign({},m,{id:m.id.replace(/^gestao:/,'')}); }); }
  /* Gestão: o botão só abre depois que o servidor confirma que publica no Instagram dele. Servidor antigo não responde e fica travado. */
  var conta={ok:!GE};
  function contaAviso(){
    if(conta.ok) return '';
    if(conta.erro) return '<p class="hint">Agendamento travado: '+esc(conta.erro)+'</p><div class="row"><button class="btn" data-pub="conta">Conferir de novo</button></div>';
    if(!conta.lendo){ conta.lendo=true;
      fetch(FN_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"acao":"perfis"}'}).then(function(r){ return r.json(); })
        .then(function(j){ if(j.perfis&&j.perfis.gestao===true) conta={ok:true}; else conta={erro:j.perfis?'a chave da Meta não alcança o '+CONTA+'.':'o servidor ainda não está pronto para o '+CONTA+'.'}; })
        .catch(function(){ conta={erro:'não consegui falar com o servidor.'}; }).then(redraw); }
    return '<p class="hint">Conferindo o acesso ao '+esc(CONTA)+'…</p>';
  }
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
      S.rows=(r.data||[]).filter(function(x){ return meu(x.item_id); }); S.erro=null; marcarPublicados();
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
    if(GE) return ''; /* o canal ligado é o do Belle */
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
  /* Linha do Short com o título, a descrição e o horário padrão (usada no botão do dia). */
  function ytLinhaPadrao(it,midia){
    return {item_id:it.id, rede:'youtube', tipo:'reels', midias:midia, titulo:ytTitulo(it), legenda:ytDescricao(it), quando:new Date(it.date+'T'+YT_HORA+':00').toISOString(), grupo:null, ordem:0};
  }
  async function ytSozinho(it){
    var a=A(), dia=(document.getElementById('pub-data')||{}).value||it.date, l; if(S.busy[it.id]) return; l=ytLinha(it,dia,[{path:plano(it).video,video:true}]); if(!l) return;
    if(new Date(l.quando)<Date.now()-60e3&&!confirm('Esse horário já passou. Publicar no YouTube agora?')) return;
    S.busy[it.id]='Agendando…'; redraw();
    try{ await window.belleSb.ensureSession(); if(!await inserir([l])) return;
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

  /* ---- trava contra duplicata ---- */
  /* Reconhece a mesma imagem: miniatura 24x24 em cinza. A mesma conta existe em supabase/functions/_shared/imagem.ts. */
  function assinar(c){
    var N=24, w=c.width, h=c.height, px=c.getContext('2d').getImageData(0,0,w,h).data, soma=new Float64Array(N*N), conta=new Uint32Array(N*N), s='';
    for(var y=0;y<h;y++){ var cy=Math.floor(y*N/h)*N; for(var x=0;x<w;x++){ var k=cy+Math.floor(x*N/w), i=(y*w+x)*4; soma[k]+=px[i]*0.299+px[i+1]*0.587+px[i+2]*0.114; conta[k]++; } }
    for(var q=0;q<N*N;q++) s+=String.fromCharCode(conta[q]?Math.round(soma[q]/conta[q]):0);
    return Math.round(w/h*100)+':'+btoa(s);
  }
  function mesmaImagem(a,b){
    if(!a||!b||a==='x'||b==='x') return false;
    var pa=a.split(':'), pb=b.split(':'); if(Math.abs(pa[0]-pb[0])>3) return false;
    var x=atob(pa[1]), y=atob(pb[1]), t=0; if(x.length!==y.length) return false;
    for(var i=0;i<x.length;i++){ var d=Math.abs(x.charCodeAt(i)-y.charCodeAt(i)); if(d>10) return false; t+=d; }
    return t/x.length<3;
  }
  function normal(s){ return String(s||'').normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase(); }
  function mesmaLegenda(a,b){ a=normal(a); return a.length>=15&&a===normal(b); }
  function linhasTxt(L){ return L.filter(function(x,i){ return L.indexOf(x)===i; }).slice(0,6).join('\n'); }
  /* Procura o mesmo conteúdo em outro item da Agenda e no que já está no ar ou programado na Meta.
     Marca r.repetido em cada linha repetida e devolve os avisos. */
  function acharRepetidos(rows,atuais,noAr){
    var avisos=[];
    rows.forEach(function(r){
      var jan=(r.tipo==='story'?2:30)*864e5, q=Date.parse(r.quando), m=r.midias[0]||{};
      var perto=function(iso){ return Math.abs(Date.parse(iso)-q)<jan; };
      atuais.forEach(function(o){
        if(o.rede!==r.rede||o.item_id===r.item_id||!/^(pendente|processando|publicado)$/.test(o.status)||!perto(o.publicado_em||o.quando)) return;
        var om=(o.midias||[])[0]||{};
        if(om.path!==m.path&&!mesmaLegenda(o.legenda,r.legenda)&&!mesmaImagem(om.sig,m.sig)) return;
        r.repetido=true; avisos.push(REDE[r.rede]+': '+nomeItem(o.item_id)+(o.status==='publicado'?', publicado em ':', agendado para ')+quandoTxt(o.publicado_em||o.quando));
      });
      noAr.forEach(function(o){
        if(o.rede!==r.rede||(o.tipo==='story')!==(r.tipo==='story')||!perto(o.quando)) return;
        if(!mesmaLegenda(o.legenda,r.legenda)&&!mesmaImagem(o.sig,m.sig)) return;
        r.repetido=true; avisos.push(REDE[r.rede]+(o.tipo==='programado'?': já programado no Business Suite para ':': já está no ar desde ')+quandoTxt(o.quando));
      });
    });
    return avisos;
  }
  /* Único caminho para gravar agendamentos. Lê a tabela na hora (pode ter mudado em outra aba), barra item repetido
     e pergunta quando o conteúdo é igual a outro. A trava final é o índice único do banco. Devolve false se não gravou. */
  async function inserir(rows){
    if(!rows.every(function(r){ return meu(r.item_id)&&!(GE&&r.rede==='youtube'); })) throw new Error('esta peça é de outro perfil');
    if(!conta.ok) throw new Error('o acesso ao '+CONTA+' ainda não foi confirmado');
    if(GE&&rows.some(function(r){ var x=A().itemById(r.item_id); return x&&porFora(x); })) throw new Error('já está programado no Business Suite');
    if(GE&&!confirm('Vai sair no '+CONTA+' (Gestão de Estética). Se já programou no Business Suite, sai duas vezes. Agendar?')) return false;
    var ids=rows.map(function(r){ return r.item_id; }).filter(function(x,i,a){ return a.indexOf(x)===i; });
    var desde=new Date(Date.now()-35*864e5).toISOString(), campos='item_id,rede,status,quando,publicado_em,legenda,midias';
    var q=await Promise.all([
      sb().from('ig_agendamentos').select(campos).in('item_id',ids).neq('status','cancelado'),
      sb().from('ig_agendamentos').select(campos).neq('status','cancelado').gte('quando',desde).order('quando',{ascending:false}).limit(1000),
      sb().from('ig_meta_midias').select('id,rede,tipo,legenda,quando,sig').gte('quando',desde).order('quando',{ascending:false}).limit(500)]);
    q.forEach(function(r){ if(r.error) throw r.error; });
    var ja=q[0].data.filter(function(o){ return rows.some(function(r){ return r.item_id===o.item_id&&r.rede===o.rede; }); });
    if(ja.length){ alert('Nada foi agendado, porque isto já está na Agenda:\n\n'+linhasTxt(ja.map(function(o){ return nomeItem(o.item_id)+' · '+REDE[o.rede]+' · '+quandoTxt(o.publicado_em||o.quando); }))+'\n\nPara mudar, cancele o agendamento atual primeiro.'); return false; }
    var av=acharRepetidos(rows,q[1].data.filter(function(o){ return meu(o.item_id); }),meuNoAr(q[2].data));
    if(av.length&&!confirm('Este conteúdo parece repetido:\n\n'+linhasTxt(av)+'\n\nAgendar mesmo assim?')) return false;
    rows.forEach(function(r){ r.repetir=!!r.repetido; delete r.repetido; });
    var r=await sb().from('ig_agendamentos').insert(rows);
    if(r.error) throw r.error.code==='23505'?new Error('isto já está agendado'):r.error;
    return true;
  }

  /* Quando tudo do item saiu, o item vira Publicado no app (e na planilha, pela fila do app). */
  function marcarPublicados(){
    var a=A(); if(!a) return; var por={};
    (S.rows||[]).forEach(function(r){ if(r.status==='cancelado') return; (por[r.item_id]=por[r.item_id]||[]).push(r); });
    Object.keys(por).forEach(function(id){
      var L=por[id]; if(!L.every(function(r){ return r.status==='publicado'||r.status==='pulado'; })) return;
      var it=a.itemById(id); if(!it||a.statusOf(it)==='Publicado') return;
      var m=a.M(id); a.saveItem(id,{status:'Publicado',manual:null,antes:m.antes||null},true);
    });
  }

  /* O que dá para publicar neste item, e por que não. */
  function plano(it){
    var a=A(), arts=a.artIds(it), m=a.M(it.id);
    if(it.kind==='destaque') return {nao:'Destaque não é publicado pela API da Meta.'};
    var st;
    if(it.kind==='story'){
      st=a.stickersOf(it.sticker).filter(function(s){ return s!=='Compartilhar'&&s!=='Resposta direta (DM)'; });
      if(!/sem figurinha/i.test(it.sticker||'')){ if(/lembrete/i.test(it.sticker||'')) st.push('Lembrete'); if(/r[eé]gua/i.test(it.sticker||'')) st.push('Régua de emoji'); }
      /* Link clicável só existe no Business Suite: por aqui sairia sem link, ou repetido se já foi programado lá. */
      if(st.indexOf('Link')>=0) return {nao:'Este story tem link, e a Meta só aceita link pelo Business Suite. Para não sair repetido nem sem o link, a Agenda não agenda este.', curto:'Tem link: só pelo Business Suite'};
      if(it.share&&!arts.length) return {nao:'Story de compartilhar post não tem arte própria: compartilhe pelo app do Instagram.'};
    }
    if(!arts.length) return {nao:m.semArte?'Item marcado como repost (sem arte).':'Falta a arte. Coloque na pasta e use Atualizar artes.'};
    if(arts.some(function(x){ return /\.webm$/i.test(x); })) return {nao:'Vídeo .webm não é aceito pela Meta. Exporte em .mp4.'};
    if(it.kind==='story') return {tipo:'story', fig:st&&st.length?st.join(', ').toLowerCase():''};
    var nv=arts.filter(isVid).length, reel=/reel/i.test(it.formato||'');
    if(reel&&nv>1) return {nao:'Este Reels tem '+nv+' vídeos. Deixe só o vídeo final e a capa.'};
    /* A pasta do Reels traz o vídeo e a capa: publica o vídeo e usa a imagem como capa. */
    if(nv===1&&(arts.length===1||reel)) return {tipo:'reels', video:arts.filter(isVid)[0], capa:arts.filter(function(x){ return !isVid(x); })[0]||null};
    if(arts.length>1) return {tipo:'carrossel', semFb:nv>0, aviso:[arts.length>20&&'Só as 20 primeiras artes entram no carrossel.',nv>0&&'Carrossel com vídeo não sai no Facebook por aqui: vai só para o Instagram.'].filter(Boolean).join(' ')};
    if(reel) return {nao:'O formato é Reels, mas a arte é imagem. Coloque o vídeo (.mp4) na pasta.'};
    return {tipo:'foto'};
  }
  /* Stories da mesma sequência (o sibsOf do app traz todos os stories do dia). */
  function daSeq(it){ return A().sibsOf(it).filter(function(x){ return (x.seq||'')===(it.seq||''); }); }
  /* Já marcado como Agendado ou Publicado sem ter passado por aqui: foi agendado por fora (Planner), não duplicar. */
  function porFora(it){ return /^(Agendado|Publicado)$/.test(A().statusOf(it))&&!doItem(it.id).length; }
  /* Stories da sequência que podem ir junto com este. Os com figurinha só entram se for o próprio item aberto. */
  function seqLivre(it){ return daSeq(it).filter(function(x){ var p=plano(x); return x.id===it.id||(!p.nao&&!p.fig&&!doItem(x.id).length&&!porFora(x)); }); }
  function posSeq(it){ return Math.max(0,daSeq(it).findIndex(function(y){ return y.id===it.id; })); }
  function redesPadrao(it){
    var txt=(it.kind==='feed'?(it.redes||[]).join(' '):(it.onde||''));
    var ig=/insta/i.test(txt), fb=/face/i.test(txt);
    if(!ig&&!fb){ ig=true; fb=true; }
    return {instagram:ig, facebook:fb};
  }

  /* Situação de uma linha: [texto, cor da bolinha, é problema?]. */
  function situacao(r){
    var c=r.conferencia||{}, al=c.alerta, em=quandoTxt(r.publicado_em||r.quando);
    if(r.status==='erro') return ['Não saiu'+(r.erro?': '+r.erro:''),'hot',true];
    if(r.status==='pulado') return ['Não publicado de novo: já estava no ar desde '+em,'ok'];
    if(r.status==='processando') return ['A Meta está processando o vídeo','warm'];
    if(r.status==='publicado'){
      if(c.ok===false) return ['Publicado em '+em+', mas não está mais na rede','hot',true];
      var cp=(r.etapa||{}).capa_fb||{}, pub='Publicado em '+em+(c.ok?' · confirmado na rede':' · ainda sem confirmação');
      /* Pede atenção por 3 dias: a capa se troca à mão no Facebook, e a Agenda não fica sabendo. */
      if(cp.estado==='falhou') return [pub+' · sem a capa: '+cp.erro+'. Troque a capa pelo Facebook','warm',Date.now()-Date.parse(r.publicado_em||r.quando)<3*864e5];
      return [pub+(cp.estado==='pendente'?' · colocando a capa':''),c.ok?'ok':''];
    }
    if(al&&al.tipo==='no_ar') return ['Já está no ar desde '+quandoTxt(al.quando)+'. A Agenda não vai publicar de novo','warm',true];
    if(al) return ['Agendado para '+quandoTxt(r.quando)+', e também programado no Business Suite para '+quandoTxt(al.quando),'hot',true];
    if(Date.now()-Date.parse(r.quando)>15*60e3) return ['Era para ter saído em '+quandoTxt(r.quando)+' e ainda está na fila','hot',true];
    return ['Agendado para '+quandoTxt(r.quando),'warm'];
  }
  function acoes(r){
    var c=r.conferencia||{}, link=r.status==='publicado'||r.status==='pulado'?r.link:(c.alerta&&c.alerta.link), duvida=/pode ter saído/.test(r.erro||'');
    return (link?'<a class="go" href="'+esc(link)+'" target="_blank" rel="noopener">Ver</a>':'')
      +(r.status==='erro'&&!duvida?'<button class="go" data-pub="retry" data-id="'+esc(r.id)+'">Tentar de novo</button>':'')
      +(duvida?'<button class="go" data-pub="jafoi" data-id="'+esc(r.id)+'">Já saiu</button>':'')
      +(r.status==='pulado'||duvida?'<button class="go" data-pub="repub" data-id="'+esc(r.id)+'">Publicar mesmo assim</button>':'')
      +(r.status==='pendente'&&c.alerta&&c.alerta.tipo==='programado'?'<button class="go" data-pub="rowcancel" data-id="'+esc(r.id)+'">Cancelar na Agenda</button>':'');
  }
  function linhaHTML(r){
    var s=situacao(r);
    return '<div class="ur"><i class="dot '+s[1]+'"></i><span class="tx">'+REDE[r.rede]+' · '+esc(TIPO[r.tipo]||r.tipo)+(r.grupo?' '+(r.ordem/10+1|0):'')
      +'<small>'+esc(s[0])+'</small></span>'+acoes(r)+'</div>';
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
      if(!GE&&pl.tipo==='reels'&&!L.some(function(r){ return r.rede==='youtube'; })){
        var yc=ytCampos(it,true);
        h+='<h4 style="margin-top:14px">YouTube Shorts</h4>'+yc;
        if(/pub-yt-tit/.test(yc)) h+='<div class="row" style="margin-top:10px"><button class="btn primary" data-pub="ytgo" data-id="'+esc(it.id)+'"'+(S.busy[it.id]?' disabled':'')+'>'+(S.busy[it.id]?esc(S.busy[it.id]):'Agendar no YouTube')+'</button></div>';
      }
      if(pend) h+='<p class="hint">A Agenda publica sozinha na hora marcada (até 1 minuto depois). Não aparece no Planner do Business Suite.</p>';
      return h;
    }
    if(GE&&porFora(it)) return h+'<p class="txt sm">Já está programado no Business Suite. O botão fica travado aqui para não sair duas vezes.</p><p class="hint">Se tirou do Business Suite e quer agendar por aqui, mude a situação para Aprovado.</p>';
    var p=plano(it);
    if(p.nao) return h+'<p class="txt sm">'+esc(p.nao)+'</p>';
    if(!conta.ok) return h+contaAviso();
    if(GE) h+='<p class="txt sm">Sai no <b>'+esc(CONTA)+'</b></p>';
    var m=a.M(it.id), rd=redesPadrao(it), jaMeta=p.tipo==='reels'&&/^(Agendado|Publicado)$/.test(a.statusOf(it));
    if(jaMeta) rd={instagram:false,facebook:false}; /* já agendado por fora: não duplicar na Meta */
    var hora=m.hora||a.suggestHora(it)||'19:00';
    var seq=it.kind==='story'?seqLivre(it):[];
    h+='<p class="txt sm" style="margin-bottom:8px">'+esc(TIPO[p.tipo])+(p.tipo==='carrossel'?' com '+Math.min(20,a.artIds(it).length)+' artes':'')+'</p>'
      +(p.capa?'<p class="hint">A imagem da pasta vai como capa no Instagram e no Facebook.</p>':p.tipo==='reels'?'<p class="hint"><b>Sem capa.</b> Coloque a imagem da capa na pasta do Reels e use Atualizar artes. Sem ela, a capa vira o começo do vídeo.</p>':'')
      +(jaMeta?'<p class="hint">Este Reels já está como '+esc(a.statusOf(it))+'. Instagram e Facebook ficam desmarcados para não publicar duas vezes.</p>':'')
      +(p.fig?'<p class="hint">Este story tem '+esc(p.fig)+'. A Meta não deixa colocar figurinha por aqui: agendando, sai só a arte. Se quiser a figurinha, poste à mão.</p>':'')
      +(it.kind==='story'&&porFora(it)?'<p class="hint">Este story já está como '+esc(a.statusOf(it))+'. Se ele já foi programado no Business Suite, agendar aqui publica duas vezes.</p>':'')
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
    h+='<div class="row" style="margin-top:10px"><button class="btn primary" data-pub="go" data-id="'+esc(it.id)+'"'+(S.busy[it.id]?' disabled':'')+'>'+(S.busy[it.id]?esc(S.busy[it.id]):(p.tipo==='reels'&&S.yt&&S.yt.conectado?'Agendar Reels e Short':p.fig?'Agendar só a arte':'Agendar na Meta'))+'</button></div>'
      +'<p class="hint">A arte e a legenda saem exatamente como estão aqui. Enquete e outras figurinhas não entram.</p>';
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
    if(pe.some(function(r){ return situacao(r)[2]; })) return [situacao(pe.filter(function(r){ return situacao(r)[2]; })[0])[0],'hot'];
    if(pe.length) return 'Agendado para '+quandoTxt(pe[0].quando)+' · '+nomes(pe);
    if(L.some(function(r){ return r.status==='publicado'&&(r.conferencia||{}).ok===false; })) return ['Publicado, mas não está mais na rede','hot'];
    if(L.length) return 'Publicado · '+nomes(L);
    var p=plano(it); if(p.nao&&!((p.curto||GE)&&porFora(it))) return p.curto||p.nao;
    var st=A().statusOf(it); if(/^(Agendado|Publicado)$/.test(st)) return GE?'Já programado no Business Suite':'Já está como '+st;
    if(p.fig) return 'Tem '+p.fig+': postar à mão ou agendar só a arte';
    var rd=redesPadrao(it), h=A().M(it.id).hora;
    return [rd.instagram&&'Instagram',rd.facebook&&'Facebook'].filter(Boolean).join(' e ')+(h?', às '+h:', falta o horário');
  }

  /* Instagram só aceita JPEG em imagem: converte PNG e afins no navegador e guarda em artes/meta/. */
  async function abrirArte(id){
    var bmp=await createImageBitmap(await (await fetch('/_blob/'+id)).blob()), c=document.createElement('canvas'); c.width=bmp.width; c.height=bmp.height;
    var g=c.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,c.width,c.height); g.drawImage(bmp,0,0); return c;
  }
  async function midiaPronta(id){
    if(isVid(id)) return {path:id, video:true};
    var c=await abrirArte(id), sig=assinar(c);
    if(/\.jpe?g$/i.test(id)) return {path:id, video:false, sig:sig};
    var jpg=await new Promise(function(res){ c.toBlob(res,'image/jpeg',0.92); });
    var path='meta/'+id.replace(/\.[^.]+$/,'')+'.jpg';
    var r=await sb().storage.from('artes').upload(path,jpg,{contentType:'image/jpeg',upsert:true}); if(r.error) throw r.error;
    return {path:path, video:false, sig:sig};
  }
  function chamarServidor(){ fetch(FN_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"origem":"app"}'}).then(function(){ setTimeout(carregar,1500); }).catch(function(){}); }

  async function agendar(it){
    var a=A(), $=function(id){ return document.getElementById(id); };
    if(S.busy[it.id]) return;
    var redes=[]; if($('pub-ig')&&$('pub-ig').checked) redes.push('instagram'); if($('pub-fb')&&$('pub-fb').checked) redes.push('facebook');
    var comYt=!!($('pub-yt')&&$('pub-yt').checked);
    if(!redes.length&&!comYt){ a.toast('Marque pelo menos uma rede'); return; }
    if(!redes.length){ ytSozinho(it); return; }
    var dia=($('pub-data')||{}).value||it.date, hora=($('pub-hora')||{}).value;
    if(!hora){ a.toast('Escolha o horário'); return; }
    var quando=new Date(dia+'T'+hora+':00');
    if(isNaN(quando)){ a.toast('Data ou horário inválido'); return; }
    if(quando<Date.now()-60e3&&!confirm('Esse horário já passou. Publicar agora?')) return;
    if(porFora(it)&&!confirm('Este item já está como '+a.statusOf(it)+'. Se ele já foi programado no Business Suite, vai sair duas vezes. Agendar mesmo assim?')) return;
    var pi=plano(it); if(pi.nao){ a.toast(pi.curto||pi.nao); return; }
    if(pi.tipo==='reels'&&!pi.capa&&!confirm('Este Reels está sem capa. Agendar mesmo assim, com o começo do vídeo como capa?')) return;
    if(pi.semFb){ redes=redes.filter(function(r){ return r!=='facebook'; }); if(!redes.length){ a.toast('Carrossel com vídeo não sai no Facebook por aqui'); return; } }
    var itens=[it];
    if(it.kind==='story'&&$('pub-seq')&&$('pub-seq').checked) itens=seqLivre(it);
    var legenda=it.kind==='feed'?(($('pub-leg')||{}).value||''):null;
    /* lê os campos do YouTube antes do redraw, que recria a tela */
    var yt=comYt?ytLinha(it,dia,null):null; if(comYt&&!yt) return;
    S.busy[it.id]='Preparando as artes…'; redraw();
    try{
      await window.belleSb.ensureSession();
      var rows=[], grupo=itens.length>1||it.kind==='story'?(GE?'gestao:':'')+'seq:'+dia+':'+(it.seq||it.id):null;
      for(var i=0;i<itens.length;i++){
        var x=itens[i], p=plano(x), arts=p.tipo==='reels'?[p.video,p.capa].filter(Boolean):a.artIds(x), md=[];
        for(var k=0;k<arts.length&&k<20;k++) md.push(await midiaPronta(arts[k]));
        if(p.tipo==='story') md=md.slice(0,10); /* a trava do banco conta até 10 artes por story */
        var grupos=p.tipo==='story'?md.map(function(m){ return [m]; }):[md];
        grupos.forEach(function(g,j){ redes.forEach(function(rede){
          rows.push({item_id:x.id, rede:rede, tipo:p.tipo, midias:g, legenda:legenda, quando:quando.toISOString(), grupo:grupo, ordem:(p.tipo==='story'?posSeq(x):i)*10+j});
        }); });
        if(yt&&x===it&&p.tipo==='reels'){ yt.midias=[md[0]]; rows.push(yt); }
      }
      S.busy[it.id]='Agendando…'; redraw();
      if(!await inserir(rows)) return;
      for(var n=0;n<itens.length;n++){ await a.saveItem(itens[n].id,{hora:hora},true); await a.doSched(itens[n],null); }
      a.toast(quando<=Date.now()?'Publicando agora…':'Agendado para '+quandoTxt(quando.toISOString()));
      if(quando<=Date.now()+60e3) chamarServidor();
    }catch(e){ a.toast('Não consegui agendar: '+(e.message||e)); }
    finally{ delete S.busy[it.id]; await carregar(); }
  }

  /* ---- Lista do dia: agenda de uma vez os posts (feed) ou os stories do dia, cada um no seu horário ----
     São dois blocos separados, porque as redes de cada um podem ser diferentes na planilha. */
  var NOME_DIA={feed:['post','posts'],story:['story','stories']};
  function qtd(n,tipo){ return n+' '+NOME_DIA[tipo][n===1?0:1]; }
  function ehStory(tipo){ return tipo==='story'; }
  function diaLista(its,tipo){
    var a=A(), agora=Date.now();
    return its.filter(function(x){ return x.kind===tipo; }).map(function(x){
      var p=plano(x), L=doItem(x.id), st=a.statusOf(x), hora=a.M(x.id).hora||a.suggestHora(x)||'', o={it:x, p:p, hora:hora, fig:p.fig||''};
      if(L.length) o.trava=resumo(x);
      else if(porFora(x)) o.trava=GE?'Já programado no Business Suite':'Já está como '+st;
      else if(p.nao) o.trava=p.curto||p.nao;
      else if(p.tipo==='reels'&&!p.capa) o.trava='Reels sem capa: coloque a imagem da capa na pasta e use Atualizar artes';
      else if(!hora) o.trava='Falta o horário';
      else if(new Date(x.date+'T'+hora+':00')<agora) o.trava='O horário já passou: abra o item para publicar agora';
      if(Array.isArray(o.trava)) o.trava=o.trava[0];
      var semLeg=x.kind==='feed'&&!String(x.legenda||'').trim();
      o.pronto=!o.trava&&!o.fig&&!semLeg&&st==='Aprovado';
      o.nota=o.trava||[o.fig&&'Tem '+o.fig+': sai só a arte',semLeg&&'Sem legenda na planilha',p.tipo==='reels'&&'Vai com a capa',p.aviso,st!=='Aprovado'&&!o.fig&&'Situação: '+st].filter(Boolean).join(' · ');
      var m=S.dia.marc[x.id]; o.on=!o.trava&&(m===undefined?o.pronto:m);
      return o;
    });
  }
  function diaEstado(d){ if(!S.dia||S.dia.d!==d) S.dia={d:d, marc:{}, rede:{feed:{},story:{}}}; return S.dia; }
  function diaRedes(L,tipo){
    var livres=L.filter(function(o){ return !o.trava; }), r=S.dia.rede[tipo];
    var todos=function(k){ return livres.length>0&&livres.every(function(o){ return redesPadrao(o.it)[k]; }); };
    return {instagram:r.instagram===undefined?true:r.instagram, facebook:r.facebook===undefined?todos('facebook'):r.facebook, youtube:r.youtube===undefined?true:r.youtube};
  }
  /* O Short sai às 19h; se essa hora já passou, só pelo item. */
  function ytCabe(o){ return !o.trava&&o.p.tipo==='reels'&&!!(S.yt&&S.yt.conectado)&&!!ytTitulo(o.it)&&Date.parse(o.it.date+'T'+YT_HORA+':00')>Date.now(); }
  /* Para a lista do dia do app: {resumo, corpo} ou null quando não há o que mostrar. its: só posts ou só stories. */
  function dia(d,its){
    if(!dona()||!sb()||!its.length) return null;
    if(S.rows===null){ carregar(); return {resumo:'Carregando…', corpo:'<p class="hint">Carregando…</p>'}; }
    if(S.erro) return {resumo:['Não consegui ler os agendamentos','warm'], corpo:'<p class="hint">'+esc(S.erro)+'</p><div class="row"><button class="btn" data-pub="reload">Tentar de novo</button></div>'};
    if(!conta.ok) return {resumo:conta.erro?['Agendamento travado','warm']:'Conferindo…', corpo:contaAviso()};
    diaEstado(d);
    var tipo=its[0].kind, story=ehStory(tipo), L=diaLista(its,tipo), livres=L.filter(function(o){ return !o.trava; }), on=L.filter(function(o){ return o.on; }).length, busy=S.busy['dia'];
    if(!GE&&livres.some(function(o){ return o.p.tipo==='reels'; })&&!S.yt) ytStatus();
    var rd=diaRedes(L,tipo), comYt=livres.some(ytCabe);
    var ja=L.filter(function(o){ return doItem(o.it.id).length||porFora(o.it); }).length;
    var res=on?qtd(on,tipo)+(on===1?' pronto para sair sozinho':' prontos para sair sozinhos'):ja===L.length?(L.length===1?L[0].trava:'Todos já agendados'):L.length===1&&L[0].trava?L[0].trava:livres.length?'Escolha quais agendar':'Nenhum pronto para agendar';
    var h=(GE?'<p class="txt sm">Sai no <b>'+esc(CONTA)+'</b></p>':'')+L.map(function(o){
      var nome=story?(o.it.seq?o.it.seq+' ':'Story ')+(o.it.of>1?o.it.n+' de '+o.it.of:''):(TIPO[o.p.tipo]||o.it.formato||'Post');
      return '<label style="display:flex;gap:10px;align-items:flex-start;padding:8px 0'+(o.trava?';opacity:.65':'')+'"><input type="checkbox" data-pubdia="'+esc(o.it.id)+'"'+(o.on?' checked':'')+(o.trava||busy?' disabled':'')+' style="margin-top:3px">'
        +'<span style="min-width:0"><b>'+esc((o.hora?o.hora+' · ':'')+nome)+'</b><small style="display:block;color:var(--muted)">'+esc([String((story?o.it.copy:o.it.tema)||'').replace(/\s+/g,' ').slice(0,60),o.nota].filter(Boolean).join(' · '))+'</small></span></label>';
    }).join('');
    if(livres.length) h+='<div class="row" style="gap:16px;margin:8px 0">'+['instagram','facebook'].concat(comYt?['youtube']:[]).map(function(k){
        return '<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-pubrede="'+k+'" data-tipo="'+tipo+'"'+(rd[k]?' checked':'')+(busy?' disabled':'')+'> '+REDE[k]+(k==='youtube'?' (Reels, às 19h)':'')+'</label>'; }).join('')+'</div>'
      +'<div class="row"><button class="btn primary" data-pub="diago" data-tipo="'+tipo+'"'+(busy||!on?' disabled':'')+'>'+(busy?esc(busy):on?'Agendar '+qtd(on,tipo)+' na Meta':'Agendar na Meta')+'</button></div>'
      +'<p class="hint">'+(story?'Cada story sai sozinho no horário dele. Story com link fica travado: só pelo Business Suite. Enquete e outras figurinhas não entram: nesses, marque só se quiser publicar a arte sem a figurinha.':'Cada post sai sozinho no horário dele, com a legenda da planilha. O Reels vai com a capa da pasta. Para mudar a legenda ou o horário antes, abra o item.')+'</p>';
    return {resumo:res, corpo:h};
  }
  async function agendarDia(tipo){
    var a=A(); if(!S.dia||S.busy['dia']||!NOME_DIA[tipo]) return;
    var story=ehStory(tipo), L=diaLista((story?a.storiesDoDia:a.postsDoDia)(S.dia.d),tipo), sel=L.filter(function(o){ return o.on; }), rd=diaRedes(L,tipo);
    var redes=['instagram','facebook'].filter(function(k){ return rd[k]; });
    if(!sel.length){ a.toast('Marque pelo menos um '+NOME_DIA[tipo][0]); return; }
    if(!redes.length){ a.toast('Marque Instagram ou Facebook'); return; }
    if(sel.some(function(o){ return o.p.semFb; })&&redes.indexOf('instagram')<0){ a.toast('Carrossel com vídeo não sai no Facebook por aqui'); return; }
    S.busy['dia']='Preparando as artes…'; redraw();
    try{
      await window.belleSb.ensureSession();
      var rows=[];
      for(var i=0;i<sel.length;i++){
        var o=sel[i], x=o.it, quando=new Date(x.date+'T'+o.hora+':00').toISOString(), arts=o.p.tipo==='reels'?[o.p.video,o.p.capa]:a.artIds(x).slice(0,story?10:20), md=[];
        for(var k=0;k<arts.length;k++) md.push(await midiaPronta(arts[k]));
        (story?md.map(function(m){ return [m]; }):[md]).forEach(function(g,j){ redes.forEach(function(rede){
          if(rede==='facebook'&&o.p.semFb) return;
          rows.push({item_id:x.id, rede:rede, tipo:o.p.tipo, midias:g, legenda:story?null:(x.legenda||''), quando:quando,
            grupo:story?(GE?'gestao:':'')+'seq:'+x.date+':'+(x.seq||x.id):null, ordem:story?posSeq(x)*10+j:0}); }); });
        if(rd.youtube&&ytCabe(o)) rows.push(ytLinhaPadrao(x,[md[0]]));
      }
      S.busy['dia']='Agendando…'; redraw();
      if(!await inserir(rows)) return;
      for(var n=0;n<sel.length;n++){ await a.saveItem(sel[n].it.id,{hora:sel[n].hora},true); await a.doSched(sel[n].it,null); }
      sel.forEach(function(o){ delete S.dia.marc[o.it.id]; });
      a.toast(qtd(sel.length,tipo)+(sel.length===1?' agendado':' agendados')+' na Meta');
    }catch(e){ a.toast('Não consegui agendar: '+(e.message||e)); }
    finally{ delete S.busy['dia']; await carregar(); }
  }
  /* ---- Tela Agendamentos: o que está na fila, o que saiu e o que a rede mostra de verdade ---- */
  function nomeItem(id){
    var a=A(), it=a&&a.itemById(id); if(it&&it.kind==='feed') return it.tema||it.formato||'Post';
    if(it) return (it.seq||'Story')+(it.of>1?' '+it.n+' de '+it.of:'');
    var m=String(id).match(/^g?[a-z]_(\d{4})-(\d\d)-(\d\d)_(.*)$/); if(!m) return String(id);
    var t=m[4].replace(/-/g,' ').replace(/_(\d+)$/,' $1'); return (/^\d+$/.test(t)?'Post':t.charAt(0).toUpperCase()+t.slice(1))+' de '+m[3]+'/'+m[2];
  }
  /* O item saiu da planilha ou mudou de data (o id muda junto), mas o agendamento antigo continua na fila. */
  function orfao(r){
    var a=A(); if(r.status!=='pendente'||!a.temMes||a.itemById(r.item_id)) return false;
    return a.temMes(r.item_id.replace(/^g/,'').slice(2,9));
  }
  async function carregarAud(){
    if(S.audBusy||!sb()||!dona()) return; S.audBusy=true;
    try{
      await window.belleSb.ensureSession();
      var q=await Promise.all([sb().from('ig_auditoria').select('*').eq('id',1).maybeSingle(),
        sb().from('ig_meta_midias').select('*').gte('quando',new Date(Date.now()-10*864e5).toISOString()).order('quando',{ascending:false}).limit(300)]);
      q.forEach(function(r){ if(r.error) throw r.error; });
      S.aud={em:q[0].data&&q[0].data.conferido_em, erros:((q[0].data&&q[0].data.erros)||[]).filter(function(e){ return (e.indexOf('gestao:')===0)===GE; }).map(function(e){ return e.replace(/^gestao:/,''); }), noAr:meuNoAr(q[1].data||[]), lido:Date.now()};
      await conferirPorFora();
    }catch(e){ S.aud={erro:e.message||String(e), erros:[], noAr:[], lido:Date.now()}; }
    finally{ S.audBusy=false; redraw(); }
  }
  /* Itens marcados à mão como Agendado ou Publicado: a hora passou, está mesmo no Instagram? */
  async function conferirPorFora(){
    var a=A(), F=S.aud; F.fora=[]; if(!a.itensEntre||!F.em||Date.now()-Date.parse(F.em)>36e5) return;
    if(F.erros.some(function(e){ return /^Instagram/.test(e); })) return;
    var ate=Date.parse(F.em)-30*60e3, ini=new Date(Date.now()-6*864e5), d0=ini.getFullYear()+'-'+pad(ini.getMonth()+1)+'-'+pad(ini.getDate()), n=new Date(), d1=n.getFullYear()+'-'+pad(n.getMonth()+1)+'-'+pad(n.getDate());
    var st=F.noAr.filter(function(m){ return m.rede==='instagram'&&m.tipo==='story'; }), fe=F.noAr.filter(function(m){ return m.rede==='instagram'&&m.tipo==='feed'; });
    var stIni=st.reduce(function(x,m){ return Math.min(x,Date.parse(m.quando)); },Infinity);
    var its=a.itensEntre(d0,d1);
    for(var i=0;i<its.length;i++){
      var it=its[i], story=it.kind==='story'; if(!porFora(it)||it.kind==='destaque'||it.share||!redesPadrao(it).instagram) continue;
      var t=Date.parse(it.date+'T'+(a.M(it.id).hora||'23:59')+':00'); if(!(t<ate)||(story&&t<stIni)) continue;
      var art=a.artIds(it)[0], leg=normal(it.legenda).slice(0,40), perto=(story?st:fe).filter(function(m){ return Math.abs(Date.parse(m.quando)-t)<(story?1.5:7)*864e5; });
      if(leg.length>=15&&perto.some(function(m){ return normal(m.legenda).indexOf(leg)===0; })) continue;
      if(!art||isVid(art)) { if(story||leg.length<15) continue; }
      else{
        if(!S.sigs[art]){ try{ S.sigs[art]=assinar(await abrirArte(art)); }catch(e){ S.sigs[art]='x'; } }
        if(S.sigs[art]==='x'||perto.some(function(m){ return mesmaImagem(m.sig,S.sigs[art]); })) continue;
        if(perto.some(function(m){ return !m.sig||m.sig==='x'; })) continue; /* tem publicação que não deu para comparar */
      }
      F.fora.push(it);
    }
  }
  async function conferirAgora(){
    if(S.busy.aud) return; S.busy.aud=true; redraw(); var a=A();
    try{ var r=await fetch(FN_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"acao":"conferir"}'}), j=await r.json().catch(function(){ return {}; });
      if(!r.ok) throw new Error(j.erro||'erro '+r.status); a.toast(j.recente?'Acabei de conferir, há menos de 1 minuto':'Conferido'); }
    catch(e){ a.toast('Não consegui conferir: '+(e.message||e)); }
    finally{ delete S.busy.aud; await carregar(); await carregarAud(); }
  }
  function problemas(){
    var P=[], vistos={};
    (S.rows||[]).forEach(function(r){
      if(r.status==='cancelado') return;
      if(orfao(r)){ var v=vistos[r.item_id]; if(v){ v.ids.push(r.id); return; } v=vistos[r.item_id]={ids:[r.id],r:r}; P.push(v); return; }
      if(situacao(r)[2]) P.push({r:r});
    });
    ((S.aud&&S.aud.fora)||[]).forEach(function(it){ if(porFora(it)) P.push({it:it}); });
    return P;
  }
  /* Quantas coisas pedem atenção (menu e Visão geral). Carrega sozinho na primeira vez. */
  function pendencias(){
    if(!dona()||!sb()) return 0;
    if(S.rows===null){ carregar(); return 0; }
    if(S.erro) return 0;
    if(!S.aud) carregarAud();
    return problemas().length;
  }
  function ur(cor,t,sub,fim){ return '<div class="ur"><i class="dot '+cor+'"></i><span class="tx">'+esc(t)+'<small>'+esc(sub)+'</small></span>'+(fim||'')+'</div>'; }
  function abrir(id){ return A().itemById(id)?'<button class="go" data-act="open" data-id="'+esc(id)+'">Abrir</button>':''; }
  function auditoria(){
    if(!dona()) return '<p class="empty">Só a dona da Agenda vê os agendamentos.</p>';
    if(!sb()||S.rows===null||!S.aud){ if(S.rows===null) carregar(); if(!S.aud) carregarAud(); return '<p class="empty">Carregando os agendamentos…</p>'; }
    if(S.erro) return '<p class="empty">Não consegui ler os agendamentos: '+esc(S.erro)+'</p><div class="row"><button class="btn" data-pub="reload">Tentar de novo</button></div>';
    if(Date.now()-S.aud.lido>5*60e3) carregarAud();
    var P=problemas(), R=S.rows.filter(function(r){ return r.status!=='cancelado'; }), F=S.aud, h='';
    var velha=!F.em||Date.now()-Date.parse(F.em)>36e5;
    h+='<section class="vcard"><h3><span>Conferência com a Meta</span><button class="btn" data-pub="conferir"'+(S.busy.aud?' disabled':'')+'>'+(S.busy.aud?'Conferindo…':'Conferir agora')+'</button></h3>'
      +'<p class="txt sm">'+(F.erro?'Não consegui ler a conferência: '+esc(F.erro):velha&&!(F.em&&Date.parse(F.em)>0)?'Ainda não houve conferência.':'Última conferência: '+quandoTxt(F.em)+(velha?'. Está atrasada, o normal é a cada 10 minutos.':'.'))+'</p>'
      +F.erros.map(function(e){ return '<p class="hint">'+(/^Falta /.test(e)?'':'Não deu para ler ')+esc(e)+'</p>'; }).join('')+'</section>';
    h+='<section class="vcard" style="margin-top:14px"><h3><span>Precisa de atenção</span><small>'+(P.length||'tudo certo')+'</small></h3>'+(P.map(function(p){
      if(p.it) return ur('hot',nomeItem(p.it.id),'Está como '+A().statusOf(p.it)+' desde '+p.it.date.slice(8)+'/'+p.it.date.slice(5,7)+', mas não achei no Instagram',abrir(p.it.id));
      if(p.ids) return ur('hot',nomeItem(p.r.item_id),'Agendado para '+quandoTxt(p.r.quando)+', mas o item mudou de data ou saiu da planilha. Se você reagendou, cancele este','<button class="go" data-pub="rowcancel" data-id="'+esc(p.ids.join(','))+'">Cancelar este</button>');
      return ur(situacao(p.r)[1],nomeItem(p.r.item_id)+' · '+REDE[p.r.rede],situacao(p.r)[0],acoes(p.r)+abrir(p.r.item_id));
    }).join('')||'<p class="empty">Nada repetido e nada perdido.</p>')+'</section>';
    /* Fila: um item por linha, com as redes juntas. */
    var fila=[], por={};
    R.filter(function(r){ return r.status==='pendente'||r.status==='processando'; }).forEach(function(r){
      var k=r.item_id+'|'+r.quando; if(!por[k]){ por[k]={r:r,redes:[]}; fila.push(por[k]); } if(por[k].redes.indexOf(REDE[r.rede])<0) por[k].redes.push(REDE[r.rede]); });
    h+='<section class="vcard" style="margin-top:14px"><h3><span>Vai sair sozinho</span><small>'+fila.length+'</small></h3>'+(fila.map(function(f){
      return ur('warm',nomeItem(f.r.item_id),quandoTxt(f.r.quando)+' · '+(TIPO[f.r.tipo]||f.r.tipo)+' · '+f.redes.join(', '),abrir(f.r.item_id)); }).join('')||'<p class="empty">Nenhum agendamento na fila.</p>')+'</section>';
    var saiu=R.filter(function(r){ return r.status==='publicado'||r.status==='pulado'||r.status==='erro'; }).sort(function(x,y){ return Date.parse(y.publicado_em||y.quando)-Date.parse(x.publicado_em||x.quando); });
    h+='<section class="vcard" style="margin-top:14px"><h3><span>O que a Agenda publicou</span><small>últimos 40 dias</small></h3>'+(saiu.slice(0,60).map(function(r){
      return ur(situacao(r)[1],nomeItem(r.item_id)+' · '+REDE[r.rede],situacao(r)[0]+(r.publicado_id?' · código '+r.publicado_id:''),acoes(r)); }).join('')||'<p class="empty">Nada publicado pela Agenda ainda.</p>')+'</section>';
    var meus={}; R.forEach(function(r){ if(r.publicado_id) meus[r.publicado_id]=1; if(r.link) meus[r.link]=1; });
    var fora=F.noAr.filter(function(m){ return m.tipo!=='programado'&&!meus[m.id]&&!meus[m.id.split('_').pop()]&&!meus[m.link]; });
    var prog=F.noAr.filter(function(m){ return m.tipo==='programado'; });
    var li=function(m){ return ur('',(m.legenda||(m.tipo==='story'?'Story':'Post sem legenda')).replace(/\s+/g,' ').slice(0,70),REDE[m.rede]+' · '+quandoTxt(m.quando),m.link?'<a class="go" href="'+esc(m.link)+'" target="_blank" rel="noopener">Ver</a>':''); };
    if(prog.length) h+='<section class="vcard" style="margin-top:14px"><h3><span>Programado no Business Suite</span><small>só Facebook</small></h3>'+prog.map(li).join('')+'</section>';
    h+='<section class="vcard" style="margin-top:14px"><details><summary>Publicado por fora da Agenda, últimos 10 dias ('+fora.length+')</summary><div style="margin-top:12px">'+(fora.map(li).join('')||'<p class="empty">Nada.</p>')+'</div></details></section>'
      +'<p class="hint">A Meta não mostra o que está programado para o Instagram no Business Suite. Se você programar por lá, marque o item como Agendado para a Agenda não repetir.</p>';
    return h;
  }
  document.addEventListener('change',function(e){
    var t=e.target; if(!t.dataset||!S.dia) return;
    if(t.dataset.pubdia) S.dia.marc[t.dataset.pubdia]=t.checked;
    else if(t.dataset.pubrede) S.dia.rede[t.dataset.tipo][t.dataset.pubrede]=t.checked;
    else return;
    redraw();
  });

  document.addEventListener('click',async function(e){
    var el=e.target.closest&&e.target.closest('[data-pub]'); if(!el) return;
    var a=A(); if(!a) return; var act=el.dataset.pub, it=el.dataset.id&&a.itemById(el.dataset.id);
    if(act==='reload'){ carregar(); return; }
    if(act==='conta'){ conta={ok:!GE}; redraw(); return; }
    if(act==='diago'){ agendarDia(el.dataset.tipo); return; }
    if(act==='ytgo'&&it){ ytSozinho(it); return; }
    if(act==='ytcon'){ try{ location.href=(await ytChamar('iniciar')).url; }catch(e2){ a.toast('Não consegui abrir o Google: '+(e2.message||e2)); } return; }
    if(act==='go'&&it){ agendar(it); return; }
    if(act==='conferir'){ conferirAgora(); return; }
    if(act==='retry'||act==='repub'){
      var ln=(S.rows||[]).filter(function(x){ return x.id===el.dataset.id; })[0]; if(!ln) return;
      if(act==='repub'&&!confirm('Publicar agora em '+REDE[ln.rede]+', mesmo podendo ficar repetido?')) return;
      /* "Tentar de novo" guarda o rastro da tentativa anterior: o servidor confere se ela saiu antes de publicar. */
      var et=ln.etapa||{}, novo={}; if(act==='retry') ['tentou_em','conteiner','yt_envio'].forEach(function(k){ if(et[k]&&(k!=='conteiner'||et.tentou_em)) novo[k]=et[k]; });
      var up={status:'pendente',tentativas:0,erro:null,etapa:novo,bloqueado_ate:null,conferencia:null,publicado_id:null,link:null,publicado_em:null,quando:new Date().toISOString()};
      if(act==='repub') up.repetir=true;
      var r=await sb().from('ig_agendamentos').update(up).eq('id',ln.id).eq('status',ln.status).select('id');
      if(r.error) a.toast('Não consegui: '+r.error.message); else if(!r.data.length) a.toast('A situação mudou. Confira de novo'); else { a.toast(act==='retry'?'Tentando de novo…':'Publicando agora…'); chamarServidor(); }
      carregar(); return; }
    if(act==='jafoi'){
      var jf=await sb().from('ig_agendamentos').update({status:'pulado',erro:null,publicado_em:new Date().toISOString()}).eq('id',el.dataset.id).eq('status','erro');
      a.toast(jf.error?'Não consegui: '+jf.error.message:'Marcado como publicado'); carregar(); return; }
    if(act==='rowcancel'){
      var rc=await sb().from('ig_agendamentos').update({status:'cancelado'}).in('id',el.dataset.id.split(',')).eq('status','pendente');
      a.toast(rc.error?'Não consegui cancelar: '+rc.error.message:'Cancelado na Agenda'); carregar(); return; }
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

  window.bellePublicar={bloco:bloco, resumo:resumo, dia:dia, auditoria:auditoria, pendencias:pendencias, recarregar:carregar};
})();
