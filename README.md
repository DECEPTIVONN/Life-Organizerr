# Planner (Life Organizer)

Planejador de vida completo com gamificação, dashboard, finanças, rotina, checklist, metas, calendário, notas, arquivamento de documentos, timers/pomodoro e revisões periódicas.

O projeto roda como **PWA/web** e como **aplicativo Android nativo (APK)** construído automaticamente pelo GitHub Actions.

---

## Download do APK

O APK mais recente é publicado automaticamente na release contínua [`android-latest`](https://github.com/DECEPTIVONN/Life-Organizerr/releases/tag/android-latest):

- **APK direto:** <https://github.com/DECEPTIVONN/Life-Organizerr/releases/download/android-latest/planner-latest.apk>
- **Página de releases:** <https://github.com/DECEPTIVONN/Life-Organizerr/releases>

Cada push no repositório gera um novo APK assinado e atualiza essa release.

---

## O que o APK Android adiciona em relação à versão web

| Recurso | Web/PWA | APK Android |
| --- | --- | --- |
| Lembretes de tarefas, rotina, notas, agenda, Meu Dia e revisões | Depende do navegador aberto ou de Web Push no servidor | **Alarmes nativos agendados no Android** (`AlarmManager`), funcionam com o app fechado/em segundo plano |
| Timers e Pomodoro em segundo plano | Só com a aba/SW vivos ou push do servidor | **Notificações nativas** com som, vibração e ação ao toque |
| Após reiniciar o celular | Perdido | **Alarmes restaurados automaticamente** (receiver de boot) |
| Lista de tarefas/checklist com lembretes | Só em primeiro plano (ou push) | **Lembretes nativos por tarefa** mesmo sem abrir o app |
| Atualizações | Recarregar a página / deploy web | **Detecção automática de nova versão no GitHub Releases e download do APK** com instalador do Android |
| Servidor de push dedicado | Necessário para Web Push confiável | **Não precisa**: o agendamento é local no aparelho |
| Abertura pela notificação | Depende de Service Worker | **Abre o app direto na aba correspondente** (Checklist, Rotina, Lembretes, Notas, Agenda, Revisões) |

### Permissões Android usadas

- `POST_NOTIFICATIONS` — mostrar notificações (Android 13+).
- `SCHEDULE_EXACT_ALARM` — alarmes no horário exato (Android 12+; o app solicita a permissão com um botão nas configurações de notificações).
- `RECEIVE_BOOT_COMPLETED` — restaurar alarmes após reiniciar o aparelho.
- `WAKE_LOCK` — acordar o aparelho para disparar o alarme.
- `VIBRATE` — vibração das notificações.
- `REQUEST_INSTALL_PACKAGES` — instalar atualizações do próprio APK.
- `INTERNET` — verificar atualizações no GitHub e sincronizar na nuvem quando configurado.

> Em fabricantes com economia de bateria agressiva (Xiaomi, Samsung, Motorola), configure **Aplicativos → Planner → Bateria → Sem restrições** para máxima pontualidade.

---

## Atualização automática do APK

1. O GitHub Actions compila o APK assinado em todo push e atualiza a release `android-latest` com:
   - `planner-latest.apk`
   - `version.json`
   - um marcador `PLANNER_UPDATE_JSON` no corpo da release (fonte lida pelo app).
2. O app Android, ao abrir, ao voltar para o primeiro plano e a cada 6 horas, consulta a API pública do GitHub (`repos/DECEPTIVONN/Life-Organizerr/releases/tags/android-latest`).
3. Se o `versionCode` remoto for maior que o instalado, o app **baixa o APK automaticamente** pelo `DownloadManager`.
4. Um aviso global e a tela **Configurações → Notificações → Atualizações do Aplicativo** mostram o progresso e o botão **Instalar**. O Android pede confirmação do sistema.
5. Se o Android bloquear a instalação, o app mostra o botão **Abrir ajustes** para ativar "Instalar apps desconhecidos" para o Planner e depois permite concluir a instalação.

Os dados locais são mantidos na atualização (mesmo `applicationId` e mesma chave de assinatura nos builds).

---

## Rodar localmente (web)

Requisitos: Node.js 22+ e npm.

```bash
npm install
npm run dev       # desenvolvimento em http://localhost:3000
npm run build     # build de produção em dist/
npm start         # servidor de produção
npm run lint      # verificação TypeScript (tsc --noEmit)
```

Variáveis de ambiente opcionais (veja `.env.example`): Supabase, Gemini, Google Calendar e VAPID para o servidor de Web Push. O app funciona offline/localmente sem elas; recursos de nuvem ficam desativados.

O servidor de Web Push (`server.ts` + `api/` + `src/server/scheduler.ts`) precisa de processo Node persistente e disco persistente. Em hospedagem serverless, use um cron externo para chamar o scheduler.

---

## Gerar o APK localmente

Requisitos: Node.js 22+, JDK 21 e Android SDK com `platforms;android-36` e `build-tools;36.0.0`.

```bash
npm ci
npm run build
npx cap sync android
cd android
./gradlew assembleRelease -PversionCode=1001 -PversionName=1.1.0.1
# saída: android/app/build/outputs/apk/release/app-release.apk
```

### Assinatura

O repositório inclui uma keystore **de código aberto** (`android/app/planner-release.keystore`, alias `planner`, senha padrão `planner-update-key`) para que qualquer build do workflow use a mesma assinatura e as atualizações incrementais funcionem sem configuração.

Para usar outra keystore, defina os secrets/variáveis no repositório ou no ambiente:

- `PLANNER_KEYSTORE_PASSWORD`
- `PLANNER_KEY_ALIAS`
- `PLANNER_KEY_PASSWORD`

Se trocar a keystore, usuários com o APK antigo precisam desinstalar antes de instalar o novo APK (assinaturas diferentes). Também é necessário substituir o arquivo `android/app/planner-release.keystore`.

---

## Workflow do GitHub Actions

Arquivo: [`.github/workflows/android.yml`](.github/workflows/android.yml)

- Dispara em **todo push** (qualquer branch), tags `v*` e manualmente (`workflow_dispatch`).
- Instala Node 22, Java 21, Android SDK 36 e dependências do `package-lock.json`.
- Gera os assets web (`vite build`) e sincroniza o projeto Capacitor (`cap sync android`).
- Calcula `versionCode = 1000 + número da execução` e `versionName = <versão do package.json>.<execução>`.
- Compila e assina o APK release (`assembleRelease`).
- Publica o APK como artifact da execução.
- Atualiza a release contínua `android-latest` com `planner-latest.apk`, `version.json` e o marcador de versão lido pelo atualizador nativo.

---

## Estrutura do projeto

```text
src/                     App web/React (PWA)
  components/            Telas e modais (Checklist, Rotina, Lembretes, Notificações, Atualizações...)
  lib/
    alarmBuilder.ts      Construtor único de alarmes (tarefas, rotina, notas, agenda, timers, revisões)
    notificationHelper.ts Integra Web Push/Service Worker (web) e notificações nativas (Android)
    nativeNotifications.ts Agendamento nativo via @capacitor/local-notifications
    appUpdater.ts        Verificação/download/instalação de atualizações via GitHub Releases
    alarmSync.ts         Sincronização de alarmes com servidor Web Push (web)
  server/                Persistência e scheduler de Web Push do servidor Node
api/                     Endpoints Express (Web Push, segurança, calendário)
public/                  Assets PWA e service worker
android/                 Projeto Android Capacitor (MainActivity + AppUpdaterPlugin nativo)
.github/workflows/       CI que gera e publica o APK
```

Documentação complementar: [`DESIGN.md`](DESIGN.md), [`CHANGELOG.md`](CHANGELOG.md), [`system_map.json`](system_map.json), [`Notificações.md`](Notificações.md), [`STANDALONE_OFFLINE_SYNC_GUIDE.md`](STANDALONE_OFFLINE_SYNC_GUIDE.md).

---

## Limitações conhecidas

- A atualização automática do APK é exclusiva do Android (o build iOS não é gerado pelo workflow).
- O Android exige confirmação do usuário no instalador do sistema; o download é automático, a instalação é confirmada por você.
- Alarmes exatos podem ser atrasados por economia de bateria do fabricante ou pela negação da permissão "Alarmes e lembretes".
- Recursos de nuvem (Supabase, Gemini, Google Calendar) e Web Push do navegador dependem de credenciais/servidor configurados.
