# Athenes no Mini PC + Cloudflare

A stack completa (PostgreSQL + GoTrue Auth + PostgREST + Gateway + Cronos + Athenes + Cloudflare Tunnel) está centralizada em `Cronos/deploy/minipc/`.

## Configuração específica do Athenes

O servidor de produção (`cloud-server.mjs`) expõe `GET /api/cloud-config.js`, que injeta dinamicamente no navegador a URL e a `anonKey` do banco local do Mini PC a partir das variáveis de ambiente do contêiner (`private/athenes.env`):

- `APP_PUBLIC_URL=https://athenes.glauxtools.online`
- `ATHENES_SUPABASE_URL=https://db.glauxtools.online`
- `ATHENES_SUPABASE_ANON_KEY=<gerada pelo setup.sh>`
- `GEMINI_API_KEY=<opcional, para tradução de referências>`

Quando essas variáveis não existem (ambiente local ou estático), o aplicativo mantém o fallback padrão sem alterar o funcionamento offline.
