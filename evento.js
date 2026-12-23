/* Painel "Gestão de Estética": checklist, datas-chave e a fazeres do evento.
   Lê e grava a tabela evento_tarefas do Supabase. As tarefas ficam só no banco (este arquivo é público).
   Só a dona vê e edita (regra no banco). Usado pelo index.html: belleEvento.botao() na Visão geral e belleEvento.render(). */
(function(){
  'use strict';
  var S={rows:null, carregando:false, erro:null, em:0, ver:'prazo', quem:'', st:'', det:null, grupos:{}, busy:{}, antes:{}};
  var STS=['A fazer','Em andamento','Aguardando aprovação','Feito'];
  var COR={'A fazer':'#9A8FA5','Em andamento':'#8461F4','Aguardando aprovação':'#F2B600','Feito':'#2DC27A'};
  var MES=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  var I=function(d,c){ return '<svg class="i'+(c?' '+c:'')+'" viewBox="0 0 24 24" aria-hidden="true">'+d+'</svg>'; };
  var CHEV='<path d="m6 9 6 6 6-6"/>', CHECK='<path d="m5 12.5 4.5 4.5L19 7.5"/>', VOLTA='<path d="m15 18-6-6 6-6"/>', IR='<path d="m9 18 6-6-6-6"/>', LISTA='<path d="M10 6h11M10 12h11M10 18h11M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>';
  function A(){ return window.belleApp; }
  function sb(){ return window.belleSb&&window.belleSb.client(); }
  function dona(){ return window.belleRole==='dona'; }
  function redraw(){ var a=A(); if(a&&a.rerender) a.rerender(); }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function pad(n){ return (n<10?'0':'')+n; }
  function iso(d){ return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); }
  function hoje(){ return iso(new Date()); }
  function dt(s){ var p=s.split('-').map(Number); return new Date(p[0],p[1]-1,p[2],12); }
  function dias(s){ return Math.round((dt(s)-dt(hoje()))/864e5); }
  function dm(s){ return s.slice(8,10)+'/'+s.slice(5,7); }
  function pl(n,um,varios){ return n+' '+(n===1?um:varios); }
  function feito(t){ return t.status==='Feito'; }
  function atrasada(t){ return !feito(t)&&t.prazo<hoje(); }
  function ordem(a,b){ return a.prazo<b.prazo?-1:a.prazo>b.prazo?1:String(a.titulo).localeCompare(b.titulo,'pt-BR'); }

  async function carregar(){
    if(S.carregando||!sb()||!dona()) return; S.carregando=true;
    try{
      await window.belleSb.ensureSession();
      var r=await sb().from('evento_tarefas').select('*').order('prazo').order('titulo').limit(1000);
      if(r.error) throw r.error;
      S.rows=r.data||[]; S.erro=null;
    }catch(e){
      S.erro=/relation|does not exist|schema cache/i.test(e.message||'')?'A tabela das tarefas ainda não foi criada no Supabase.':'Não consegui ler as tarefas: '+(e.message||e);
      if(!S.rows) S.rows=[];
    }finally{ S.carregando=false; S.em=Date.now(); redraw(); }
  }
  function garantir(){ if(dona()&&(!S.rows||Date.now()-S.em>120000)&&!S.carregando) carregar(); }

  /* Grava, mostra na hora e volta atrás se o banco recusar. */
  async function gravar(id,muda,msg){
    var t=(S.rows||[]).find(function(x){ return x.id===id; }); if(!t||S.busy[id]) return;
    var velho=Object.assign({},t); S.busy[id]=true; Object.assign(t,muda); redraw();
    try{
      await window.belleSb.ensureSession();
      var r=await sb().from('evento_tarefas').update(muda).eq('id',id).select().single();
      if(r.error) throw r.error;
      Object.assign(t,r.data); if(muda.status) S.antes[id]=velho.status; A().toast(msg);
    }catch(e){ Object.assign(t,velho); A().toast('Não consegui salvar. Tente de novo.'); }
    finally{ delete S.busy[id]; redraw(); }
  }

  function resumo(){
    var R=S.rows||[], ev=R.find(function(t){ return t.marco==='Evento'; });
    return {total:R.length, feitas:R.filter(feito).length, atras:R.filter(atrasada).length,
      sete:R.filter(function(t){ var d=dias(t.prazo); return !feito(t)&&d>=0&&d<=7; }).length,
      aprov:R.filter(function(t){ return t.status==='Aguardando aprovação'; }).length, ini:ev&&(ev.inicio||ev.prazo), fim:ev&&ev.prazo};
  }
  function conta(r){
    if(!r.ini) return null; var d=dias(r.ini);
    return d>0?[d,d===1?'dia para o evento':'dias para o evento']:dias(r.fim)>=0?['Hoje','o evento está no ar']:['Fim','evento encerrado'];
  }

  /* Botão da Visão geral. Leitor não vê. */
  function botao(){
    if(!dona()) return ''; garantir();
    var r=resumo(), c=conta(r), sub=!S.rows?'Carregando as tarefas…':S.erro?'Abrir o painel':!r.total?'Nenhuma tarefa ainda'
      :[c?(typeof c[0]==='number'?(c[0]===1?'Falta ':'Faltam ')+pl(c[0],'dia','dias'):c[1]):'',r.feitas+' de '+r.total+' feitas'].filter(Boolean).join(' · ');
    return '<button class="gebt" data-act="tab" data-v="gestao"><span class="gebi">'+I(LISTA)+'</span><span class="gebm"><b>Gestão de Estética</b><small>'+esc(sub)+'</small></span>'
      +(r.atras?'<span class="gelate">'+pl(r.atras,'atrasada','atrasadas')+'</span>':'')+I(IR,'gego')+'</button>';
  }

  function linha(t){
    var at=atrasada(t), f=feito(t), n=dias(t.prazo), ab=S.det===t.id, id=esc(t.id);
    var quando=f?(t.feito_em?'feita em '+dm(iso(new Date(t.feito_em))):'feita'):n<0?'atrasada '+pl(-n,'dia','dias'):n===0?'hoje':n===1?'amanhã':n<=7?'em '+n+' dias':'';
    var h='<div class="get'+(f?' ok':'')+(at?' at':'')+(ab?' ab':'')+'" style="--gc:'+(at?'#F06262':COR[t.status])+'"><div class="geh">'
      +'<button class="gec" data-ge="check" data-id="'+id+'" role="checkbox" aria-checked="'+f+'" aria-label="Marcar como feita: '+esc(t.titulo)+'"'+(S.busy[t.id]?' disabled':'')+'><i>'+(f?I(CHECK):'')+'</i></button>'
      +'<button class="gem" data-ge="det" data-id="'+id+'" aria-expanded="'+ab+'"><span class="gett">'+esc(t.titulo)+'</span><span class="ges"><b>'+dm(t.prazo)+'</b>'+(quando?'<em>'+quando+'</em>':'')+'<span>'+esc((t.responsavel||[]).join(' e '))+'</span>'+(!f&&t.status!=='A fazer'?'<span class="gep">'+esc(t.status)+'</span>':'')+'</span></button>'+I(CHEV,'gev')+'</div>';
    if(ab){
      var l=function(k,v){ return v?'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>':''; };
      h+='<div class="geb"><dl>'+l('Categoria',(t.area||[]).join(' e '))+l('Início',t.inicio&&dm(t.inicio))+l('Depende de',t.depende_de)+l('Onde acompanhar',t.onde_acompanhar)+'</dl>'
        +'<div class="gef"><label>Status<select class="in" data-gec="status" data-id="'+id+'">'+STS.map(function(s){ return '<option'+(s===t.status?' selected':'')+'>'+s+'</option>'; }).join('')+'</select></label>'
        +'<label>Prazo<input class="in" type="date" data-gec="prazo" data-id="'+id+'" value="'+esc(t.prazo)+'"></label></div></div>';
    }
    return h+'</div>';
  }

  function grupo(k,nome,L,aberto,extra){
    var ab=S.grupos[k]!=null?S.grupos[k]:aberto;
    return '<section class="vcard geg"><button class="gegh" data-ge="grupo" data-k="'+esc(k)+'" data-ab="'+(ab?1:0)+'" aria-expanded="'+ab+'"><b>'+esc(nome)+'</b><small>'+extra+'</small>'+I(CHEV,'gev')+'</button>'+(ab?'<div class="gel">'+L.map(linha).join('')+'</div>':'')+'</section>';
  }
  function porPrazo(L){
    var G=[], idx={}, h='', ab=L.filter(function(t){ return !feito(t); }), fe=L.filter(feito);
    var add=function(k,n,t,o){ if(!idx[k]){ idx[k]={k:k,n:n,o:o,L:[]}; G.push(idx[k]); } idx[k].L.push(t); };
    ab.forEach(function(t){ var d=dias(t.prazo);
      if(d<0) add('atras','Atrasadas',t,true); else if(d===0) add('hoje','Hoje',t,true); else if(d<=7) add('sete','Próximos 7 dias',t,true);
      else add('m'+t.prazo.slice(0,7),MES[+t.prazo.slice(5,7)-1]+' de '+t.prazo.slice(0,4),t,false); });
    if(G.length&&!G.some(function(g){ return g.o; })) G[0].o=true;
    G.forEach(function(g){ h+=grupo(g.k,g.n,g.L,g.o,pl(g.L.length,'tarefa','tarefas')); });
    if(fe.length) h+=grupo('feitas','Feitas',fe,!ab.length,pl(fe.length,'tarefa','tarefas'));
    return h;
  }
  function porCategoria(L){
    var C={}; L.forEach(function(t){ (t.area&&t.area.length?t.area:['Geral']).forEach(function(a){ (C[a]=C[a]||[]).push(t); }); });
    return Object.keys(C).sort(function(a,b){ return a.localeCompare(b,'pt-BR'); }).map(function(a){
      var T=C[a].slice().sort(function(x,y){ return feito(x)-feito(y)||ordem(x,y); }), f=T.filter(feito).length, at=T.filter(atrasada).length, px=T[0]&&!feito(T[0])?T[0]:null;
      return grupo('c'+a,a,T,false,f+' de '+T.length+(at?' · <em>'+pl(at,'atrasada','atrasadas')+'</em>':px?' · próxima '+dm(px.prazo):' · tudo feito'));
    }).join('');
  }

  function render(){
    if(!dona()) return '<p class="empty">Este painel é só da dona da Agenda.</p>';
    garantir();
    var h='<div class="ge"><button class="btn sm gevt" data-act="tab" data-v="painel">'+I(VOLTA)+'Visão geral</button>';
    if(!S.rows) return h+'<p class="empty">Carregando as tarefas…</p></div>';
    if(S.erro) h+='<div class="banner err"><b>'+esc(S.erro)+'</b> <button class="linkbtn" data-ge="ler">Tentar de novo</button></div>';
    if(!S.rows.length) return h+(S.erro?'':'<p class="empty">Nenhuma tarefa cadastrada ainda.</p>')+'</div>';
    var r=resumo(), c=conta(r), k=function(n,l,cls,f){ return '<button class="gek '+(n?cls:'')+'" data-ge="st" data-k="'+f+'" aria-pressed="'+(S.st===f)+'"><b>'+n+'</b><span>'+l+'</span></button>'; };
    h+='<section class="getop"><div class="getl"><span>GE Conference'+(r.ini?' '+r.ini.slice(0,4):'')+'</span><h2>Gestão de Estética</h2>'+(r.ini?'<p>'+(r.ini.slice(5,7)===r.fim.slice(5,7)?+r.ini.slice(8)+' a '+dm(r.fim):dm(r.ini)+' a '+dm(r.fim))+'</p>':'')+'</div>'
      +(c?'<div class="gecd"><b>'+c[0]+'</b><span>'+c[1]+'</span></div>':'')
      +'<div class="gepr"><span class="gepb"><i style="width:'+Math.round(r.feitas/r.total*100)+'%"></i></span><span>'+r.feitas+' de '+r.total+' tarefas feitas</span></div></section>';
    h+='<div class="geks">'+k(r.atras,r.atras===1?'atrasada':'atrasadas','hot','atras')+k(r.sete,'hoje e próximos 7 dias','','sete')+k(r.aprov,'aguardando aprovação','warm','aprov')+'</div>';
    var M=S.rows.filter(function(t){ return t.marco; }).sort(ordem), px=M.find(function(t){ return !feito(t)&&t.prazo>=hoje(); });
    if(M.length) h+='<section class="vcard gemk"><h3><span>Datas-chave</span></h3><ol>'+M.map(function(t){ var e=t.marco==='Evento'&&t.inicio;
      return '<li class="'+(feito(t)?'ok':atrasada(t)?'at':t===px?'px':'')+'"><button data-ge="ir" data-id="'+esc(t.id)+'"><b>'+(e?t.inicio.slice(8)+' a '+dm(t.prazo):dm(t.prazo))+'</b><span>'+esc(t.marco)+'</span></button></li>'; }).join('')+'</ol></section>';
    var Q=[]; S.rows.forEach(function(t){ (t.responsavel||[]).forEach(function(q){ if(Q.indexOf(q)<0) Q.push(q); }); });
    Q.sort(function(a,b){ return a==='Kaká'?-1:b==='Kaká'?1:a.localeCompare(b,'pt-BR'); });
    h+='<div class="gebar"><span class="seg2" role="group" aria-label="Agrupar tarefas">'+[['prazo','Por prazo'],['cat','Por categoria']].map(function(o){ return '<button data-ge="ver" data-k="'+o[0]+'" aria-pressed="'+(S.ver===o[0])+'">'+o[1]+'</button>'; }).join('')+'</span>'
      +'<label class="geq"><span class="sr">Responsável</span><select class="in" data-gec="quem"><option value="">Todos os responsáveis</option>'+Q.map(function(q){ return '<option'+(q===S.quem?' selected':'')+'>'+esc(q)+'</option>'; }).join('')+'</select></label></div>';
    var L=S.rows.filter(function(t){ return (!S.quem||(t.responsavel||[]).indexOf(S.quem)>=0)
      &&(!S.st||(S.st==='atras'?atrasada(t):S.st==='aprov'?t.status==='Aguardando aprovação':!feito(t)&&dias(t.prazo)>=0&&dias(t.prazo)<=7)); }).sort(ordem);
    if(S.st) h+='<p class="gefl">Mostrando só '+({atras:'as atrasadas',sete:'hoje e os próximos 7 dias',aprov:'o que aguarda aprovação'}[S.st])+'. <button class="linkbtn" data-ge="st" data-k="'+S.st+'">Ver todas</button></p>';
    h+=L.length?(S.ver==='cat'?porCategoria(L):porPrazo(L)):'<p class="empty">Nenhuma tarefa com esse filtro.</p>';
    return h+'</div>';
  }

  document.addEventListener('click',function(e){
    var el=e.target.closest&&e.target.closest('[data-ge]'); if(!el||!dona()) return;
    var a=el.dataset.ge, id=el.dataset.id, k=el.dataset.k, t=id&&(S.rows||[]).find(function(x){ return x.id===id; });
    if(a==='check'&&t){ var volta=S.antes[id]&&S.antes[id]!=='Feito'?S.antes[id]:'A fazer';
      return feito(t)?gravar(id,{status:volta},'Desmarcada: '+volta):gravar(id,{status:'Feito'},'Feita'); }
    if(a==='det') S.det=S.det===id?null:id;
    else if(a==='grupo') S.grupos[k]=el.dataset.ab!=='1';
    else if(a==='ver') S.ver=k;
    else if(a==='st') S.st=S.st===k?'':k;
    else if(a==='ler') return carregar();
    else if(a==='ir'&&t){ /* data-chave: abre a tarefa na lista */
      S.ver='prazo'; S.quem=''; S.st=''; S.det=id; var d=dias(t.prazo);
      S.grupos[feito(t)?'feitas':d<0?'atras':d===0?'hoje':d<=7?'sete':'m'+t.prazo.slice(0,7)]=true; redraw();
      var x=document.querySelector('.get.ab'); if(x) x.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'}); return; }
    redraw();
  });
  function salvarPrazo(el){
    clearTimeout(S.tp); var id=el.dataset.id, v=el.value, t=(S.rows||[]).find(function(x){ return x.id===id; }); if(!t) return;
    if(document.activeElement===el) el.blur();
    if(!v||v===t.prazo||v<'2020') return redraw(); gravar(id,{prazo:v},'Prazo: '+dm(v));
  }
  document.addEventListener('focusout',function(e){ var el=e.target; if(el.dataset&&el.dataset.gec==='prazo'&&el.isConnected) setTimeout(function(){ salvarPrazo(el); },0); });
  document.addEventListener('change',function(e){
    var el=e.target, c=el.dataset&&el.dataset.gec; if(!c||!dona()) return;
    if(c==='quem'){ S.quem=el.value; el.blur(); redraw(); return; }
    if(c==='status'){ var v=el.value; el.blur(); gravar(el.dataset.id,{status:v},'Status: '+v); }
    /* Digitando a data, o navegador avisa a cada número: espera ela terminar antes de gravar. */
    if(c==='prazo'){ clearTimeout(S.tp); S.tp=setTimeout(function(){ salvarPrazo(el); },1500); }
  });

  window.belleEvento={botao:botao, render:render};
})();
