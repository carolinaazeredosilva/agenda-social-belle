/* Configuração pública do site (estas chaves são feitas para ficar no navegador; o acesso é protegido por login e regras no Supabase). */
(function(){
/* Planilhas mensais, da mais nova para a mais antiga.
   JANEIRO 2027: quando a planilha existir, cole o id dela entre as aspas abaixo (é o trecho entre /d/ e /edit no link)
   e deixe a planilha como "Qualquer pessoa com o link: Leitor". Enquanto estiver vazio, o app segue usando Dezembro. */
const JANEIRO_2027='1fDMTBjZkeIehBU6OYtxUYHcBn9XzGW3CAUpHfeBMoX0';
const DEZEMBRO_2026='1RFwjDGnIlmnaEQgu3hLn1FmTnQ50RIFIH0mNErorILM';
const NOVEMBRO_2026='1iEN3AKjzzQcGcVVFjm1qB5kxCizmHHLOxRk-wo2tCz4';
const MESES=[JANEIRO_2027,DEZEMBRO_2026,NOVEMBRO_2026].filter(Boolean);
window.BELLE_CONFIG={
  SUPABASE_URL:'https://bthjozkfxppgvkzwfabh.supabase.co',
  SUPABASE_KEY:'sb_publishable_Q5Uk0cz8oL-nmiKybi5gVQ_fBKu9PBe',
  EMAIL:'carolinaazeredosilva@gmail.com',
  GOOGLE_CLIENT_ID:'128852705605-g2busj6kf3ief342un6ti1a53e58sis1.apps.googleusercontent.com',
  /* Nome no "Bom dia, ..." de cada pessoa que entra (e-mail em minúsculas). */
  NOMES:{'carolinaazeredosilva@gmail.com':'Carolina','mariocesarseibel@gmail.com':'Mário'},
  AVISO_MIN:5,
  WHATSAPP:'https://wa.me/551132305180',
  /* Uma planilha por mês (lista MESES acima). Para um mês novo, crie a constante dele no topo e coloque no começo de MESES. */
  PLANILHA:MESES[0],
  PLANILHAS:MESES,
  /* Nomes das abas da planilha. Se renomear uma aba, mude aqui. */
  ABA_FEED:'Calendário',
  ABA_STORIES:'Stories'
};
})();
