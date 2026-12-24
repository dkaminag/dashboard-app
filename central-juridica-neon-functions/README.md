# Central Jurídica v3.2 no Neon Functions

Substitui só o container do Railway. O banco já está no Neon (`little-butterfly-23082309`, `aws-us-east-2`), e o Neon Functions roda nessa mesma região e conta, com cota no plano gratuito. Nenhum dado muda de lugar.

- Mesmo runtime e mesmos patches de `dashboard-backend/Dockerfile.central-juridica-v32-isolated`; `fetch-adapter.mjs` só traduz a requisição.
- Mudança própria: listener de erro no pool, porque o Neon suspende o banco ocioso.
- Tela própria: **Contatos do site** (`leads-view.js`), só leitura. A v3.2 gravava os contatos, mas o painel não os mostrava.
- `/` e `/api/*` respondem no mesmo endereço, como antes.

## Construir e testar

Node 24 (o do Neon Functions) e um PostgreSQL local vazio:

```bash
node build.mjs
node --test djen.test.mjs
E2E_PG_URL=postgres://postgres:SENHA@127.0.0.1:5432/postgres node e2e-local.mjs
```

O teste usa segredos aleatórios e recusa banco que não seja local.

## Intimações do DJEN por OAB

O CNJ recusa consulta de fora do Brasil, e esta função roda nos EUA. Por isso quem consulta é o navegador do advogado (`djen-view.js`); a Central (`djen.mjs`) recebe só metadados: número, tribunal, órgão, tipo, data e endereço da certidão. O texto da intimação não é gravado.

- Um administrador ou advogado cadastra as OABs em **Intimações › OABs**. Elas ficam no banco, nunca neste repositório.
- A consulta roda uma vez por dia, quando alguém com permissão abre a Visão geral, e pelo botão **Consultar agora**. Se ninguém abrir o painel, não há consulta; a seguinte recomeça de onde parou, com 3 dias de sobreposição.
- Período só conta como consultado se o DJEN entregou tudo. Falha, limite ou resposta de outra OAB aparecem como erro.
- Cada publicação entra como evidência pendente, com vínculo sugerido pelo número do processo. Vincular ou arquivar exige administrador ou advogado e vai para a auditoria.
- Na revisão, o advogado informa os dias úteis e recebe o limite seguro e, para TJPR, TRT9 e STJ, a data pelo calendário do tribunal (`djen-prazo.js`, mesma regra do `prazo_processual.py` do SAN). A tarefa só nasce quando ele confirma. O sistema não lê o prazo no texto. Calendários vão até 19/12/2027; ao atualizar o SAN, atualize aqui o arquivo e os casos de teste.
- Cancelamento posterior de publicação já gravada não é atualizado.
- As publicações entram na cópia de recuperação; a lista de OABs, não. Depois de restaurar, cadastre-as de novo: a primeira consulta cobre 30 dias.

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
