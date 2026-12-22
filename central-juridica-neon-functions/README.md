# Central Jurídica v3.2 no Neon Functions

Substitui só o container do Railway. O banco já está no Neon (`little-butterfly-23082309`, `aws-us-east-2`), e o Neon Functions roda nessa mesma região e conta, com cota no plano gratuito. Nenhum dado muda de lugar.

- Mesmo runtime e mesmos patches de `dashboard-backend/Dockerfile.central-juridica-v32-isolated`; `fetch-adapter.mjs` só traduz a requisição.
- Mudança própria: listener de erro no pool, porque o Neon suspende o banco ocioso.
- `/` e `/api/*` respondem no mesmo endereço, como antes.

## Construir e testar

Node 24 (o do Neon Functions) e um PostgreSQL local vazio:

```bash
node build.mjs
E2E_PG_URL=postgres://postgres:SENHA@127.0.0.1:5432/postgres node e2e-local.mjs
```

O teste usa segredos aleatórios e recusa banco que não seja local.

## Implantar (exige autorização do titular)

Ainda não executado no Neon real. No Linux ou WSL2, com Node 24:

```bash
railway() { npx --yes @railway/cli "$@"; }
central() { railway run -p 3bea1a5c-b620-4680-96bb-9312e3d69567 -e production -s central-juridica-v3-2-prod -- "$@"; }
railway login --browserless
central node deploy.mjs --check                 # confere, sem publicar
node build.mjs && central node deploy.mjs       # publica e testa
```

O `railway run` entrega as variáveis já resolvidas direto ao processo; o Raw Editor mostra só as referências `${{…}}`. Nada é gravado em disco e o script mostra só nomes. Os valores precisam ser os mesmos: chaves novas invalidariam auditoria, MFA e documentos.

Se tudo der PASS, troque `CJ_INTAKE_BASE_URL` pelo endereço impresso no Cloudflare Pages `britopeovezan-site`, ambiente Production, e publique de novo.

Voltar atrás: restaurar o valor anterior de `CJ_INTAKE_BASE_URL` e remover a função. O banco não é alterado pela troca.

## A conferir na primeira implantação

- **IP do visitante.** Sem cabeçalho confirmado, todos os logins dividem um limite de 10 tentativas a cada 15 minutos. Verifique qual cabeçalho o Neon preenche e não deixa o cliente forjar, e só então defina `CJ_CLIENT_IP_HEADER`.
- **Backup.** O Railway refazia a cópia de recuperação a cada deploy. Aqui isso não acontece: `final-drill.mjs` precisa ser executado à parte.
- **Cota gratuita por projeto e mês.** 10 horas de CPU ativa, 400 de espera e 1 milhão de chamadas na função; 100 CU-horas, 1 GB e 5 GB de tráfego no banco. Ao esgotar as horas ou o tráfego do banco, o serviço para até o ciclo seguinte, sem cobrança. [Fonte](https://neon.com/docs/introduction/plans), lida em 22/12/2026.
