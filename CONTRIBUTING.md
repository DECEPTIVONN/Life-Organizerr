# Contribuindo com o Planner

Obrigado por ajudar a melhorar o Planner (Life Organizer).

## Antes de abrir uma contribuição

1. Abra uma issue para bugs ou mudanças maiores antes de investir em uma solução grande.
2. Para falhas de segurança, **não abra issue pública**. Siga o [SECURITY.md](SECURITY.md).
3. Não inclua chaves, senhas, tokens, keystores ou dados pessoais em commits, prints ou issues.

## Ambiente local

Requisitos: Node.js 22+, npm, JDK 21 e Android SDK 36 para builds do APK.

```bash
npm ci
npm run lint        # TypeScript (tsc --noEmit)
npm run media:check # valida PNG/JPG/SVG/ICO do projeto
npm run build       # build web
npm run dev         # servidor de desenvolvimento em http://localhost:3000
```

Para o APK, veja a seção "Gerar o APK localmente" no [README.md](README.md).

## Fluxo de branches

- Crie uma branch descritiva a partir de `main`, por exemplo `feat/notification-actions` ou `fix/calendar-timezone`.
- Faça commits pequenos e com mensagem clara no padrão `tipo(escopo): resumo`.
- Mantenha a branch sincronizada com `main` antes de abrir o PR.
- Abra um pull request para `main` com o template preenchido.

## O que o CI exige

O workflow [CI checks](.github/workflows/ci.yml) roda em todo pull request:

- `npm run lint`
- `npm run media:check`
- `npm run build`

O workflow do APK também valida assinatura, `applicationId`, `versionCode`, `versionName`, `version.json` e o marcador de atualização antes de publicar.

## Checklist do pull request

- [ ] O código compila (`npm run lint` e `npm run build`).
- [ ] Nenhuma imagem corrompida ou vazia foi adicionada.
- [ ] O comportamento foi testado no ambiente mais próximo possível (web e/ou Android).
- [ ] A documentação relevante (`README.md`, `CHANGELOG.md`) foi atualizada.
- [ ] Nenhum secret, credencial ou keystore foi incluído.
- [ ] Mudanças de permissão Android, privacidade ou atualização automática foram explicadas.

## Código e estilo

- Siga o estilo existente do projeto (React + TypeScript + Tailwind).
- Prefira componentes pequenos e reutilizáveis.
- Não adicione dependências novas sem necessidade; explique o motivo no PR.
- Não altere versões de dependências fora do escopo do PR.
- Preserve os dados locais do usuário ao mudar `localStorage` ou schemas.

## Publicação e release

A release `android-latest` só é publicada a partir de `main`, tags `v*` ou `workflow_dispatch` protegido. Contribuições de outros branches geram apenas artifact do workflow.

A publicação exige os secrets `PLANNER_KEYSTORE_BASE64`, `PLANNER_KEYSTORE_PASSWORD`, `PLANNER_KEY_ALIAS` e `PLANNER_KEY_PASSWORD`. Nunca peça nem publique os valores.

## Conduta

Seja respeitoso e objetivo. Foque no problema, não na pessoa. Conteúdo ofensivo, spam ou dados pessoais de terceiros não são aceitos.
