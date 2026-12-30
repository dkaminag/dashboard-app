# Central Jurídica v3.2 no Neon Functions

Substitui só o container do Railway. O banco já está no Neon (`little-butterfly-23082309`, `aws-us-east-2`), e o Neon Functions roda nessa mesma região e conta, com cota no plano gratuito. Nenhum dado muda de lugar.

- Mesmo runtime e mesmos patches de `dashboard-backend/Dockerfile.central-juridica-v32-isolated`; `fetch-adapter.mjs` só traduz a requisição.
- Mudança própria: listener de erro no pool, porque o Neon suspende o banco ocioso.
- Página, tema e letra próprios (`pagina.html`, `tema.css`, `fonte.woff2`, `marca.svg`, `logo.svg`, `logo.png`), no lugar dos da v3.2. As telas daqui entram no fim do `app.js`; a função declarada por último vale. Licenças em `LICENCAS.txt`.
- `/` e `/api/*` respondem no mesmo endereço, como antes.

## Construir e testar

Node 24 (o do Neon Functions) e um PostgreSQL local vazio:

```bash
node build.mjs
node --test *.test.mjs
E2E_PG_URL=postgres://postgres:SENHA@127.0.0.1:5432/postgres node e2e-local.mjs
```

O teste usa segredos aleatórios e recusa banco que não seja local.

## Intimações do DJEN por OAB

O CNJ recusa consulta de fora do Brasil, e esta função roda nos EUA. Por isso quem consulta é o navegador do advogado (`djen-view.js`); a Central (`djen.mjs`) recebe só metadados: número, tribunal, órgão, tipo, data e endereço da certidão. O texto da intimação não é gravado.

- Um administrador ou advogado cadastra as OABs em **Intimações › OABs**. Elas ficam no banco, nunca neste repositório.
- A consulta roda uma vez por dia, quando alguém com permissão abre **Hoje** ou **Intimações**, logo depois de salvar uma OAB nova e pelo botão **Consultar agora**. Se ninguém abrir o painel, não há consulta; a seguinte recomeça de onde parou, com 3 dias de sobreposição.
- Período só conta como consultado se o DJEN entregou tudo. Falha, limite ou resposta de outra OAB ficam escritos na tela, e lista vazia sem consulta concluída nunca aparece como zero.
- Cada publicação entra como evidência pendente. A fila mostra uma linha por processo, da mais antiga para a mais nova, com limites de referência para 5, 10 e 15 dias úteis (5 e 8 na Justiça do Trabalho). Vara criminal não recebe limite, porque o prazo corre em dias corridos; pauta e lista de distribuição não contam como prazo.
- O processo é reconhecido pelo número a cada abertura da tela: cadastrado depois da consulta, ele também aparece. Dá para cadastrá-lo na própria revisão. Vincular ou arquivar exige administrador ou advogado e vai para a auditoria.
- Ao revisar, o navegador busca o texto no DJEN pelo número do processo e só mostra o que tem o mesmo código da certidão registrada. O texto não passa pelo servidor. Havendo um só prazo em dias úteis, ele já vem sugerido.
- Na revisão, o advogado informa os dias úteis e recebe o limite seguro e, para TJPR, TRT9 e STJ, a data pelo calendário do tribunal (`djen-prazo.js`, mesma regra do `prazo_processual.py` do SAN). A tarefa só nasce quando ele confirma. A leitura do texto é por regra e pode errar: vale o que está nos autos. Calendários vão até 19/12/2027; ao atualizar o SAN, atualize aqui o arquivo e os casos de teste.
- Cancelamento posterior de publicação já gravada não é atualizado.
- As publicações entram na cópia de recuperação; a lista de OABs, não. Depois de restaurar, cadastre-as de novo: a primeira consulta cobre 30 dias.

## Empresas vigiadas

- No cadastro do cliente: razão social, CNPJ (aceita o formato com letras) e **Vigiar esta empresa**. Os campos ficam no registro do cliente; não há tabela nova.
- A consulta diária ao DJEN procura também a razão social, sem o tipo societário, pelo parâmetro `nomeParte`. Nome acentuado é procurado com e sem acento. Só entra publicação em que um destinatário tem aquele nome; a que vem sem as partes também entra, para conferência. O período de cada empresa fica em `central_juridica_djen_oabs`, em linha inativa com chave `NOME:`; se a razão social mudar, a busca recomeça dos últimos 30 dias.
- Nome parecido existe: a revisão diz por qual empresa a publicação veio e pede para conferir as partes. Falha de uma empresa fica escrita e não impede a consulta das OABs.
- Uma vez por semana, **Hoje** lembra da certidão do TRT do Paraná. A pessoa gera a certidão no site do tribunal e cola o texto; a Central recusa CNPJ de outra empresa, compara os números e cria tarefa crítica para cada ação sem cadastro. A Central não consulta o tribunal sozinha.
- Limite: a primeira citação costuma ir para o Domicílio Judicial Eletrônico ou pelo correio, e não para o DJEN. A Central não abre o Domicílio, porque a leitura ali pode iniciar prazo.
- **PENDING**: `nomeParte` na API real, que só responde do Brasil. Se o DJEN ignorar o parâmetro, a tela mostra que a resposta não corresponde à empresa.

## Aplicativo no celular

`app.webmanifest`, `sw.js` e os ícones deixam a Central instalável pelo Chrome no Android e pelo Safari no iPhone, sem loja. O `sw.js` não guarda nada: só mostra "Sem internet". Não há aviso de prazo no celular nesta versão. **PENDING**: instalação em aparelho real.

## Atendimento

Tela com cinco ferramentas, sem tabela nova. O que é salvo vira documento do processo, com a cifra, a auditoria e a cópia de recuperação que já existem.

- **Prescrição e decadência** (`casos.js`): nove situações de texto legal expresso, com a base ao lado. A data é o teto; o que suspende ou interrompe fica com a advogada, que precisa marcar a conferência antes de criar os alertas. Benefício do INSS, seguro e títulos de crédito ficam de fora, porque têm regras próprias.
- **Pasta do cliente:** lista de documentos por tipo de caso, ajustável em cada caso, e mensagem pedindo só o que falta. O item é o prefixo do nome do arquivo, como `[CTPS] foto.jpg`; a lista ajustada fica em `Lista de documentos do caso.txt`, e vale a mais recente. A Central não envia mensagem: ela copia o texto ou abre o WhatsApp.
- **Contrato e procuração:** minutas em Word (`atendimento-textos.js`). Lacuna sai realçada, e os poderes especiais do CPC, art. 105, só entram se marcados. CPF e endereço do cliente ficam só no documento. Os dados do escritório ficam lembrados no navegador.
- **Ata da primeira consulta:** roteiro de perguntas por tipo de caso.
- **Atualização de débito** (`debito.js`): IPCA (SGS 433) e taxa legal (SGS 29543), lidos do Banco Central pelo servidor (`indices.mjs`). Juros simples e proporcionais aos dias corridos (Resolução CMN 5.171/2024, art. 6º). Só aceita datas a partir de 30/08/2024 e recusa mês sem índice divulgado. Não serve para débito trabalhista, tributário ou da Fazenda Pública. O dia inicial não conta, e o IPCA vai do mês do vencimento até o mês anterior ao da data final: o advogado confere se o tribunal usa outra convenção.

Todo documento em Word sai com número de página. O logotipo do escritório é o timbre; nome, endereço, telefone e e-mail entram abaixo se preenchidos em Contrato e procuração, e ficam guardados só no aparelho.

`debito.casos.json` tem 200 casos calculados por outro método, em decimal exato. Os modelos são ponto de partida e exigem revisão do advogado.

## Rotina

Quatro ferramentas em uma tela, sem IA, sem tabela nova e sem envio automático:

- **Colar publicação.** Lê número, data e prazo por regra, mostra o calendário dos dias contados e a lista do que conferir. Havendo mais de um prazo, ou prazo em horas, meses ou dias corridos, não escolhe. Cria as tarefas marcadas e guarda o texto no processo.
- **Perícias.** Ficha com data, local, perito, quesitos e laudo. Cada data vira tarefa; mudar a data muda a tarefa aberta.
- **Honorários.** Divide o valor em parcelas no Financeiro, com os centavos fechando, e prepara a cobrança dos vencidos.
- **Clientes sem notícia.** Dias desde o último aviso registrado. Cobrança não conta como notícia.

Os prazos usam a mesma regra das Intimações. Feriado local só entra nos tribunais que têm calendário em `djen-prazo.js`. Testes: `node build.mjs && node --test rotina.test.mjs`.

## Uso, importação e DataJud

- **Hoje:** vencidos, dia e próximos sete dias, com o que mais pede atenção: intimações, honorários vencidos, processo sem próximo passo, cliente sem notícia e contato novo do site.
- **Página do processo** (`processo-view.js`): tarefas, dados, memória e linha do tempo com intimações vinculadas, anotações, documentos, avisos, dinheiro e, a pedido, andamentos do CNJ. Anotação é documento do processo e não muda depois de salva. **Aplicar roteiro** cria as tarefas usuais do tipo de trabalho, com datas de organização interna, nunca prazo legal.
- **Calendário** e **busca geral** (`agenda-view.js`): Ctrl+K ou `/` procura processo, cliente, tarefa, documento e tela.
- **Telas refeitas** (`telas-view.js`): cliente, acordos, execuções, financeiro com baixa em um toque, documentos, relatórios, integrações e histórico em português. PDF, imagem e texto abrem no navegador; os outros tipos só baixam.
- **Importar planilha** (`planilha.js`, `importar.js`): lê o Excel inteiro no próprio navegador, sem biblioteca, e também CSV ou texto colado. Acha as abas de processos, clientes, prazos e pendências, mostra o que entra, o que já existe, o que fica de fora e as colunas não usadas, e só grava depois de confirmado. Repetir não duplica e não atualiza cadastro existente. Número CNJ com dígito errado é recusado; data sem ano não é adivinhada; compromisso já passado não entra.
- **Levar para a agenda:** arquivo `.ics` com os prazos futuros. É uma foto do momento, não sincroniza.
- **Ver andamentos no CNJ** (`datajud.mjs`): o servidor envia ao DataJud só o número do processo e não grava a resposta. A chave é a pública, divulgada pelo CNJ em <https://datajud-wiki.cnj.jus.br/api-publica/acesso/>; se ela mudar, atualize o arquivo ou defina `CJ_DATAJUD_KEY`. A base pode atrasar: não serve para prazo. Testado com respostas simuladas; a primeira consulta real depende da publicação.

## Implantar (exige autorização do titular)

Publicada em 22/12/2026, com as cinco conferências do `deploy.mjs` em PASS: <https://br-misty-darkness-aydj2mqf-centraljuridica.compute.c-5.us-east-2.aws.neon.tech>.

No Linux ou WSL2, com Node 24:

```bash
railway() { npx --yes @railway/cli "$@"; }
central() { railway run -p 3bea1a5c-b620-4680-96bb-9312e3d69567 -e production -s central-juridica-v3-2-prod -- "$@"; }
railway login --browserless
central node deploy.mjs --check                 # confere, sem publicar
node build.mjs && central node deploy.mjs       # publica e testa
```

O `railway run` entrega as variáveis já resolvidas direto ao processo; o Raw Editor mostra só as referências `${{…}}`. Nada é gravado em disco e o script mostra só nomes. Os valores precisam ser os mesmos: chaves novas invalidariam auditoria, MFA e documentos.

Se tudo der PASS, troque `CJ_INTAKE_BASE_URL` pelo endereço impresso no Cloudflare Pages `britopeovezan-site`, ambiente Production, e publique de novo.

Se o formulário falhar ou o acesso for esquecido, `central node diagnose.mjs` confere a credencial de contato, os registros e a conta administrativa. Só lê e não mostra segredos. `central node databases.mjs` conta os registros em todos os bancos do Neon, inclusive os de versões antigas. `central node missing-leads.mjs` diz quantos contatos dos bancos anteriores da v3.2 faltam no atual, sem mostrar dados pessoais.

A conta de teste `CJ_QA_USER` não é necessária aqui; `central node disable-qa-user.mjs` a desativa com registro na auditoria.

## Cofre das chaves, sem depender do Railway

```bash
node vault.mjs save ~/central-chaves/central-juridica.vault
central() { node vault.mjs run ~/central-chaves/central-juridica.vault -- "$@"; }
```

`save` lê as variáveis de todos os serviços e ambientes do projeto no Railway e as grava em um arquivo cifrado (AES-256-GCM, senha por scrypt), sem mostrar valores. Com a segunda linha, os comandos deste documento passam a usar o arquivo. Guarde uma cópia fora deste computador e a senha em outro lugar: sem os dois, auditoria, MFA e documentos cifrados não podem ser recuperados. O arquivo nunca deve entrar neste repositório, que é público.

Voltar atrás: restaurar o valor anterior de `CJ_INTAKE_BASE_URL` e remover a função. O banco não é alterado pela troca.

## Pontos de atenção

- **IP do visitante.** O limite de login por IP usa o primeiro valor de `X-Forwarded-For`, que [segundo o Neon](https://neon.com/functions/templates/handle-form-submissions) é o endereço real do visitante. Não verificamos se um cliente consegue forjá-lo; o limite por usuário (10 tentativas em 15 minutos) vale em qualquer caso.
- **Backup.** O Railway refazia a cópia de recuperação a cada deploy; aqui ela é manual: `node build.mjs && central node backup.mjs`. O comando só lê o banco principal, para se a cópia anterior tiver registro que falte nele, substitui a cópia e confere se as duas são iguais.
- **Cota gratuita por projeto e mês.** 10 horas de CPU ativa, 400 de espera e 1 milhão de chamadas na função; 100 CU-horas, 1 GB e 5 GB de tráfego no banco. Ao esgotar as horas ou o tráfego do banco, o serviço para até o ciclo seguinte, sem cobrança. [Fonte](https://neon.com/docs/introduction/plans), lida em 22/12/2026.
