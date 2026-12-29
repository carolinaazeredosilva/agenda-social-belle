/* Meu tráfego, parte Gestor: Hoje, Posts, Verba, Campanha, Leitura, Decisões e Rotina.
   Só leitura: usa os JSONs que a Agenda já recebe (trafego/, trafego-ga4/ e instagram/metricas.json).
   Nada aqui cria, liga, pausa ou muda campanha. Escolhas de posts e valores da conta ficam só neste aparelho.
   Usado pelo index.html: belleGestor.render(view, dados) e belleGestor.faixa(view). */
(function(){
  'use strict';
  var GESTOR=[['gt-hoje','Hoje'],['gt-posts','Posts'],['gt-verba','Verba'],['gt-campanha','Campanha'],['gt-leitura','Leitura'],['gt-decisoes','Decisões'],['gt-rotina','Rotina']];
  var NUMEROS=[['trafego','Meta Ads'],['google','Google Ads'],['ga4','GA4']];
  var KEY='belle_gestor', S={posts:null,verba:30,cli:null,conv:null}, X=null;
  try{ var o=JSON.parse(localStorage.getItem(KEY)); if(o) S=Object.assign(S,o); }catch(_){}
  function guardar(){ try{ localStorage.setItem(KEY,JSON.stringify(S)); }catch(_){} }
  function esc(s){ return X.esc(s); }
  function brl(v){ if(v!=null) v=Math.round(v*100+1e-6)/100; return v==null||!isFinite(v)?'—':'R$\u00a0'+Number(v).toLocaleString('pt-BR',{minimumFractionDigits:v%1?2:0,maximumFractionDigits:2}); }
  function num(v){ return Math.round(+v||0).toLocaleString('pt-BR'); }
  function vezes(v){ return v.toFixed(1).replace('.',',')+'x'; }
  function pl(n,um,varios){ return n+' '+(n===1?um:varios); }
  function cab(t,s){ return '<div class="gt-h"><h2>'+t+'</h2><p>'+s+'</p></div>'; }
  function kpi(l,v,d,c){ return '<div class="vcard ik'+(c?' '+c:'')+'"><span>'+l+'</span><b>'+v+'</b><em>'+d+'</em></div>'; }
  function aviso(t,b){ return '<div class="gt-av" role="note"><b>'+t+'</b>'+b+'</div>'; }

  /* ---------- contas ---------- */
  function meta(w){ var d=X.TR[w]; if(!d) return null; var T=d.raws_total||{}, g=+d.spend_total||0, l=+T.leads||0; return {d:d,gasto:g,leads:l,cpl:l?g/l:null}; }
  /* Alvo vem do arquivo da Meta. O freio é 50% acima, a mesma regra que hoje sugere pausar um anúncio. */
  function limites(){ var d=X.TR[30]||X.TR[7]||{}, a=+(((d.kpis_summary||{}).cpl||{}).target)||30; return {alvo:a,freio:a*1.5}; }
  function farol(c){ var L=limites(); return c==null?['Sem leads','gt-n']:c<=L.alvo?['Farol verde','gt-g']:c<=L.freio?['Farol amarelo','gt-y']:['Farol vermelho','gt-r']; }
  function ativas(){ var d=X.TR[30]; return d?(d.campaigns||[]).filter(function(c){ return c.effective_status==='ACTIVE'; }):[]; }
  /* O GA4 vê os cadastros por outro caminho. Se ele conta bem mais que a Meta no mesmo período, falta campanha no arquivo da Meta. */
  function parcial(){ var m=meta(30), g=X.G4[30]; if(!m||!g) return ''; var n=(g.rows||[]).reduce(function(s,r){ return s+(r.grupo==='meta_pago'?+((r.eventos||{}).sign_up)||0:0); },0);
    return n>=20&&n>m.leads*1.5?aviso('Os números da Meta parecem incompletos','Em 30 dias, o GA4 contou '+num(n)+' cadastros vindos da Meta e o arquivo da Meta trouxe '+num(m.leads)+' leads. Confira antes de decidir pelo custo por lead.'):''; }
  function proxima(){ var d=new Date(), h=[1,3,5]; for(var i=0;i<8;i++){ var x=new Date(d.getFullYear(),d.getMonth(),d.getDate()+i,10); if(h.indexOf(x.getDay())>=0&&x>d) return x; } }
  var DIAS=['domingo','segunda','terça','quarta','quinta','sexta','sábado'];

  /* Posts com 3 dias ou mais no ar, comparados com a média de salvos e de envios do período. */
  function ranking(){
    var L=((X.MT&&X.MT.posts)||[]), lim=X.addDays(X.hoje,-3), P=L.filter(function(p){ return p.data<=lim; }); if(!P.length) return {n:0,lista:[]};
    var soma=function(k){ return P.reduce(function(s,p){ return s+(+p[k]||0); },0)/P.length; }, ms=soma('salvamentos'), me=soma('compartilhamentos');
    var R=P.map(function(p){ var s=+p.salvamentos||0, e=+p.compartilhamentos||0, a=ms&&s>=3?s/ms:0, b=me&&e>=3?e/me:0; return {p:p,x:Math.max(a,b),tipo:a>=b?'salvos':'envios'}; })
      .filter(function(r){ return r.x>1; }).sort(function(a,b){ return b.x-a.x; });
    var de=P.reduce(function(m,p){ return p.data<m?p.data:m; },P[0].data), ate=P.reduce(function(m,p){ return p.data>m?p.data:m; },P[0].data);
    return {n:P.length,de:de,ate:ate,ms:ms,me:me,lista:R.slice(0,6)}; }
  function escolhidos(R){ var ids=R.lista.map(function(r){ return r.p.id; }), e=S.posts&&S.posts.filter(function(i){ return ids.indexOf(i)>=0; }); if(!S.posts) e=ids.slice(0,3); return R.lista.filter(function(r){ return e.indexOf(r.p.id)>=0; }); }
  function titulo(p){ var it=X.item(p); if(it&&it.tema) return it.tema;
    var t=String(p.legenda||'').split('\n')[0].replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F]/gu,'').trim().replace(/\.$/,''); return t.length>80?t.slice(0,80).replace(/\s+\S*$/,'')+'…':t||'Post'; }
  /* Capa: cópia pequena que vem do Instagram (não depende do login), depois a arte da Agenda, depois o título. */
  function capa(p){ return /^capas\/\d+\.jpg$/.test(p.capa||'')?'<div class="gt-ph">'+esc(titulo(p))+'</div><img class="cp" src="instagram/'+p.capa+'" alt="" onerror="this.remove()">':X.arte(p)||'<div class="gt-ph">'+esc(titulo(p))+'</div>'; }

  /* Sugestões por anúncio que já vêm calculadas no arquivo da Meta. */
  function decisoes(){
    var on=ativas(), d=X.TR[on.length?7:30], out=[]; if(!d) return {on:on.length,L:out};
    var ids=on.map(function(c){ return c.campaign_id; });
    (d.campaigns||[]).forEach(function(c){ if(on.length&&ids.indexOf(c.campaign_id)<0) return;
      (c.adsets||[]).forEach(function(a){ (a.ads||[]).forEach(function(ad){ if(ad.decide!=='KILL'&&ad.decide!=='SCALE') return;
        var l=+((ad.raws||{}).leads)||0; out.push({tipo:ad.decide,nome:X.trName(ad.ad_name).title,camp:X.trName(c.name).title,gasto:+ad.spend||0,leads:l,cpl:l?ad.spend/l:null}); }); }); });
    out.sort(function(a,b){ return b.gasto-a.gasto; }); return {on:on.length,L:out.slice(0,5)}; }
  function frase(x,on){ return x.tipo==='SCALE'?(on?'Dar mais verba para "'+x.nome+'", até 20% por vez':'Voltar primeiro com "'+x.nome+'"'):(on?'Pausar "'+x.nome+'"':'Não religar "'+x.nome+'"'); }
  function conta(x){ return 'Gastou '+brl(x.gasto)+(x.leads?' e trouxe '+pl(x.leads,'lead','leads')+', '+brl(x.cpl)+' cada':' e não trouxe lead')+'. Campanha: '+x.camp+'.'; }

  /* ---------- telas ---------- */
  var T={};
  T['gt-hoje']=function(){
    var m=meta(30), s=meta(7), on=ativas(), R=ranking(), E=escolhidos(R), D=decisoes(), q=proxima(), L=limites();
    if(!m) return cab('Hoje','O resumo do seu tráfego')+'<div class="note">Ainda não há dados da Meta para mostrar.</div>';
    var h='<div class="vcard gt-st"><h2><i class="gt-dot '+(on.length?'gt-g':'gt-y')+'"></i>'+(on.length?pl(on.length,'campanha no ar','campanhas no ar'):'Nenhuma campanha no ar')+'</h2><p>Nos últimos 30 dias a Meta gastou <b>'+brl(m.gasto)+'</b> e trouxe <b>'+pl(m.leads,'lead','leads')+'</b>'+(m.cpl?', a '+brl(m.cpl)+' cada. O alvo é '+brl(L.alvo):'')+'.</p></div>';
    h+='<div class="ikpis gt-k">'+kpi('Gasto em 7 dias',s?brl(s.gasto):'—','na Meta')+kpi('Leads em 7 dias',s?num(s.leads):'—',s&&s.cpl?brl(s.cpl)+' cada':'na Meta')+kpi('Próxima leitura',DIAS[q.getDay()],'às 10h')+'</div>'+parcial();
    h+='<div class="gt-2 gt-eq"><section class="vcard gt-cd"><h3>Posts para virar anúncio</h3>'
      +(E.length?'<p>Os que o seu público mais guardou ou enviou.</p><div class="gt-mini">'+E.slice(0,3).map(function(r){ return '<figure><div class="gt-c">'+capa(r.p)+'</div><figcaption><b>'+vezes(r.x)+'</b> a média de '+r.tipo+'</figcaption></figure>'; }).join('')+'</div>':X.MT===undefined?'<p>Carregando os posts do Instagram…</p>':'<p>Nenhum post escolhido ainda.</p>')
      +'<button class="btn" data-act="tab" data-v="gt-posts">Ver os posts</button></section><section class="vcard gt-cd"><h3>Decisões para avaliar</h3>'
      +(D.L.length?'<p>'+(D.on?'Com os números dos últimos 7 dias.':'Para quando você religar as campanhas.')+'</p><ol class="gt-ol">'+D.L.slice(0,3).map(function(x){ return '<li><b>'+esc(frase(x,D.on))+'</b><small>'+brl(x.gasto)+' gastos, '+(x.leads?pl(x.leads,'lead','leads'):'sem lead')+'</small></li>'; }).join('')+'</ol>':'<p>Nenhum anúncio pede mudança agora.</p>')
      +'<button class="btn" data-act="tab" data-v="gt-decisoes">'+(D.L.length>3?'Ver as '+D.L.length+' decisões':'Ver as decisões')+'</button></section></div>';
    return h+'<p class="hint" style="margin-top:18px">Meta atualizada em '+X.trWhen(m.d.generated_at)+'. Aqui você acompanha e escolhe. Publicar pela Agenda ainda não está ligado.</p>'; };

  T['gt-posts']=function(){
    var h=cab('Os posts que viram anúncio','O que o seu público já guardou ou enviou, em vez de criativo do zero');
    if(X.MT===undefined) return h+'<p class="empty">Carregando os posts do Instagram…</p>';
    var R=ranking(), E=escolhidos(R).map(function(r){ return r.p.id; }); if(!R.lista.length) return h+'<div class="note">Nenhum post passou da média de salvos ou envios no período.</div>';
    h+='<p class="gt-n1" role="status"><b>'+E.length+' de 3</b> escolhidos</p><div class="gt-ps">'+R.lista.map(function(r){ var p=r.p, on=E.indexOf(p.id)>=0;
      return '<article class="vcard gt-p'+(on?' on':'')+'"><div class="gt-c">'+capa(p)+'</div><div class="gt-t"><b class="gt-x">'+vezes(r.x)+'</b><span class="gt-l">a média de '+r.tipo+'</span><h3>'+esc(titulo(p))+'</h3><small>'+X.shortDay(p.data)+', '+esc(p.tipo||'post')+', '+num(p.salvamentos)+' salvos e '+num(p.compartilhamentos)+' envios</small>'
        +'<div class="gt-a"><button class="btn'+(on?' primary':'')+'" data-gt="post" data-id="'+esc(p.id)+'" aria-pressed="'+on+'">'+(on?'Vira anúncio':'Escolher')+'</button>'+(/^https:\/\//.test(p.link||'')?'<a class="linkbtn" href="'+esc(p.link)+'" target="_blank" rel="noopener">Ver no Instagram</a>':'')+'</div></div></article>'; }).join('')+'</div>';
    return h+'<p class="hint">'+R.n+' posts de '+X.shortDay(R.de)+' a '+X.shortDay(R.ate)+'. Média de '+R.ms.toFixed(1).replace('.',',')+' salvos e '+R.me.toFixed(1).replace('.',',')+' envios por post. Posts com menos de 3 dias ficam de fora. Post muito salvo nem sempre traz quem procura sistema: confira o tema antes. A escolha fica guardada neste aparelho.</p>'; };

  function campo(k,l,v){ return '<label for="gt-'+k+'">'+l+'<input id="gt-'+k+'" class="in" data-gtf="'+k+'" inputmode="decimal" value="'+(v==null?'':String(v).replace('.',','))+'" placeholder="preencher"></label>'; }
  function regua(){
    var L=limites(), e=S.cli&&S.conv?S.cli*S.conv/100:null, m=meta(30), c=m&&m.cpl, ok=e&&e>L.freio, mx=ok?e:L.freio*1.35, w=function(v){ return Math.min(100,v/mx*100); };
    var h='<div class="vcard"><div class="gt-m" role="img" aria-label="Alvo '+brl(L.alvo)+', freio '+brl(L.freio)+(e?', empate '+brl(e):'')+(c?', custo em 30 dias '+brl(c):'')+'"><div class="gt-z"><i class="gt-g" style="width:'+w(L.alvo)+'%"></i><i class="gt-y" style="width:'+(w(L.freio)-w(L.alvo))+'%"></i><i class="gt-r" style="flex:1"></i></div>'
      +(c&&c<=mx?'<div class="gt-now'+(w(c)>50?' esq':'')+'" style="left:'+w(c)+'%"><span>30 dias: '+brl(c)+'</span></div>':'')
      +(w(L.freio)-w(L.alvo)>=18?'<div class="gt-lb" style="left:'+w(L.alvo)+'%">alvo<b>'+brl(L.alvo)+'</b></div>':'')
      +(!ok||100-w(L.freio)>=24?'<div class="gt-lb" style="left:'+w(L.freio)+'%">freio<b>'+brl(L.freio)+'</b></div>':'')+(ok?'<div class="gt-lb e" style="left:100%">empate<b>'+brl(e)+'</b></div>':'')+'</div>'
      +'<p>Com '+brl(S.verba)+' por dia no alvo, a conta é de cerca de '+num(S.verba*30/L.alvo)+' leads em 30 dias, por '+brl(S.verba*30)+'.</p></div>';
    if(e&&!ok) h+=aviso('A conta não fecha','Com esses valores o empate é '+brl(e)+', abaixo do freio de '+brl(L.freio)+'. Um lead no limite já daria prejuízo.');
    return h+'<div class="ikpis gt-k">'+kpi('Alvo',brl(L.alvo),'é aqui que a gente mira')+kpi('Freio',brl(L.freio),'passou disso, é hora de pausar')+kpi('Empate',e?brl(e):'a calcular',e?'daqui para cima é prejuízo':'preencha a conta abaixo')+'</div>'; }
  T['gt-verba']=function(){ return cab('Quanto um lead pode custar','Calculado antes do primeiro real')+'<div id="gt-regua">'+regua()+'</div>'
    +'<div class="vcard"><h3>Faça a sua conta</h3><div class="gt-f">'+campo('verba','Verba por dia (R$)',S.verba)+campo('cli','Quanto um cliente novo deixa (R$)',S.cli)+campo('conv','De cada 100 leads, quantos viram cliente',S.conv)+'</div><p class="hint">Empate é o valor que um cliente deixa vezes a parte dos leads que vira cliente. Os valores ficam só neste aparelho e não mudam nada na Meta.</p></div>'+parcial(); };

  function linhas(E){ return [['Objetivo','Leads para o teste grátis'],['Público','Gestoras de estética, Brasil'],['Verba',brl(S.verba)+' por dia'],['Anúncios',pl(E.length,'post do perfil','posts do perfil')],['Página','Teste grátis do Belle'],['Medição','a confirmar antes de ligar']]; }
  T['gt-campanha']=function(){ var E=escolhidos(ranking()), p=E[0]&&E[0].p;
    return cab('O rascunho da campanha','Montado com as suas escolhas, ainda fora da Meta')+'<div class="gt-2"><div class="vcard"><h3>Campanha de leads</h3><dl class="gt-dl">'+linhas(E).map(function(r){ return '<div><dt>'+r[0]+'</dt><dd>'+r[1]+'</dd></div>'; }).join('')+'</dl>'
      +'<button class="btn primary" data-gt="copiar">Copiar para o agente de tráfego</button><p class="hint">Público e página são uma proposta inicial. Publicar por aqui entra depois que a medição estiver confirmada.</p></div>'
      +'<div class="vcard"><h3>Prévia</h3>'+(p?'<div class="gt-ig"><img src="logo.svg" alt="" width="32" height="32"><div><b>bellesoftware</b><small>Patrocinado</small></div></div><div class="gt-c">'+capa(p)+'</div><div class="gt-cta">Teste grátis</div>'+(E.length>1?'<p class="hint">E mais: '+E.slice(1).map(function(r){ return esc(titulo(r.p)); }).join('; ')+'.</p>':''):'<p class="empty">Escolha os posts para ver a prévia.</p>')+'<button class="linkbtn" data-act="tab" data-v="gt-posts">Trocar os posts</button></div></div>'; };

  T['gt-leitura']=function(){ var W=7, m=meta(7); if(!m||!m.gasto){ W=30; m=meta(30); }
    if(!m) return cab('Leitura','O resultado do período')+'<div class="note">Ainda não há dados da Meta para mostrar.</div>';
    var L=limites(), F=farol(m.cpl), C=(m.d.campaigns||[]).filter(function(c){ return c.spend>=1; }).map(function(c){ return {n:X.trName(c.name).title,g:+c.spend,l:+((c.raws||{}).leads)||0,c:X.trCpl(c)}; }).sort(function(a,b){ return (a.c==null)-(b.c==null)||a.c-b.c; });
    var mx=Math.max.apply(null,C.map(function(c){ return c.c||0; }).concat([L.freio*1.1]));
    return cab('Leitura dos últimos '+W+' dias',m.cpl==null?'Sem leads no período':F[0]+': '+(m.cpl<=L.alvo?'custo por lead abaixo do alvo':m.cpl<=L.freio?'custo por lead entre o alvo e o freio':'custo por lead acima do freio'))
      +'<div class="ikpis gt-k">'+kpi('Gasto',brl(m.gasto),'em '+W+' dias')+kpi('Leads',num(m.leads),'no período')+kpi('Por lead',brl(m.cpl),'o alvo é '+brl(L.alvo))+'</div>'+parcial()
      +'<div class="vcard"><h3>Custo por lead, por campanha</h3>'+C.map(function(c){ var f=farol(c.c); return '<div class="gt-r1"><div><span>'+esc(c.n)+'</span><b>'+(c.c==null?'sem lead':brl(c.c))+'</b></div><div class="gt-tr"><i class="'+f[1]+'" style="width:'+(c.c?c.c/mx*100:0)+'%"></i><s style="left:'+L.alvo/mx*100+'%"></s></div><small>'+(c.c==null?'':f[0]+'. ')+brl(c.g)+' gastos, '+pl(c.l,'lead','leads')+'</small></div>'; }).join('')+'<p class="hint">O risco marca o alvo de '+brl(L.alvo)+'. Campanha com poucos leads ainda pode mudar bastante.</p></div>'
      +'<p class="hint">Atualizado em '+X.trWhen(m.d.generated_at)+'. O custo dia a dia ainda não chega à Agenda.</p>'; };

  T['gt-decisoes']=function(){ var D=decisoes();
    return cab('Decisões para você avaliar',D.on?'Com os números dos últimos 7 dias':'As campanhas estão pausadas. Isto é para quando você religar')+parcial()
      +(D.L.length?'<div class="vcard">'+D.L.map(function(x,i){ return '<div class="gt-d"><span class="gt-no">'+(i+1)+'</span><div><h3>'+esc(frase(x,D.on))+'</h3><p>'+esc(conta(x))+'</p></div><button class="btn" data-gt="dec" data-i="'+i+'">Copiar pedido</button></div>'; }).join('')+'</div>':'<div class="note">Nenhum anúncio pede mudança agora.</div>')
      +'<p class="hint">Copie o pedido e envie ao agente de tráfego. A Agenda não aplica nada sozinha.</p>'; };

  T['gt-rotina']=function(){ var h=new Date().getDay(), D=[['seg',1,'Leitura da semana e as decisões, com o valor em reais.'],['ter',0,'Você não precisa abrir o Gerenciador.'],['qua',1,'Se nada mudou, a resposta é esperar.'],['qui',0,'Os anúncios seguem rodando.'],['sex',1,'Última leitura antes do fim de semana.']];
    return cab('A semana da campanha','Três leituras, cinco minutos cada')+'<div class="gt-w">'+D.map(function(d,i){ return '<div class="vcard'+(h===i+1?' on':'')+'"><h3>'+d[0]+(h===i+1?' <small>hoje</small>':'')+'</h3><span class="gt-tg'+(d[1]?' l':'')+'">'+(d[1]?'10h Leitura':'Nada a fazer')+'</span><p>'+d[2]+'</p></div>'; }).join('')+'</div><p class="hint">Vale para quando houver campanha no ar. A Agenda ainda não envia aviso desses horários.</p>'; };

  function resumo(){ var E=escolhidos(ranking()); return 'Rascunho de campanha (Meta Ads)\n\n'+linhas(E).map(function(r){ return r[0]+': '+r[1].replace(/\u00a0/g,' '); }).join('\n')+'\n\nPosts:\n'+E.map(function(r){ return '- '+titulo(r.p)+' ('+(r.p.link||'')+')'; }).join('\n')+'\n\nMontar pausada e me mostrar antes de ligar.'; }
  async function copiar(t){ try{ await navigator.clipboard.writeText(t); window.belleApp.toast('Copiado'); }catch(_){ window.belleApp.toast('Não consegui copiar neste navegador'); } }

  document.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('[data-gt]'); if(!b||!X) return; var a=b.dataset.gt;
    if(a==='post'){ var E=escolhidos(ranking()).map(function(r){ return r.p.id; }), i=E.indexOf(b.dataset.id);
      if(i>=0) E.splice(i,1); else if(E.length>=3){ window.belleApp.toast('Já são 3. Tire um para escolher outro.'); return; } else E.push(b.dataset.id);
      S.posts=E; guardar(); window.belleApp.rerender(); }
    if(a==='copiar') copiar(resumo());
    if(a==='dec'){ var D=decisoes(), x=D.L[+b.dataset.i]; if(x) copiar((frase(x,D.on)+'.\n\n'+conta(x)+'\n\nMe mostre antes de aplicar.').replace(/\u00a0/g,' ')); } });
  document.addEventListener('input',function(e){ var k=e.target.dataset&&e.target.dataset.gtf; if(!k) return;
    var t=e.target.value.trim(), v=parseFloat(t.replace(/\./g,'').replace(',','.')); if(v>0&&isFinite(v)) S[k]=v; else if(!t&&k!=='verba') S[k]=null; else return;
    guardar(); var r=document.getElementById('gt-regua'); if(r) r.innerHTML=regua(); });

  function faixa(v){ var n=NUMEROS.some(function(t){ return t[0]===v; }), b=function(t,on){ return '<button data-act="tab" data-v="'+t[0]+'"'+(on?' aria-current="page"':'')+'>'+t[1]+'</button>'; };
    return '<nav class="gt-nav" aria-label="Meu tráfego"><div class="gt-seg">'+b(['gt-hoje','Gestor'],!n)+b(['trafego','Números'],n)+'</div><div class="gt-tabs">'+(n?NUMEROS:GESTOR).map(function(t){ return b(t,t[0]===v); }).join('')+'</div></nav>'; }
  window.belleGestor={ telas:GESTOR, faixa:faixa, render:function(v,dados){ X=dados; return (X.carregando?'<p class="empty">Carregando os números…</p>':(T[v]||T['gt-hoje'])()); } };
})();
