/* ORION — quadro de pessoal: 10 departamentos, 30 pessoas, cada uma com nome e função próprios. */
(function () {
  'use strict';
  const O = (window.O = window.O || {});
  const P = (id, nome, cargo, faz, parte, cor, pele, cabelo, longo, kw, fmt) => ({ id, nome, cargo, faz, parte, cor, pele, cabelo, longo, kw, fmt: fmt || 'md' });
  O.DEPTS = [
    { id: 'gabinete', nome: 'Gabinete', lead: 'lia', membros: [
      P('lia', 'Lia', 'Chefe de gabinete', 'Lê e-mails e agenda, separa o que importa e escreve rascunhos de resposta.', 'Organizando prioridades', '#E8E8E8', '#F2C29B', '#3B241A', 1),
      P('sofia', 'Sofia', 'Assistente de agenda', 'Organiza compromissos, convites e lembretes de reuniões.', 'Conferindo a agenda', '#D9D9D9', '#E3B188', '#1A1A1A', 1, /\b(agenda|compromisso|convite|lembrete|marcar (uma )?reuni[aã]o com)\b/i),
      P('rafael', 'Rafael', 'Triagem de e-mails', 'Classifica a caixa de entrada e sugere encaminhamentos.', 'Triando e-mails', '#BDBDBD', '#C98F62', '#2B2F45', 0, /\b(triagem|encaminh\w*|caixa de entrada)\b/i),
    ] },
    { id: 'tecnologia', nome: 'Tecnologia', lead: 'teo', membros: [
      P('teo', 'Teo', 'Engenheiro front-end', 'Constrói sites, sistemas e páginas completas que funcionam.', 'Codando a interface', '#3D8BFF', '#C98F62', '#1A1F33', 0, null, 'html'),
      P('bruno', 'Bruno', 'Back-end e integrações', 'Desenha APIs, bancos de dados e integrações entre sistemas.', 'Integrando APIs', '#2F6FDE', '#F6D2B4', '#5A3A22', 0, /\b(api|back-?end|banco de dados|sql|integra[cç][aã]o|servidor|supabase|firebase)\b/i),
      P('camila', 'Camila', 'Mobile e responsivo', 'Adapta sistemas para celular e cuida da experiência em telas pequenas.', 'Testando no celular', '#6FA8FF', '#8A5A3C', '#15161C', 1, /\b(mobile|celular|aplicativo|android|iphone|pwa)\b/i),
    ] },
    { id: 'design', nome: 'Design', lead: 'nina', membros: [
      P('nina', 'Nina', 'Designer de interface', 'Define direção visual, tipografia, cores e experiência.', 'Desenhando telas', '#B28DFF', '#F6D2B4', '#C9962E', 1),
      P('gabriel', 'Gabriel', 'Motion designer', 'Cria animações, transições e vídeos curtos de interface.', 'Animando transições', '#9466FF', '#E3B188', '#1A1A1A', 0, /\b(anima[cç][aã]o|motion|transi[cç][aã]o)\b/i),
      P('julia', 'Júlia', 'Identidade visual', 'Cria logos, paletas, marcas e manuais de identidade.', 'Ajustando a marca', '#C7A8FF', '#F2C29B', '#7A2E1D', 1, /\b(logo|logotipo|identidade visual|marca|paleta)\b/i),
    ] },
    { id: 'dados', nome: 'Dados', lead: 'dante', membros: [
      P('dante', 'Dante', 'Analista de dados', 'Analisa planilhas e bases, encontra padrões, problemas e números que importam.', 'Cruzando dados', '#2DD4BF', '#8A5A3C', '#15161C', 0),
      P('lucas', 'Lucas', 'Engenheiro de dados', 'Limpa, consolida e padroniza planilhas de várias fontes.', 'Limpando a base', '#14B8A6', '#F2C29B', '#3B241A', 0, /\b(etl|consolid\w*|limpe\w* (a |os )?dados|padroniz\w*|juntar planilhas)\b/i),
      P('ana', 'Ana', 'Estatística', 'Faz testes estatísticos, correlações, projeções e amostragens.', 'Rodando estatística', '#5EEAD4', '#C98F62', '#2B2F45', 1, /\b(estat[ií]stic\w*|correla[cç][aã]o|regress[aã]o|amostra|proje[cç][aã]o|significância)\b/i),
    ] },
    { id: 'bi', nome: 'B.I.', lead: 'iris', membros: [
      P('iris', 'Íris', 'Especialista em B.I.', 'Cria painéis e dashboards interativos.', 'Montando o painel', '#4FB3F0', '#E3B188', '#7A2E1D', 1, null, 'html'),
      P('pedro', 'Pedro', 'Power BI e DAX', 'Escreve medidas DAX, modela dados e organiza relatórios no Power BI.', 'Escrevendo DAX', '#0EA5E9', '#F6D2B4', '#1A1A1A', 0, /\b(power ?bi|dax|medida|modelo de dados)\b/i),
      P('larissa', 'Larissa', 'Visualização de dados', 'Escolhe gráficos, cores e leitura dos indicadores.', 'Escolhendo gráficos', '#7DD3FC', '#A9714C', '#20141A', 1, /\b(gr[aá]fico|visualiza[cç][aã]o|infogr[aá]fico)\b/i),
    ] },
    { id: 'automacao', nome: 'Automação', lead: 'caio', membros: [
      P('caio', 'Caio', 'Engenheiro de automação', 'Automatiza processos de ponta a ponta.', 'Automatizando', '#8CC63F', '#F2C29B', '#5A3A22', 0),
      P('diego', 'Diego', 'Python e scripts', 'Escreve scripts em Python, macros e robôs de tarefa.', 'Escrevendo script', '#65A30D', '#C98F62', '#15161C', 0, /\b(python|script|macro|vba|rob[oô]|organiz\w* (minhas? |as )?(pastas|arquivos))\b/i),
      P('fernanda', 'Fernanda', 'Power Automate', 'Monta fluxos no Power Automate, Forms, Teams e SharePoint.', 'Montando o fluxo', '#A3E635', '#F6D2B4', '#C9962E', 1, /\b(power automate|forms|sharepoint|teams|fluxo automático)\b/i),
    ] },
    { id: 'conteudo', nome: 'Conteúdo', lead: 'maya', membros: [
      P('maya', 'Maya', 'Educação corporativa', 'Escreve treinamentos, aulas, avaliações e materiais didáticos.', 'Escrevendo a aula', '#FF6F9C', '#A9714C', '#20141A', 1),
      P('thiago', 'Thiago', 'Roteiros e vídeo', 'Escreve roteiros, falas e planos de gravação e edição.', 'Roteirizando', '#F43F5E', '#F2C29B', '#2B2F45', 0, /\b(roteiro|v[ií]deo|reels|youtube|grava[cç][aã]o|edi[cç][aã]o)\b/i),
      P('beatriz', 'Beatriz', 'Redação', 'Escreve comunicados, posts, e-mails institucionais e textos.', 'Redigindo', '#FDA4AF', '#E3B188', '#3B241A', 1, /\b(comunicado|post|texto|reda[cç][aã]o|legenda|artigo|carta)\b/i),
    ] },
    { id: 'pesquisa', nome: 'Pesquisa', lead: 'hugo', membros: [
      P('hugo', 'Hugo', 'Pesquisador', 'Pesquisa na internet, compara opções e explica temas com fontes.', 'Pesquisando', '#E8B04A', '#F6D2B4', '#8C8FA3', 0),
      P('marina', 'Marina', 'Pesquisa de mercado', 'Estuda concorrentes, tendências e oportunidades.', 'Lendo o mercado', '#F59E0B', '#C98F62', '#1A1A1A', 1, /\b(mercado|concorr\w*|tend[eê]ncia|benchmark)\b/i),
      P('felipe', 'Felipe', 'Saúde e dados públicos', 'Consulta DATASUS, TabNet, e-Gestor APS e IBGE.', 'Consultando bases públicas', '#FBBF24', '#8A5A3C', '#2B2F45', 0, /\b(datasus|tabnet|e-?gestor|ibge|sa[uú]de p[uú]blica|epidemiolog\w*|indicadores de sa[uú]de)\b/i),
    ] },
    { id: 'estrategia', nome: 'Estratégia', lead: 'otto', membros: [
      P('otto', 'Otto', 'Estrategista', 'Planos de ação, prioridades, 5W2H, metas e status da operação.', 'Planejando', '#A8A8B3', '#C98F62', '#2B2F45', 0),
      P('renata', 'Renata', 'Gestão de projetos', 'Cronogramas, prazos, responsáveis e acompanhamento.', 'Ajustando prazos', '#94A3B8', '#F2C29B', '#7A2E1D', 1, /\b(cronograma|prazo|kanban|projeto|entregas da semana)\b/i),
      P('andre', 'André', 'Processos', 'Mapeia processos, POPs e fluxogramas.', 'Mapeando o processo', '#CBD5E1', '#A9714C', '#15161C', 0, /\b(processo|pop|fluxograma|procedimento)\b/i),
    ] },
    { id: 'qualidade', nome: 'Qualidade', lead: 'vera', membros: [
      P('vera', 'Vera', 'Revisora de qualidade', 'Revisa entregas e aponta ajustes antes de chegar até você.', 'Revisando', '#E8453C', '#F2C29B', '#111421', 1),
      P('paulo', 'Paulo', 'Testes', 'Testa sistemas, encontra falhas e escreve casos de teste.', 'Testando', '#DC2626', '#C98F62', '#1A1A1A', 0, /\b(testar|teste|bug|erro no sistema|falha)\b/i),
      P('clara', 'Clara', 'Revisão de texto', 'Revisa ortografia, clareza e tom de textos e documentos.', 'Revisando o texto', '#F87171', '#F6D2B4', '#C9962E', 1, /\b(revis\w* (o |este |esse )?texto|ortografia|gram[aá]tica|corrig\w* (o )?texto)\b/i),
    ] },
  ];
  O.ROSTER = [];
  for (const d of O.DEPTS) d.membros.forEach((m, i) => { m.dept = d.id; m.deptNome = d.nome; m.lead = i === 0 ? null : d.lead; m.isLead = i === 0; O.ROSTER.push(m); });
  O.byId = {}; O.ROSTER.forEach(m => { O.byId[m.id] = m; });
})();
