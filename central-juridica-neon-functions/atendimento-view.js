// Tela "Atendimento": pasta do cliente, contrato e procuração, ata e atualização de débito. Anexado ao app.js por build.mjs.
// Nada aqui cria tabela: o que é salvo vira documento do processo, com a cifra, a auditoria e a cópia que já existem.
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const CASE_LIST_NAME = 'Lista de documentos do caso.txt';
const OFFICE_FIELDS = ['officeName', 'officePhone', 'lawyers', 'officeAddress', 'officeEmail', 'city'];
function officeData() { try { return JSON.parse(localStorage.getItem('central-escritorio') || '{}') || {}; } catch { return {}; } }
// Sem nome do escritório não há timbre: contato solto no topo pareceria erro.
const letterheadOf = office => office.officeName ? { name: office.officeName, lines: [office.officeAddress, office.officePhone, office.officeEmail] } : null;
const bytesToBase64 = bytes => fileToBase64(new Blob([bytes]));
const canSaveDocuments = () => state.session?.role !== 'auditor';
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const todayText = () => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'long' }).format(new Date());
const percent = (value, digits = 6) => `${value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;

function parseMoney(text) {
  const s = String(text || '').replace(/[R$\s]/g, '');
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(s)) return null;
  return Number(s.replace(/\./g, '').replace(',', '.'));
}

async function saveCaseDocument(processId, name, mimeType, bytes) {
  return api('/api/documents', { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify({ name, processId, mimeType, contentBase64: await bytesToBase64(bytes) }) });
}
function downloadBytes(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: DOCX_MIME }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function deliverDocx(processId, title, blocks) {
  const name = `${title} ${todayIso()}.docx`, bytes = docxFile(blocks, letterheadOf(officeData()));
  if (processId && canSaveDocuments()) await saveCaseDocument(processId, name, DOCX_MIME, bytes);
  downloadBytes(name, bytes);
}

const caseTypeSelect = area => `<select name="area" id="caseArea">${Object.keys(CASE_FILES).filter(k => k !== 'Todos os casos').map(k => `<option ${k === area ? 'selected' : ''}>${k}</option>`).join('')}</select>`;

async function renderAtendimento(selected = state.caseProcess) {
  await refreshCore();
  const process = state.processes.find(p => p.id === selected) || state.processes[0] || null;
  state.caseProcess = process?.id;
  content.innerHTML = `<div class="toolbar"><label>Processo ou caso<select id="caseProcess">${state.processes.map(p => `<option value="${esc(p.id)}" ${p.id === process?.id ? 'selected' : ''}>${esc(p.title)} · ${esc(p.clientName || '')}</option>`).join('') || '<option value="">Nenhum cadastrado</option>'}</select></label></div>
    <div class="grid stats">
      <button class="secondary" id="caseInterview" ${process ? '' : 'disabled'}>Ata da primeira consulta</button>
      <button class="secondary" id="caseContract" ${process ? '' : 'disabled'}>Contrato e procuração</button>
      <button class="secondary" id="caseDebt">Atualizar débito</button>
    </div>
    <div class="panel" id="casePanel">${process ? '<p class="muted">Carregando a pasta…</p>' : '<p>Cadastre um cliente e um processo para montar a pasta. A atualização de débito já pode ser usada.</p>'}</div>`;
  $('#caseProcess').onchange = e => renderAtendimento(e.target.value);
  $('#caseDebt').onclick = () => openDebt(process);
  if (!process) return;
  const client = state.clients.find(c => c.id === process.clientId) || { name: process.clientName || '' };
  $('#caseInterview').onclick = () => openInterview(process, client);
  $('#caseContract').onclick = () => openContract(process, client);
  await renderCaseFile(process, client);
}

async function renderCaseFile(process, client) {
  const { documents } = await api(`/api/documents?processId=${encodeURIComponent(process.id)}`);
  const saved = documents.filter(d => d.name === CASE_LIST_NAME).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  let items = [...(CASE_FILES[process.area] || CASE_FILES['Cível']), ...CASE_FILES['Todos os casos']];
  if (saved) {
    const response = await fetch(`/api/documents/${encodeURIComponent(saved.id)}/content`, { credentials: 'same-origin' });
    if (!response.ok) throw new Error('Não consegui abrir a lista salva deste caso.');
    items = (await response.text()).split('\n').slice(1).map(cleanItem).filter(Boolean);
  }
  if (state.caseProcess !== process.id || !$('#casePanel')) return;
  const status = caseFileStatus(items, documents.filter(d => d.name !== CASE_LIST_NAME && !d.name.startsWith(EXAM_PREFIX)));
  const write = canSaveDocuments(), message = missingMessage(client.name, status.missing), link = whatsappLink(client.phone, message);
  const docLink = d => `<a class="action-link" href="/api/documents/${encodeURIComponent(d.id)}/content">${esc(d.name.replace(/^\[[^\]]+\] /, ''))}</a>`;
  $('#casePanel').innerHTML = `<div class="toolbar"><h3>Pasta de ${esc(client.name)}</h3><span class="badge ${status.missing.length ? 'mid' : 'low'}">${items.length - status.missing.length} de ${items.length} recebidos</span></div>
    <div class="list">${status.list.map((x, i) => `<div class="list-item"><strong>${esc(x.item)}</strong>${x.documents.length ? x.documents.map(docLink).join('<br>') : '<small>Falta</small>'}${write ? `<label>${x.documents.length ? 'Juntar outro arquivo' : 'Juntar arquivo'}<input type="file" class="case-file" data-index="${i}" accept=".pdf,.docx,.xlsx,.txt,.jpg,.jpeg,.png"></label>` : ''}</div>`).join('')}</div>
    ${status.other.length ? `<h3>Outros documentos do processo</h3><p>${status.other.map(docLink).join('<br>')}</p>` : ''}
    ${write ? '<p><button class="secondary" id="caseList">Ajustar a lista deste caso</button></p>' : ''}
    ${status.missing.length ? `<h3>Mensagem pedindo só o que falta</h3><textarea id="caseMessage" rows="9">${esc(message)}</textarea><div class="toolbar-actions"><button class="primary" id="caseCopy">Copiar mensagem</button>${link ? '<button class="secondary" id="caseWhats">Abrir no WhatsApp</button>' : ''}</div>${link ? '' : '<p class="muted">Cadastre o telefone do cliente com DDD para abrir direto no WhatsApp.</p>'}` : '<p><strong>Pasta completa.</strong></p>'}`;
  $$('.case-file').forEach(input => { input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { input.value = ''; return toast('Arquivo excede 10 MB.'); }
    input.disabled = true;
    try {
      const result = await saveCaseDocument(process.id, caseFileName(items[Number(input.dataset.index)], file.name), mimeForFile(file), file);
      toast(result.duplicate ? 'Este arquivo já está neste processo, em outro item ou no mesmo.' : 'Documento guardado.');
      await renderCaseFile(process, client);
    } catch (error) { toast(error.message); input.disabled = false; input.value = ''; }
  }; });
  if ($('#caseList')) $('#caseList').onclick = () => openCaseList(process, client, items);
  if ($('#caseCopy')) $('#caseCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#caseMessage').value); toast('Mensagem copiada.'); } catch { $('#caseMessage').select(); toast('Selecionei o texto. Copie pelo menu do aparelho.'); } };
  if ($('#caseWhats')) $('#caseWhats').onclick = () => window.open(whatsappLink(client.phone, $('#caseMessage').value), '_blank', 'noopener');
}

function openCaseList(process, client, items) {
  openModal('Lista de documentos do caso', `<label>Ponto de partida${caseTypeSelect(process.area)}</label><label>Um documento por linha<textarea name="items" id="caseItems" rows="14">${esc(items.join('\n'))}</textarea></label><p class="muted">Vale só para este caso. Mudar o nome de um item solta os arquivos já juntados a ele, que passam a aparecer em "Outros documentos".</p>`, async fd => {
    const list = [...new Set(String(fd.get('items')).split('\n').map(cleanItem).filter(Boolean))];
    if (!list.length) throw new Error('Deixe ao menos um documento na lista.');
    await saveCaseDocument(process.id, CASE_LIST_NAME, 'text/plain', new TextEncoder().encode([`Lista salva em ${new Date().toISOString()}`, ...list].join('\n')));
    toast('Lista do caso salva.');
    await renderCaseFile(process, client);
  }, 'Salvar lista');
  $('#caseArea').onchange = e => { $('#caseItems').value = [...CASE_FILES[e.target.value], ...CASE_FILES['Todos os casos']].join('\n'); };
}

function openInterview(process, client) {
  const questions = area => [...(CASE_QUESTIONS[area] || CASE_QUESTIONS['Cível']), ...CASE_QUESTIONS['Todos os casos']];
  const fields = area => questions(area).map((q, i) => `<label class="wide">${esc(q)}<textarea name="q${i}" rows="2"></textarea></label>`).join('');
  const start = CASE_QUESTIONS[process.area] ? process.area : 'Cível';
  openModal('Ata da primeira consulta', `<div class="form-grid"><label class="wide">Roteiro${caseTypeSelect(start)}</label><label class="wide">Outra parte<input name="opponent"></label><label class="wide">Relato do cliente<textarea name="story" required></textarea></label></div><div class="form-grid" id="caseQuestions">${fields(start)}</div><div class="form-grid"><label class="wide">Documentos pedidos, um por linha<textarea name="documents"></textarea></label><label class="wide">Próximos passos<textarea name="next"></textarea></label></div>`, async fd => {
    const area = fd.get('area');
    await deliverDocx(process.id, 'Ata da primeira consulta', interviewRecord({
      name: client.name, contact: [client.phone, client.email].filter(Boolean).join(' · '), opponent: fd.get('opponent'), area, dateText: todayText(), author: state.session?.name || state.session?.username,
      story: fd.get('story'), answers: questions(area).map((q, i) => [q, String(fd.get(`q${i}`) || '').trim()]), documents: String(fd.get('documents')).split('\n').map(s => s.trim()).filter(Boolean), next: fd.get('next')
    }));
    toast('Ata guardada no processo.');
    await renderCaseFile(process, client);
  }, 'Gerar ata');
  $('#caseArea').onchange = e => {
    if ([...$('#caseQuestions').querySelectorAll('textarea')].some(t => t.value.trim()) && !confirm('Trocar o roteiro apaga as respostas já escritas. Trocar?')) { e.target.value = $('#caseQuestions').dataset.area || start; return; }
    $('#caseQuestions').dataset.area = e.target.value; $('#caseQuestions').innerHTML = fields(e.target.value);
  };
}

function openContract(process, client) {
  const office = officeData();
  const input = (name, label, value = '', extra = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
  const checks = (name, values) => `<div class="wide">${values.map(v => `<label class="check-line"><input type="checkbox" name="${name}" value="${esc(v)}"> ${esc(v)}</label>`).join('')}</div>`;
  openModal('Contrato e procuração', `<div class="form-grid">
    <label class="wide">Gerar<select name="what"><option value="both">Contrato e procuração</option><option value="contract">Só o contrato</option><option value="power">Só a procuração</option></select></label>
    <p class="wide"><strong>Cliente</strong></p>
    <label>Tipo<select name="kind"><option ${client.type === 'Pessoa física' ? 'selected' : ''}>Pessoa física</option><option ${client.type === 'Pessoa física' ? '' : 'selected'}>Empresa</option></select></label>
    ${input('name', 'Nome ou razão social', client.name)}${input('document', 'CPF ou CNPJ', '', 'inputmode="numeric"')}${input('address', 'Endereço completo')}${input('nationality', 'Nacionalidade (pessoa física)')}${input('maritalStatus', 'Estado civil (pessoa física)')}${input('profession', 'Profissão (pessoa física)')}${input('representative', 'Representante e CPF (empresa)')}
    <p class="wide"><strong>Serviço</strong></p>
    <label class="wide">Objeto<textarea name="object" rows="2">${esc(process.title)}</textarea></label>${input('opponent', 'Outra parte')}${input('forum', 'Foro do contrato')}
    <p class="wide"><strong>O contrato abrange</strong></p>${checks('scope', ['negociação extrajudicial', 'primeira instância', 'recursos', 'cumprimento de sentença', 'consultoria'])}
    ${input('fixedFee', 'Honorário fixo (R$)', '', 'placeholder="3.500,00"')}${input('payment', 'Forma e vencimentos')}${input('successFee', 'Êxito (%)', '', 'inputmode="decimal"')}${input('settlement', 'Honorários se houver acordo')}${input('expenses', 'Regra das despesas', '', 'placeholder="com aprovação prévia acima de R$ 200,00"')}${input('termination', 'Honorários se o contrato acabar antes')}
    <p class="wide"><strong>Poderes especiais da procuração</strong><br><span class="muted">Marque só o que o cliente autorizou.</span></p>${checks('powers', SPECIAL_POWERS)}
    <label class="check-line wide"><input type="checkbox" name="substitution"> Permitir substabelecimento</label>
    <p class="wide"><strong>Escritório</strong><br><span class="muted">Fica lembrado só neste aparelho e vira o timbre de todos os documentos em Word.</span></p>
    ${input('officeName', 'Nome do escritório no timbre', office.officeName, 'maxlength="80"')}${input('officePhone', 'Telefone no timbre', office.officePhone)}    <label class="wide">Advogados e OAB<textarea name="lawyers" rows="2">${esc(office.lawyers || '')}</textarea></label>${input('officeAddress', 'Endereço', office.officeAddress)}${input('officeEmail', 'E-mail', office.officeEmail)}${input('city', 'Cidade da assinatura', office.city)}
    <p class="muted wide">O que ficar em branco sai realçado no Word. Os dados do cliente ficam só no documento gerado. Revise antes de assinar.</p></div>`, async fd => {
    const d = { ...Object.fromEntries(fd), scope: fd.getAll('scope'), powers: fd.getAll('powers'), substitution: fd.has('substitution'), dateText: todayText() };
    if (d.fixedFee && parseMoney(d.fixedFee) === null) throw new Error('Escreva o honorário fixo assim: 3.500,00.');
    if (d.fixedFee) d.fixedFee = parseMoney(d.fixedFee).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (d.successFee && !(Number(d.successFee.replace(',', '.')) > 0 && Number(d.successFee.replace(',', '.')) <= 100)) throw new Error('Percentual de êxito inválido.');
    try { localStorage.setItem('central-escritorio', JSON.stringify(Object.fromEntries(OFFICE_FIELDS.map(k => [k, d[k]])))); } catch { /* sem armazenamento, só não lembra */ }
    if (d.what !== 'power') await deliverDocx(process.id, 'Minuta de contrato de honorários', feeAgreement(d));
    if (d.what !== 'contract') await deliverDocx(process.id, 'Minuta de procuração', powerOfAttorney(d));
    toast('Minutas guardadas no processo.');
    await renderCaseFile(process, client);
  }, 'Gerar em Word');
}

function parseInstallments(text) {
  const rows = String(text || '').split('\n').map(s => s.trim()).filter(Boolean).map((line, i) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})[\s;]+(.+)$/.exec(line), principal = m && parseMoney(m[4]);
    if (!principal) throw new Error(`Linha ${i + 1}: escreva a data e o valor, como 10/09/2024 1.500,00.`);
    return { from: `${m[3]}-${m[2]}-${m[1]}`, principal };
  });
  if (!rows.length) throw new Error('Informe ao menos uma parcela.');
  return rows;
}

function debtStatement(input, indices) {
  const parts = input.installments.map(x => ({ ...x, ...debtUpdate({ ...input, ...x, interestFrom: input.interestFrom > x.from ? input.interestFrom : x.from }, indices) }));
  const sum = key => debtRound(parts.reduce((total, x) => total + x[key], 0));
  return { parts, totals: Object.fromEntries(['principal', 'corrected', 'interestValue', 'penaltyValue', 'fine523', 'fees523', 'total'].map(k => [k, sum(k)])) };
}

function debtRules(input, indices) {
  const interest = input.interest === 'none' ? 'Sem juros.' : input.interest === 'legal' ? 'Juros: taxa legal mensal do Banco Central, somada como juros simples e proporcional aos dias corridos do mês (Código Civil, art. 406; Resolução CMN 5.171/2024).' : `Juros: ${percent(input.monthlyRate, 2)} ao mês, simples, proporcional aos dias corridos do mês, conforme informado.`;
  return ['Correção: IPCA (Código Civil, art. 389, parágrafo único), do mês do vencimento até o mês anterior ao da data final.', interest, 'Os juros incidem sobre o valor corrigido, sem contar o dia inicial.', `Índices: ${indices.source}, consultados em ${new Date(indices.fetchedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`, 'Confira se a decisão, o contrato ou uma lei especial fixa outro índice, outra taxa ou outro termo inicial.'];
}

function openDebt(process) {
  openModal('Atualizar débito', `<div class="form-grid"><label class="wide">Parcelas, uma por linha: vencimento e valor<textarea name="installments" rows="4" placeholder="10/09/2024 1.500,00" required></textarea></label><label>Atualizar até<input type="date" name="to" value="${todayIso()}" required></label><label>Juros a partir de<input type="date" name="interestFrom"></label><p class="muted wide">Sem data, os juros correm do vencimento de cada parcela. Use a data da citação se for o caso.</p><label>Juros<select name="interest"><option value="legal">Taxa legal</option><option value="contract">Taxa do contrato</option><option value="none">Sem juros</option></select></label><label>Taxa do contrato (% ao mês)<input name="monthlyRate" inputmode="decimal"></label><label>Multa do contrato (%)<input name="penalty" inputmode="decimal"></label><label class="check-line"><input type="checkbox" name="art523"> Somar multa e honorários de 10% do art. 523, § 1º, do CPC</label><p class="muted wide">Para dívida civil sem índice próprio, a partir de 30/08/2024. Não use para débito trabalhista, tributário ou contra a Fazenda Pública.</p></div><div id="debtOutput"></div><p><button type="button" class="primary" id="debtRun">Calcular</button></p>`, null, null, false);
  $('#debtRun').onclick = async () => {
    const out = $('#debtOutput'), fd = new FormData($('#modalForm')), number = name => fd.get(name) ? Number(String(fd.get(name)).replace(',', '.')) : 0;
    $('#debtRun').disabled = true;
    try {
      const input = { installments: parseInstallments(fd.get('installments')), to: fd.get('to'), interestFrom: fd.get('interestFrom') || '', interest: fd.get('interest'), monthlyRate: number('monthlyRate'), penalty: number('penalty'), art523: fd.has('art523') };
      if (input.interest === 'contract' && !fd.get('monthlyRate')) throw new Error('Informe a taxa do contrato.');
      const indices = await api('/api/indices');
      const { parts, totals } = debtStatement(input, indices);
      const summary = [['Principal', totals.principal], ['Corrigido pelo IPCA', totals.corrected], ['Juros', totals.interestValue], ...(input.penalty ? [['Multa do contrato', totals.penaltyValue]] : []), ...(input.art523 ? [['Multa do art. 523', totals.fine523], ['Honorários do art. 523', totals.fees523]] : []), ['Total', totals.total]].map(([k, v]) => [k, money(v)]);
      const monthly = p => [['Mês', 'IPCA', 'Fator', 'Dias', 'Juros no mês', 'Juros somados'], ...p.rows.map(r => [debtBr(r.month), r.index === null ? '—' : percent(r.index, 2), r.factor.toLocaleString('pt-BR', { minimumFractionDigits: 8, maximumFractionDigits: 8 }), String(r.days), percent(r.monthRate), percent(r.rate)])];
      const htmlTable = rows => `<div class="table-wrap"><table><thead><tr>${rows[0].map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      const caption = p => `Parcela de ${date(p.from)}, ${money(p.principal)}: ${money(p.total)}`;
      out.innerHTML = `<h3>Total em ${date(input.to)}: ${money(totals.total)}</h3>${htmlTable([['Item', 'Valor'], ...summary])}${parts.map(p => `<details><summary>${esc(caption(p))}</summary>${htmlTable(monthly(p))}</details>`).join('')}<p class="muted">${debtRules(input, indices).map(esc).join('<br>')}</p><p><button type="button" class="secondary" id="debtSave">Gerar memória em Word</button></p>`;
      $('#debtSave').onclick = async () => {
        $('#debtSave').disabled = true;
        try {
          await deliverDocx(process?.id, 'Memória de cálculo', [{ h: 'MEMÓRIA DE CÁLCULO', center: true }, { p: `${process ? `Processo: ${process.title}${process.number ? `, nº ${process.number}` : ''}\n` : ''}Atualizado até ${date(input.to)}` }, { table: [['Item', 'Valor'], ...summary] }, { h: 'Critérios' }, ...debtRules(input, indices).map(p => ({ p })), ...parts.flatMap(p => [{ h: caption(p) }, { table: monthly(p) }])]);
          toast(process ? 'Memória guardada no processo.' : 'Memória gerada.');
        } catch (error) { toast(error.message); } finally { $('#debtSave').disabled = false; }
      };
      $('#debtOutput').scrollIntoView({ block: 'start' });
    } catch (error) { out.innerHTML = `<p class="danger-text"><strong>${esc(error.message)}</strong></p>`; } finally { $('#debtRun').disabled = false; }
  };
}
