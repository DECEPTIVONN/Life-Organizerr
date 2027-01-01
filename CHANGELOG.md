# Changelog

Todas as mudanças relevantes deste projeto são registradas aqui.

## [Não lançado] — 2027-01-01

### Timers em tempo real no APK, instalação inteligente e limpeza de UI

- **Notificações em tempo real de timers no APK**: novo serviço em primeiro plano (`TimerForegroundService` + plugin `LiveTimer`) mantém uma notificação contínua atualizada a cada segundo para **timer rápido**, **agendado** e **Pomodoro**, com cronômetro nativo, barra de progresso, fase/ciclo do Pomodoro e botões **Pausar/Continuar**, **+5 min** e **Concluir/Cancelar** direto na notificação. O tempo é acompanhado com o app aberto, em segundo plano ou fechado.
- **Vibração ao concluir**: o APK vibra ao terminar o tempo e nas trocas de fase do Pomodoro (com notificação de alerta de alta prioridade). Alarmes exatos (`AlarmManager`) acordam o aparelho no horário mesmo em Doze, e o estado volta para o app por eventos (inclusive ações feitas com o app fechado).
- **Instalar aplicativo**: no site, em celulares o botão "Instalar Aplicativo" redireciona para o APK mais recente publicado no GitHub (`android-latest`); no PC continua abrindo a instalação PWA. No APK o cartão de instalação é oculto.
- **Barra superior do APK**: as opções de **tela cheia** e **modo claro/escuro** são ocultadas da barra superior, do menu lateral e do drawer no APK e ficam somente em **Configurações → Exibição**, que ganhou um controle manual de **Modo Tela Cheia** para Android.
- **Carregamento inicial mais suave no APK**: a tela de carregamento usa progresso suave por `requestAnimationFrame` com easing, imagem decodificada antes de aparecer, saída sem blur/escala e sem efeitos pesados no WebView; o WebView inicia com fundo `#040405` para eliminar o flash branco.
- **Aba "Agentes & IA" removida** do site e do app (menus, roteamento, entalhe de prompts automáticos e verificação em segundo plano).
- **Workflow**: a branch atual também publica a release contínua `android-latest` para gerar/atualizar o APK.

## [Não lançado] — 2026-12-31

### Workflow, mídia, bundle e governança

- **Workflow protegido**: actions fixadas por commit SHA (checkout v5, setup-node v5, setup-java v5, setup-gradle v4.4, upload-artifact v5, action-gh-release v2.5, CodeQL v3.30), `persist-credentials: false` no checkout, `timeout-minutes`, permissões mínimas no CI e verificação de tipos/mídia antes do build do APK.
- **CI checks** (`.github/workflows/ci.yml`): roda em pull requests e pushes na `main` com `npm run lint`, `npm run media:check` e `npm run build`.
- **CodeQL** (`.github/workflows/codeql.yml`): análise de segurança JavaScript/TypeScript em push/PR na `main` e semanalmente.
- **Dependabot** (`.github/dependabot.yml`): atualizações semanais para npm, GitHub Actions e Gradle.
- **Verificação de mídia no CI**: `scripts/verify-media.mjs` valida 63 imagens (PNG com blocos/CRC, JPEG com SOF/EOI, GIF, WebP, SVG e ICO); falha o build se alguma estiver corrompida ou truncada.
- **Arte visual restaurada**: os fundos de loading/lock que eram só gradiente foram substituídos por artes em alta resolução (1920×1038 e 1080×2000). O caminho `/src/assets/...` do loading, que quebrava no build, agora usa importação correta do Vite.
- **Bundle reduzido**: telas secundárias passaram a usar `React.lazy` + `Suspense`; o chunk principal caiu de ~2,0 MB para ~483 KB (gzip ~126 KB), com Views separadas carregadas sob demanda.
- **Governança pública**: adicionados `LICENSE` (MIT), `CONTRIBUTING.md`, `SECURITY.md`, `.github/CODEOWNERS`, template de PR e templates de issue (bug/feature) com aviso de segurança.

## [Não lançado anterior 2] — 2026-12-31

### Experiência Android e robustez

- **Ações rápidas nas notificações**: notificações de tarefas têm os botões "Concluir" e "Adiar 10 min"; lembretes, timers e Pomodoro têm "Adiar 10 min". O adiamento cria um novo alarme em 10 min e o "Concluir" marca a tarefa ou o lembrete como concluído.
- **Assistente de permissões e bateria**: ao retomar o app no Android, permissões, alarmes exatos e otimização de bateria são verificados de novo; os alarmes são reagendados automaticamente. A tela de notificações e um aviso global oferecem atalhos para as configurações do sistema.
- **Pomodoro em segundo plano**: ao iniciar uma sessão, todo o cronograma de foco/pausa é calculado e agendado no Android (`pomodoroPhasePlan`), permitindo que os ciclos continuem com o app fechado. Pausa/retomada desloca o cronograma.
- **Atualização com controle de rede e retomada**: opção "Baixar atualizações somente no Wi‑Fi", estado da atualização persistido entre aberturas, retomada do download interrompido, notificação persistente do `DownloadManager` e limpeza de APKs antigos.
- **Robustez do atualizador**: cache da API do GitHub com `ETag`, uso do cache quando offline ou com limite atingido, fallback pelo asset `version.json` quando o marcador falha e bloqueio de versões não mais novas.
- **Backup local no Android**: exportar backup abre o menu de compartilhar/salvar do sistema (Drive, Downloads, arquivos); restauração por JSON continua disponível e registra data de última exportação/restauração.
- **Qualidade nativa**: botão voltar do Android fecha o menu lateral, volta ao dashboard e depois minimiza o app; safe areas/notch aplicadas no topo, menu lateral e navegação inferior; tema do splash/status bar escuro; nome consistente como "Planner" no app, título, manifesto e notificações.

## [Não lançado anterior] — 2026-12-31

### Segurança e robustez do release Android

- **Publicação restrita da release**: apenas pushes na `main`, tags `v*` ou `workflow_dispatch` atualizam a release `android-latest`. Outros branches continuam gerando o artifact do workflow, mas não chegam aos usuários.
- **Validação do APK no CI**: `apksigner verify` e `aapt dump badging` conferem assinatura, `applicationId`, `versionCode` e `versionName`; o workflow também valida o marcador `PLANNER_UPDATE_JSON`, o `version.json` e o `sha256` do APK antes de publicar.
- **Verificação de integridade na atualização**: `version.json` e o marcador agora incluem `sha256`; o plugin nativo `verifyApk` compara o SHA-256 do APK baixado, o `applicationId`, o certificado de assinatura com o do app instalado e bloqueia versões não mais novas antes de instalar. Release sem checksum é ignorada.
- **Keystore fora do repositório**: `android/app/planner-release.keystore` foi removida do Git e é injetada por `PLANNER_KEYSTORE_BASE64` + secrets de senha/alias. Branches sem secret geram keystore temporária só para o artifact; builds locais sem keystore usam assinatura de debug.
- **`versionCode` monotônico**: o workflow usa `max(1000 + run_number, último versionCode publicado + 1)`, evitando regressão se o número de execução reiniciar.
- **`timeout-minutes: 30`** no job de build.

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
