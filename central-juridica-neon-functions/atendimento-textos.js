// Listas e modelos do atendimento. São ponto de partida: o advogado revisa antes de usar.
const CASE_FILES = {
  'Trabalhista': ['RG e CPF', 'Comprovante de residência', 'CTPS', 'Contrato de trabalho', 'Holerites', 'Controles de ponto', 'Termo de rescisão', 'Extrato do FGTS', 'Mensagens e e-mails', 'Lista de testemunhas'],
  'Consumidor': ['RG e CPF', 'Comprovante de residência', 'Nota fiscal ou contrato', 'Comprovantes de pagamento', 'Protocolos de reclamação', 'Fotos ou vídeos', 'Mensagens e e-mails'],
  'Cível': ['RG e CPF', 'Comprovante de residência', 'Contrato', 'Comprovantes de pagamento', 'Notificações', 'Mensagens e e-mails', 'Lista de testemunhas'],
  'Empresarial': ['Contrato social', 'Cartão CNPJ', 'RG e CPF do representante', 'Contrato', 'Notas fiscais', 'Comprovantes de pagamento', 'Notificações', 'Mensagens e e-mails'],
  'Obra e construção': ['RG e CPF ou contrato social', 'Contrato da obra e aditivos', 'Projetos e revisões', 'ART ou RRT', 'Orçamento e cronograma', 'Medições e notas fiscais', 'Diário de obra', 'Fotos datadas', 'Notificações', 'Laudos'],
  'Família e sucessões': ['RG e CPF', 'Comprovante de residência', 'Certidão de casamento ou de nascimento', 'Certidão de nascimento dos filhos', 'Comprovantes de renda', 'Comprovantes de gastos dos filhos', 'Documentos dos bens', 'Certidão de óbito, se for inventário', 'Mensagens e e-mails'],
  'Previdenciário': ['RG e CPF', 'Comprovante de residência', 'CTPS', 'Extrato do CNIS', 'Carta de concessão ou de indeferimento', 'Processo administrativo do INSS', 'Laudos e exames', 'Receitas e atestados', 'PPP, se houver atividade especial'],
  'Todos os casos': ['Procuração assinada', 'Contrato de honorários assinado']
};

const CASE_QUESTIONS = {
  'Trabalhista': ['Data de admissão e de saída', 'Função e tarefas reais', 'Salário e pagamentos por fora', 'Horário, intervalo e folgas', 'Motivo e forma da saída', 'Verbas recebidas na rescisão', 'Testemunhas e contato'],
  'Consumidor': ['O que foi comprado ou contratado, quando e por quanto', 'O que deu errado e em que data', 'Reclamações feitas e protocolos', 'Resposta da empresa', 'Prejuízo e comprovantes'],
  'Cível': ['Relação com a outra parte', 'O que foi combinado e como está provado', 'O que foi descumprido e em que data', 'Tentativas de solução', 'Prejuízo e comprovantes'],
  'Empresarial': ['Quem representa a empresa e com que poderes', 'Contrato envolvido e valores', 'Descumprimento e data', 'Notificações enviadas ou recebidas', 'Impacto no negócio'],
  'Obra e construção': ['Papel do cliente na obra', 'Objeto, preço e prazo do contrato', 'Aditivos e serviços extras', 'Medições pagas e pendentes', 'Problema técnico e desde quando', 'Existe laudo ou diário de obra', 'Obra em andamento ou entregue, e em que data'],
  'Família e sucessões': ['Estado civil, regime de bens e datas', 'Filhos, idades e com quem moram', 'Renda de cada um', 'Bens e dívidas', 'O que já foi combinado', 'Há urgência ou risco para alguém'],
  'Previdenciário': ['Qual benefício e número do pedido', 'Datas do pedido e da resposta do INSS', 'Motivo da negativa', 'Histórico de trabalho e contribuições', 'Doença ou limitação e desde quando', 'Tratamentos e perícias já feitas'],
  'Todos os casos': ['Há prazo correndo, intimação ou audiência marcada', 'Já houve outro processo ou advogado no caso', 'O que o cliente espera conseguir']
};

const SPECIAL_POWERS = ['receber citação', 'confessar', 'reconhecer a procedência do pedido', 'transigir', 'desistir', 'renunciar ao direito sobre o qual se funda a ação', 'receber', 'dar quitação', 'firmar compromisso', 'assinar declaração de hipossuficiência econômica'];

const fillIn = (value, label) => String(value ?? '').trim() || `[PREENCHER: ${label}]`;
const joinList = items => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;

function partyText(d) {
  if (d.kind === 'Empresa') return `${fillIn(d.name, 'razão social')}, inscrita no CNPJ sob o nº ${fillIn(d.document, 'CNPJ')}, com sede em ${fillIn(d.address, 'endereço')}, representada por ${fillIn(d.representative, 'representante e CPF')}`;
  return `${fillIn(d.name, 'nome')}, ${fillIn(d.nationality, 'nacionalidade')}, ${fillIn(d.maritalStatus, 'estado civil')}, ${fillIn(d.profession, 'profissão')}, inscrito(a) no CPF sob o nº ${fillIn(d.document, 'CPF')}, residente em ${fillIn(d.address, 'endereço')}`;
}

const signature = (d, names) => [{ p: `${fillIn(d.city, 'cidade')}, ${fillIn(d.dateText, 'data')}.` }, ...names.flatMap(n => [{ p: '\n______________________________________', center: true }, { p: n, center: true }])];

function powerOfAttorney(d) {
  return [
    { h: 'PROCURAÇÃO', center: true },
    { p: `OUTORGANTE: ${partyText(d)}.` },
    { p: `OUTORGADO(S): ${fillIn(d.lawyers, 'advogados e OAB')}, com endereço profissional em ${fillIn(d.officeAddress, 'endereço do escritório')} e correio eletrônico ${fillIn(d.officeEmail, 'e-mail')}.` },
    { p: `PODERES: os da procuração geral para o foro, para atuar em conjunto ou separadamente em ${fillIn(d.object, 'finalidade')}${d.opponent ? `, em face de ${d.opponent}` : ''}, em qualquer juízo, instância ou órgão administrativo.` },
    { p: d.powers.length ? `PODERES ESPECIAIS (CPC, art. 105): ${joinList(d.powers)}.` : 'Esta procuração não confere os poderes especiais do art. 105 do Código de Processo Civil.' },
    { p: d.substitution ? 'É permitido o substabelecimento, com ou sem reserva de poderes.' : 'O substabelecimento depende de autorização escrita do outorgante.' },
    ...signature(d, [fillIn(d.name, 'nome')])
  ];
}

function feeAgreement(d) {
  const pay = [];
  if (d.fixedFee) pay.push(`valor fixo de R$ ${d.fixedFee}, pago da seguinte forma: ${fillIn(d.payment, 'forma e vencimentos')}`);
  if (d.successFee) pay.push(`${d.successFee}% sobre o proveito econômico efetivamente obtido pelo contratante, devidos quando e na medida do recebimento`);
  const clauses = [
    ['OBJETO', `O contratado prestará serviços advocatícios em ${fillIn(d.object, 'objeto')}${d.opponent ? `, em face de ${d.opponent}` : ''}.`],
    ['EXTENSÃO', d.scope.length ? `O serviço abrange: ${joinList(d.scope)}. Qualquer outra medida depende de ajuste escrito.` : `O serviço abrange ${fillIn('', 'fases incluídas')}. Qualquer outra medida depende de ajuste escrito.`],
    ['HONORÁRIOS', pay.length ? `O contratante pagará: ${pay.join('; e ')}.` : `O contratante pagará ${fillIn('', 'honorários')}.`],
    ['ACORDO', `Em caso de acordo, ${fillIn(d.settlement, 'como ficam os honorários')}.`],
    ['SUCUMBÊNCIA', 'Os honorários de sucumbência pertencem ao advogado e não se confundem com os contratados. Somados aos honorários de êxito, não podem superar a vantagem obtida pelo contratante.'],
    ['DESPESAS', `Custas, perícias, deslocamentos e demais despesas correm por conta do contratante, ${fillIn(d.expenses, 'com ou sem aprovação prévia e limite')}.`],
    ['DEVERES', 'O contratado atuará com zelo e manterá o contratante informado, sem garantia de resultado. O contratante entregará informações e documentos verdadeiros e completos, no prazo pedido.'],
    ['ENCERRAMENTO', `O contrato pode ser encerrado por qualquer das partes, por escrito. Nesse caso, ${fillIn(d.termination, 'honorários proporcionais ao trabalho feito')}.`],
    ['DADOS PESSOAIS', 'Os dados e documentos do contratante serão usados para a prestação do serviço e para o cumprimento de obrigações legais, com sigilo profissional.'],
    ['FORO', `Fica eleito o foro de ${fillIn(d.forum, 'comarca')}, ressalvada competência legal diversa.`]
  ];
  return [
    { h: 'CONTRATO DE HONORÁRIOS ADVOCATÍCIOS', center: true },
    { p: `CONTRATANTE: ${partyText(d)}.` },
    { p: `CONTRATADO(S): ${fillIn(d.lawyers, 'advogados e OAB')}, com endereço profissional em ${fillIn(d.officeAddress, 'endereço do escritório')}.` },
    ...clauses.flatMap(([title, text], i) => [{ h: `CLÁUSULA ${i + 1}ª: ${title}` }, { p: text }]),
    ...signature(d, [`${fillIn(d.name, 'nome')} (contratante)`, `${fillIn(d.lawyers, 'advogados e OAB')} (contratado)`])
  ];
}

function interviewRecord(d) {
  return [
    { h: 'ATA DA PRIMEIRA CONSULTA', center: true },
    { p: `Cliente: ${fillIn(d.name, 'nome')}\nContato: ${d.contact || 'não informado'}\nOutra parte: ${d.opponent || 'não informada'}\nÁrea: ${d.area}\nData: ${fillIn(d.dateText, 'data')}\nRegistrado por: ${fillIn(d.author, 'responsável')}` },
    { h: 'Relato do cliente' }, { p: fillIn(d.story, 'relato') },
    { h: 'Perguntas do roteiro' }, { table: [['Pergunta', 'Resposta'], ...d.answers.map(([q, a]) => [q, a || 'Não respondida'])] },
    { h: 'Documentos pedidos' }, { p: d.documents.length ? d.documents.join('\n') : 'Nenhum.' },
    { h: 'Próximos passos' }, { p: d.next || 'A definir.' },
    { p: 'O relato é a versão do cliente e ainda não foi conferido com documentos. O cliente foi informado deste registro.' }
  ];
}

const cleanItem = item => String(item).replace(/[[\]\\/\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
function caseFileName(item, original) {
  const name = String(original).replace(/[\\/\u0000-\u001f]/g, '-'), dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot) : '', prefix = `[${cleanItem(item)}] `;
  return prefix + (dot > 0 ? name.slice(0, dot) : name).slice(0, 200 - prefix.length - ext.length) + ext;
}
function caseFileStatus(items, documents) {
  const label = name => /^\[([^\]]+)\] /.exec(name)?.[1];
  const found = documents.map(d => ({ ...d, item: label(d.name) }));
  const list = items.map(item => ({ item, documents: found.filter(d => d.item === item) }));
  return { list, missing: list.filter(x => !x.documents.length).map(x => x.item), other: found.filter(d => !items.includes(d.item)) };
}
function missingMessage(name, items) {
  return `Olá, ${String(name || '').trim().split(/\s+/)[0] || 'tudo bem'}! Para seguir com o seu caso, ainda ${items.length === 1 ? 'falta este documento' : 'faltam estes documentos'}:\n${items.map(i => `• ${i}`).join('\n')}\n\nPode enviar foto legível ou PDF. Se não tiver algum, me avise.`;
}
function whatsappLink(phone, text) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!String(phone).trim().startsWith('+') && (digits.length === 10 || digits.length === 11) && !digits.startsWith('0')) digits = `55${digits}`;
  return digits.length >= 11 && digits.length <= 15 && !digits.startsWith('0') ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null;
}
