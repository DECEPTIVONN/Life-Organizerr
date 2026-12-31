# Changelog

Todas as mudanças relevantes deste projeto são registradas aqui.

## [1.1.0] — 2026-12-31

### Android / APK

- **Workflow de build automático** (`.github/workflows/android.yml`): gera APK release assinado em todo push, publica artifact e mantém a release contínua `android-latest` com `planner-latest.apk`, `version.json` e marcador de versão para o atualizador.
- **Notificações e alarmes nativos** com `@capacitor/local-notifications`: tarefas do checklist, rotina diária e semanal, lembretes, timers, Pomodoro, notas, agenda, Meu Dia e revisões são agendados no `AlarmManager` e disparam com o app fechado, em segundo plano ou após reiniciar o aparelho.
- **Canal de notificação de alta prioridade** (`planner-alarms`) com som, vibração, luz e ícone monocromático de notificação.
- **Permissão de alarmes exatos**: verificação de `SCHEDULE_EXACT_ALARM`, botão dedicado nas configurações e fallback para alarme inexato com aviso quando a permissão é negada.
- **Toque na notificação abre a rota correta** (Checklist, Rotina, Lembretes, Notas, Agenda, Meu Dia e Revisões Semanal/Mensal).
- **Atualização automática do APK**: verificação da release `android-latest` no GitHub (ao abrir, ao retomar e a cada 6 h), download automático via `DownloadManager`, instalação via `FileProvider` + instalador do Android e fluxo de permissão "Instalar apps desconhecidos".
- **Plugin nativo `AppUpdater`** (`getAppInfo`, `canInstallPackages`, `openInstallPermissionSettings`, `downloadApk`, `getDownloadStatus`, `installApk`).
- **Novas telas**: aviso global de atualização e cartão "Atualizações do Aplicativo" em Configurações → Notificações.
- **Assinatura de release consistente** com keystore do repositório (sobrescrevível por secrets) para permitir atualizações incrementais.
- **Central de notificações adaptada ao Android**: mostra permissão, alarmes agendados no sistema, status de alarmes exatos, próximo alarme e testes imediatos/agendados nativos.

### Alarmes / correções

- `alarmBuilder` corrigido para a rotina em grade (a chave é `HH:mm-dia`, não `dia-...`).
- Lembretes recorrentes (`daily`, `workdays`, `weekly`) agora calculam a próxima ocorrência corretamente.
- Notas recorrentes (`daily`, `weekly`, `monthly`) agora calculam a próxima ocorrência a partir da data de referência.
- Revisão semanal usa o dia/horário configurado pelo usuário (padrão domingo 19:00).
- Revisão mensal adicionada aos alarmes (`last_day`, `first_day_next`, `specific_day`), com expansão das próximas 12 ocorrências no Android.
- Deduplicação: na versão nativa, os verificadores em primeiro plano do JavaScript são ignorados para evitar notificações duplicadas com as notificações agendadas do sistema.

### Projeto / correções

- Corrigido `android/gradle/wrapper/gradle-wrapper.jar` (arquivo estava corrompido e quebrava qualquer build Gradle).
- Recriados os ícones (`mipmap-*`) e splash screens do Android a partir do ícone válido `public/icon-512.png` (PNGs do projeto Android estavam corrompidos e falhavam no AAPT2).
- Recriados os arquivos de imagem corrompidos usados pelo app (`1271888.jpg`, `classical_light_engraving_*.jpg`, ícones `D-*`, `tronus_icon.jpg`, `pwa_app_icon_*.jpg`).
- `package.json` renomeado para `planner-life-organizer` e versão `1.1.0`; `package-lock.json` regenerado e sincronizado.
- Assets gerados do Android deixam de ser versionados (são recriados por `cap sync` no CI).
- Documentação pública adicionada: `README.md`, `DESIGN.md`, `CHANGELOG.md` e `system_map.json`.
