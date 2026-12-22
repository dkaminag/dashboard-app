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

1. No Railway, serviço `central-juridica-v3-2-prod`, aba Variables, Raw Editor: copie tudo para `~/central.env`, fora do repositório. Os valores precisam ser os mesmos: chaves novas invalidariam auditoria, MFA e documentos.
2. Confira sem publicar: `node deploy.mjs ~/central.env --check`. O script descarta o que não se aplica e mostra só nomes.
3. Publique: `node build.mjs && node deploy.mjs ~/central.env`. O navegador abre para entrar no Neon. O script usa a CLI oficial (`npx neon`), confere os endereços e imprime o novo.
4. No Cloudflare Pages `britopeovezan-site`, ambiente Production, troque `CJ_INTAKE_BASE_URL` pelo endereço impresso e publique de novo.
5. Apague `~/central.env`.

Voltar atrás: restaurar o valor anterior de `CJ_INTAKE_BASE_URL` e remover a função. O banco não é alterado pela troca.

## A conferir na primeira implantação

- **IP do visitante.** Sem cabeçalho confirmado, todos os logins dividem um limite de 10 tentativas a cada 15 minutos. Verifique qual cabeçalho o Neon preenche e não deixa o cliente forjar, e só então defina `CJ_CLIENT_IP_HEADER`.
- **Backup.** O Railway refazia a cópia de recuperação a cada deploy. Aqui isso não acontece: `final-drill.mjs` precisa ser executado à parte.
- **Cota gratuita por projeto e mês.** 10 horas de CPU ativa, 400 de espera e 1 milhão de chamadas na função; 100 CU-horas, 1 GB e 5 GB de tráfego no banco. Ao esgotar as horas ou o tráfego do banco, o serviço para até o ciclo seguinte, sem cobrança. [Fonte](https://neon.com/docs/introduction/plans), lida em 22/12/2026.
