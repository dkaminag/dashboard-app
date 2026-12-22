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

Ainda não executado no Neon. Comandos conforme a [documentação de deploy](https://neon.com/docs/compute/functions/deploy).

1. Copie as variáveis do serviço `central-juridica-v3-2-prod` no Railway para um arquivo `central.env` fora do repositório, uma por linha, sem aspas. Os mesmos valores são obrigatórios: chaves novas invalidariam auditoria, MFA e documentos.
   - Obrigatórias: `CJ_ENV`, `CJ_SECURE_COOKIE`, `CJ_PG_SSL`, `CJ_DATABASE_URL`, `CJ_RUNTIME_DB_PASSWORD`, `CJ_DOCUMENT_STORAGE_MODE`, `CJ_INTAKE_ENABLED`, `CJ_INTAKE_TOKEN` e as chaves `CJ_AUDIT_*`, `CJ_MFA_*`, `CJ_DOCUMENT_KEY*`, `CJ_BACKUP_KEY*` e `CJ_IDEMPOTENCY_KEY` que existirem lá.
   - Não copie: `CJ_BEHIND_PROXY`, `CJ_TRUST_PROXY`, `CJ_DR_DATABASE_URL`, `CJ_QA_*`, `PORT` e `RAILWAY_*`.
2. Implante e apague o arquivo:

   ```bash
   mapfile -t vars < <(grep -E '^CJ_' central.env)
   args=(); for v in "${vars[@]}"; do args+=(--env "$v"); done
   neon functions deploy centraljuridica --src dist --no-bundle \
     --project-id little-butterfly-23082309 --branch br-misty-darkness-aydj2mqf "${args[@]}"
   ```

3. Confira `/api/health` e `/api/ready` (200) e `/api/dashboard` sem login (401) no endereço devolvido.
4. No Cloudflare Pages `britopeovezan-site`, ambiente Production, troque `CJ_INTAKE_BASE_URL` pelo endereço novo e publique de novo. Se `CJ_PUBLIC_BASE_URL` existir, atualize também na função.

Voltar atrás: restaurar o valor anterior de `CJ_INTAKE_BASE_URL` e remover a função. O banco não é alterado pela troca.

## A conferir na primeira implantação

- **IP do visitante.** Sem cabeçalho confirmado, todos os logins dividem um limite de 10 tentativas a cada 15 minutos. Verifique qual cabeçalho o Neon preenche e não deixa o cliente forjar, e só então defina `CJ_CLIENT_IP_HEADER`.
- **Backup.** O Railway refazia a cópia de recuperação a cada deploy. Aqui isso não acontece: `final-drill.mjs` precisa ser executado à parte.
- **Cota gratuita por projeto e mês.** 10 horas de CPU ativa, 400 de espera e 1 milhão de chamadas na função; 100 CU-horas, 1 GB e 5 GB de tráfego no banco. Ao esgotar as horas ou o tráfego do banco, o serviço para até o ciclo seguinte, sem cobrança. [Fonte](https://neon.com/docs/introduction/plans), lida em 22/12/2026.
