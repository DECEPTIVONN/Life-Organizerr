# Design e Arquitetura

## Visão geral

O Planner é uma aplicação React/Vite que roda em dois alvos a partir do mesmo código:

1. **Web/PWA** — servida por Express (`server.ts` + `api/`) com Service Worker, Web Push (VAPID) e scheduler no servidor.
2. **Android (APK)** — empacotada com Capacitor 8 (`android/`), com plugins nativos para notificações locais e atualização automática via GitHub Releases.

```text
┌──────────────────────────────┐
│        React App (src/)      │
│  Checklist · Rotina · Notas  │
│  Lembretes · Agenda · Meu Dia│
│  Revisões · Configurações    │
└──────────────┬───────────────┘
               │ buildAllAlarms() (alarmBuilder.ts)
               │ ClientScheduledAlarm[] (fireAt UTC + recorrência)
               │
     ┌─────────┴──────────┐
     │                    │
┌────▼─────────────┐  ┌───▼────────────────────────────┐
│ Web/PWA           │  │ Android (APK)                  │
│ notificationHelper│  │ notificationHelper             │
│  → SW (IndexedDB) │  │  → scheduleNativeAlarms()      │
│  → /api/push/sync │  │  → AlarmManager (OS)           │
│  → servidor VAPID │  │  → notificações nativas        │
└───────────────────┘  └────────────────────────────────┘
               │
               │ appUpdater.ts (Android)
               ▼
     GitHub Releases API (tag android-latest)
       → DownloadManager → FileProvider → instalador Android
```

## Fonte única de alarmes

`src/lib/alarmBuilder.ts` converte o estado do app em uma lista de `ClientScheduledAlarm`:

- `reminders`: timers, Pomodoro (fim do ciclo e troca de fase), cronômetros/lembretes agendados com recorrência `daily`, `workdays`, `weekly` ou única.
- `dailyTasks`: tarefas do checklist com `reminderTime` (recorrentes diárias ou data específica).
- `routine` e `gridRoutine`: blocos de rotina diários/semanais. A chave do grid é `HH:mm-dia` (dia 7 = domingo).
- `notes`: notas com lembrete `none`, `daily`, `weekly` ou `monthly`.
- `calendarNotes`: registros da agenda com lembrete por data/hora.
- `dailySpace`: lembrete diário do Meu Dia.
- Revisões semanal e mensal com dia/horário configurados em `reviewReminderUtils`.

Cada alarme tem `id` estável, `fireAt` em UTC, `kind`, `url`, `tag` e `recurrence` (JSON). O mesmo contrato alimenta o Web Push e o agendador nativo.

## Agendamento nativo (Android)

`src/lib/nativeNotifications.ts` usa `@capacitor/local-notifications`:

- Cria o canal `planner-alarms` (importância alta, vibração, luz, visibilidade pública).
- Cancela os alarmes pendentes anteriores e agenda o conjunto atual a cada mudança de estado (tarefa concluída/editada, timer parado, nota alterada etc.).
- IDs numéricos determinísticos via hash da chave do alarme (32 bits, sem colisões na lista).
- Tradução de recorrências:
  - `daily` → `schedule.on = { hour, minute }` (recorrente via cron interno do plugin).
  - `weekly` → `schedule.on = { weekday, hour, minute }` (domingo = 1 … sábado = 7 no calendário Android).
  - `workdays` → 5 entradas (segunda a sexta).
  - `monthly` → `on: { day, hour, minute }` (dias 1–28) ou próximas 12 ocorrências reais (dias 29–31).
  - `monthly-review` → próximas 12 ocorrências calculadas com Luxon (`last_day`, `first_day_next`, `specific_day`).
  - Alarme único → `schedule.at = new Date(fireAt)`.
- `allowWhileIdle: true` para disparar em Doze; `isExactNotification` conforme a permissão `SCHEDULE_EXACT_ALARM`.
- O plugin registra receiver de `BOOT_COMPLETED` e restaura os alarmes após reiniciar o aparelho.
- Toque na notificação → `localNotificationActionPerformed` → evento `planner:navigate` → o app abre a aba/rota correspondente (e abre a revisão semanal/mensal quando aplicável).
- No Android, os verificadores em primeiro plano em JavaScript (`App.tsx`, `ChecklistView.tsx`, `RemindersView.tsx`) são desativados para evitar notificações duplicadas.

## Timers em tempo real (Android)

- `src/lib/liveTimerNotifications.ts` converte os lembretes ativos (`timer`, `cronometer`/agendado e `pomodoro`) em especificações para o plugin `LiveTimer`.
- `TimerForegroundService.java` mantém uma notificação em primeiro plano atualizada a cada segundo com cronômetro nativo, progresso, fase/ciclo do Pomodoro e ações **Pausar/Continuar**, **+5 min** e **Concluir/Cancelar**.
- Ao concluir o tempo (e nas trocas de fase do Pomodoro), o serviço vibra, publica uma notificação de alerta de alta prioridade e enfileira um evento para o JavaScript; o app aplica o evento mesmo que tenha sido fechado nesse intervalo.
- O agendador Capacitor continua cuidando dos demais alarmes (tarefas, rotina, notas, agenda, Meu Dia e revisões). Quando o serviço de timers está disponível, os alarmes duplicados de timers/Pomodoro são filtrados.
- O serviço usa `FOREGROUND_SERVICE_SPECIAL_USE`, agenda um `AlarmManager` exato para acordar no fim do tempo e se restaura após `START_STICKY`.

## Atualização automática (Android)

- Workflow `.github/workflows/android.yml` compila `assembleRelease` com assinatura fixa e publica a release contínua `android-latest` contendo:
  - `planner-latest.apk`
  - `version.json`
  - marcador HTML `<!-- PLANNER_UPDATE_JSON {...} -->` no corpo da release com `versionCode`, `versionName` e `apkUrl`.
- `src/lib/appUpdater.ts`:
  - Compara `versionCode` instalado (plugin `AppUpdater.getAppInfo()` / `@capacitor/app`) com o remoto.
  - Consulta a API pública do GitHub (`/repos/{owner}/{repo}/releases/tags/android-latest`) que tem CORS liberado; o corpo da release evita depender de CORS no download do asset.
  - Faz throttle de 10 min para checagens automáticas; verifica ao abrir (2,5 s), ao retomar o app e a cada 6 h.
  - Se houver versão nova, baixa automaticamente o APK com `DownloadManager` para `filesDir/updates/`.
  - O botão **Instalar** usa `FileProvider` (`files-path updates/`) + `Intent.ACTION_VIEW` com `application/vnd.android.package-archive`, solicitando `REQUEST_INSTALL_PACKAGES` via tela de configurações quando necessário.
- `android/app/src/main/java/com/plannerextraordinario/app/AppUpdaterPlugin.java` implementa o plugin nativo (`getAppInfo`, `canInstallPackages`, `openInstallPermissionSettings`, `downloadApk`, `getDownloadStatus`, `installApk`), registrado em `MainActivity.onCreate` antes de `super.onCreate`.
- UI: `AppUpdateBanner` (global, rodapé) e `AppUpdateCard` (Configurações → Notificações).

## Versionamento e assinatura

- `versionCode = 1000 + github.run_number` (monotônico, maior que builds locais padrão).
- `versionName = <package.json version>.<github.run_number>`.
- Keystore de código aberto em `android/app/planner-release.keystore` (PKCS12, alias `planner`). Secrets `PLANNER_KEYSTORE_PASSWORD`, `PLANNER_KEY_ALIAS`, `PLANNER_KEY_PASSWORD` podem sobrescrever as credenciais.
- Trocar a keystore quebra a atualização incremental de instalações antigas.

## Web Push (web/PWA)

- `src/lib/alarmSync.ts` registra assinatura VAPID e envia alarmes para `/api/push/sync-alarms`.
- `public/sw.js` recebe pushes, exibe notificações e trata ações (`snooze`, `done`, abrir URL).
- `src/server/scheduler.ts` + `src/server/db.ts` persistem assinaturas/alarmes e disparam no horário.
- No APK Android, esse caminho é ignorado; o agendamento é 100% local/nativo.

## Decisões e limites

- **Local notifications em vez de foreground service**: menor consumo de bateria e sem notificação persistente; `AlarmManager` acorda o aparelho no horário.
- **Alarmes exatos**: Android 12+ exige permissão especial; sem ela, o app agenda de forma inexata (aviso exibido na UI).
- **Atualuição de APK**: Android não permite instalação silenciosa para apps comuns; o download é automático e a confirmação final é do usuário.
- **Keystore pública**: decisão explícita para builds reproduzíveis em repositório público/self-hosted; não usar para apps distribuídos em loja.
- **CORS**: a API do GitHub é usada para ler metadados; o APK é baixado pelo `DownloadManager` nativo, fora do CORS do WebView.
- **iOS**: o plugin de notificações é multiplataforma, mas o workflow gera apenas APK Android.
