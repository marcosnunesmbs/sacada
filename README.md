# Sacada — treinador de leitura rápida

Aplicação multiusuário para medir e treinar velocidade de leitura com compreensão.
Um servidor Node persiste usuários, preferências, textos e resultados em **MySQL** e usa a OpenRouter para escrever textos inéditos e montar os questionários.

## Acesso e multiusuário

- **Sistema fechado:** apenas usuários cadastrados pelo administrador (ou o administrador inicial configurado no `.env`) podem entrar com e-mail e senha.
- **Dados por usuário:** cada conta mantém seu próprio histórico de resultados, estatísticas, sequência diária, preferências de leitura e textos privados.
- **Textos compartilhados + privados:** todos os usuários acessam os textos base (e textos que o administrador marcar como compartilhados), além de poderem criar/gerar textos próprios.
- **Livros e meta de leitura (`#livros`):** cada usuário cadastra os livros que está lendo (com capa e total de páginas), registra as páginas do dia e define uma meta diária ou semanal, acompanhada no Dashboard. A página também conta os livros lidos no ano, pela data de conclusão. A busca por título ou ISBN consulta o Google Books (com `GOOGLE_BOOKS_API_KEY`) e usa a [Open Library](https://openlibrary.org), que não exige chave, como reserva; só o termo buscado é enviado.
- **Aplicativo instalável (PWA):** pelo botão "Instalar app" no menu, o Sacada vira um aplicativo no celular ou no computador, com ícone, tela de abertura e atalhos. Exige HTTPS (ou `localhost`). A interface abre sem internet, mas os dados precisam de conexão.
- **Lembretes:** cada usuário escolhe, em "Lembretes" no menu, os horários para ser avisado de registrar a leitura e de fazer os exercícios. O navegador pede autorização, e o lembrete só é enviado se a atividade ainda não foi feita no dia. Exige HTTPS; no iPhone, o app precisa estar instalado (iOS 16.4+).
- **Painel administrativo (`#usuarios`):** administradores podem cadastrar novos usuários, editar dados, redefinir senhas, ativar/desativar contas e excluir usuários.

## Como rodar localmente

1. Garanta um banco **MySQL 8+** (ou MariaDB) rodando e crie o banco `sacada` (ou suba tudo junto com Docker Compose abaixo).
2. Copie `.env.example` para `.env`, ajuste `MYSQL_*` (ou `MYSQL_URL`), defina `ADMIN_EMAIL` / `ADMIN_PASSWORD` e, se quiser geração por IA, preencha `OPENROUTER_API_KEY`.
3. No terminal, dentro desta pasta:
   ```bash
   npm install
   npm start
   ```
   Requer Node 18 ou superior. Acesse http://localhost:3000.

Sem a chave da OpenRouter, tudo funciona com os textos já cadastrados e textos colados manualmente; só a geração por IA fica desativada.

## Docker Compose / Coolify

Subindo aplicação + MySQL juntos localmente:

```bash
docker compose up -d --build
```

Para subir apenas o container da aplicação (apontando para um MySQL externo no Coolify/Docker):

```bash
docker build -t sacada .
docker run -d -p 3000:3000 \
  -e MYSQL_URL="mysql://usuario:senha@host:3306/sacada" \
  -e ADMIN_EMAIL="admin@exemplo.com" \
  -e ADMIN_PASSWORD="sua-senha-forte" \
  -e OPENROUTER_API_KEY="sk-or-..." sacada
```

Na primeira execução com o banco vazio, o sistema cria as tabelas automaticamente, cadastra o administrador inicial (`ADMIN_EMAIL` / `ADMIN_PASSWORD`) e importa os textos iniciais de `seed/textos.json` (ou `data/textos.json` e `data/resultados.json` locais, caso existam).

## Variáveis de ambiente (`.env`)

| Variável | Padrão | Uso |
| --- | --- | --- |
| `MYSQL_HOST` | `127.0.0.1` | Host do servidor MySQL. |
| `MYSQL_PORT` | `3306` | Porta do MySQL. |
| `MYSQL_USER` | `root` | Usuário do MySQL. |
| `MYSQL_PASSWORD` | vazio | Senha do MySQL. |
| `MYSQL_DATABASE` | `sacada` | Nome do banco de dados. |
| `MYSQL_URL` / `DATABASE_URL` | vazio | URL completa de conexão (substitui os campos `MYSQL_*` acima). |
| `MYSQL_SSL` | vazio | Defina `true` para exigir SSL na conexão com o MySQL. |
| `ADMIN_EMAIL` | vazio | E-mail do administrador inicial (criado na 1ª execução). |
| `ADMIN_PASSWORD` | vazio | Senha do administrador inicial (mínimo 6 caracteres). |
| `ADMIN_NAME` | `Administrador` | Nome exibido do administrador inicial. |
| `AUTH_SECRET` | gerado no banco | Segredo HMAC dos tokens. Se vazio, é gerado e salvo no MySQL. |
| `OPENROUTER_API_KEY` | vazio | Chave da OpenRouter. Lida só pelo servidor. |
| `OPENROUTER_MODEL` | `google/gemini-2.5-flash` | Modelo que escreve textos e perguntas. |
| `GOOGLE_BOOKS_API_KEY` | vazio | Chave da Books API (Google Cloud) para a busca de livros. Sem ela, usa só a Open Library. |
| `VAPID_SUBJECT` | `mailto:contato@example.com` | Contato (`mailto:` ou `https:`) enviado aos serviços de notificação. As chaves são geradas e salvas no MySQL. |
| `QUIZ_PERGUNTAS` | `10` | Tamanho do banco de perguntas por texto (5 a 15). |
| `PORT` | `3000` | Porta local. |
| `HOST` | `127.0.0.1` | Endereço de escuta. Em Docker/Coolify use `0.0.0.0`. |

## Estrutura

- `db.js` — conexão MySQL, schema automático, hash de senhas (`scrypt`), bootstrap do admin e importação inicial
- `push.js` — lembretes por notificação push (chaves, aparelhos inscritos e envio nos horários)
- `server.js` — servidor HTTP, autenticação multiusuário, API REST e integração com a OpenRouter
- `public/index.html`, `public/styles.css`, `public/app.js` — aplicação web (HTML, CSS e JS sem framework)
- `seed/textos.json` — textos iniciais compartilhados
- `docker-compose.yml` — orquestração local de MySQL 8 + Sacada

## API

- `GET /api/health` · `GET /api/auth` · `POST /api/login`
- `GET /api/me` · `PATCH /api/me/prefs` · `POST /api/me/password`
- `GET /api/status`
- `GET | POST /api/textos` · `DELETE /api/textos/:id` · `POST /api/textos/gerar` · `POST /api/textos/:id/questionario`
- `GET | POST | DELETE /api/resultados`
- `GET | POST /api/livros` · `PATCH | DELETE /api/livros/:id` · `GET /api/livros/busca?q=` · `GET /api/livros/:id/capa` · `POST /api/livros/:id/leituras` · `DELETE /api/leituras/:id`
- `GET /api/push` · `POST | DELETE /api/push/aparelho` · `POST /api/push/teste`
- `GET | POST /api/admin/users` · `PATCH | DELETE /api/admin/users/:id` (somente admin)
