# Planner (Life Organizer)

Planejador de vida completo com gamificação, dashboard, finanças, rotina, checklist, metas, calendário, notas, arquivamento de documentos, timers/pomodoro e revisões periódicas.

O projeto roda como **PWA/web** e como **aplicativo Android nativo (APK)** construído automaticamente pelo GitHub Actions.

> No site, em celulares o botão **Instalar Aplicativo** leva à versão mais recente do APK no GitHub; no PC ele mantém a instalação PWA. Dentro do APK esse botão não aparece.

---

## Download do APK

O APK mais recente é publicado automaticamente na release contínua [`android-latest`](https://github.com/DECEPTIVONN/Life-Organizer-APK/releases/tag/android-latest) do repositório público [`DECEPTIVONN/Life-Organizer-APK`](https://github.com/DECEPTIVONN/Life-Organizer-APK):

- **APK direto:** <https://github.com/DECEPTIVONN/Life-Organizer-APK/releases/download/android-latest/planner-latest.apk>
- **Página de releases:** <https://github.com/DECEPTIVONN/Life-Organizer-APK/releases>

O código-fonte permanece neste repositório privado. Cada push na `main`, tag `v*` ou execução manual dispara o workflow do repositório público (`repository_dispatch`), que compila o APK assinado e atualiza a release `android-latest`. O workflow público também pode ser executado manualmente em **Actions → Build Android APK**.

---

## O que o APK Android adiciona em relação à versão web

| Recurso | Web/PWA | APK Android |
| --- | --- | --- |
| Lembretes de tarefas, rotina, notas, agenda, Meu Dia e revisões | Depende do navegador aberto ou de Web Push no servidor | **Alarmes nativos agendados no Android** (`AlarmManager`), funcionam com o app fechado/em segundo plano |
| Timers e Pomodoro em segundo plano | Só com a aba/SW vivos ou push do servidor | **Notificação em tempo real** (serviço em primeiro plano) atualizada a cada segundo com cronômetro, progresso e controles **Pausar/Continuar**, **+5 min** e **Concluir/Cancelar**, e **vibração** ao concluir |
| Após reiniciar o celular | Perdido | **Alarmes restaurados automaticamente** (receiver de boot) |
| Lista de tarefas/checklist com lembretes | Só em primeiro plano (ou push) | **Lembretes nativos por tarefa** mesmo sem abrir o app |
| Atualizações | Recarregar a página / deploy web | **Detecção automática de nova versão no GitHub Releases e download do APK** com instalador do Android |
| Servidor de push dedicado | Necessário para Web Push confiável | **Não precisa**: o agendamento é local no aparelho |
| Abertura pela notificação | Depende de Service Worker | **Abre o app direto na aba correspondente** (Checklist, Rotina, Lembretes, Notas, Agenda, Revisões) |
| Ações na notificação | Não | **Concluir tarefa** e **Adiar 10 min** direto na notificação (lembretes, timers e Pomodoro também adiam 10 min) |
| Ciclos de Pomodoro | Só com o app aberto | **Todos os ciclos de foco/pausa acompanhados em tempo real no Android** (notificação viva com fase, ciclo e tempo restante) |
| Backup dos dados | Exportação pelo navegador | **Exportação pelo menu de compartilhar/salvar do Android** e restauração por arquivo JSON |
| Permissões e bateria | Manual | **Assistente ao retomar o app** com atalhos para notificações, alarmes exatos e otimização de bateria |

### Permissões Android usadas

- `POST_NOTIFICATIONS` — mostrar notificações (Android 13+).
- `SCHEDULE_EXACT_ALARM` — alarmes no horário exato (Android 12+; o app solicita a permissão com um botão nas configurações de notificações).
- `RECEIVE_BOOT_COMPLETED` — restaurar alarmes após reiniciar o aparelho.
- `WAKE_LOCK` — acordar o aparelho para disparar o alarme.
- `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_SPECIAL_USE` — manter a notificação em tempo real de timers, alertas agendados e Pomodoro em andamento.
- `VIBRATE` — vibração das notificações e ao concluir um tempo.
- `REQUEST_INSTALL_PACKAGES` — instalar atualizações do próprio APK.
- `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` — atalho para isentar o Planner da economia de bateria.
- `ACCESS_NETWORK_STATE` — apoiar o download de atualizações com controle de rede.
- `INTERNET` — verificar atualizações no GitHub e sincronizar na nuvem quando configurado.

> Em fabricantes com economia de bateria agressiva (Xiaomi, Samsung, Motorola), configure **Aplicativos → Planner → Bateria → Sem restrições** para máxima pontualidade. O app também mostra um aviso com atalho para essas configurações quando necessário.

---

## Atualização automática do APK

1. O GitHub Actions do repositório público `DECEPTIVONN/Life-Organizer-APK` compila o APK assinado e atualiza a release `android-latest` com:
   - `planner-latest.apk`
   - `version.json` (inclui `sha256` do APK)
   - um marcador `PLANNER_UPDATE_JSON` no corpo da release (fonte lida pelo app).
2. O app Android, ao abrir, ao voltar para o primeiro plano e a cada 6 horas, consulta a API pública do GitHub (`repos/DECEPTIVONN/Life-Organizer-APK/releases/tags/android-latest`).
3. Se o `versionCode` remoto for maior que o instalado, o app **baixa o APK automaticamente** pelo `DownloadManager`.
4. Antes de liberar a instalação, o plugin nativo confere o **SHA-256** do arquivo baixado, o `applicationId`, o certificado de assinatura igual ao do app instalado e se a versão é mais nova. Em caso de divergência, a instalação é bloqueada.
5. Um aviso global e a tela **Configurações → Notificações → Atualizações do Aplicativo** mostram o progresso e o botão **Instalar**. O Android pede confirmação do sistema.
6. Se o Android bloquear a instalação, o app mostra o botão **Abrir ajustes** para ativar "Instalar apps desconhecidos" para o Planner e depois permite concluir a instalação.

O download e o estado da atualização são salvos entre aberturas do app. É possível marcar **Baixar atualizações somente no Wi‑Fi** em Configurações → Notificações → Atualizações do Aplicativo. O app usa cache da API do GitHub e o `version.json` da release como alternativa ao marcador, além de limpar APKs antigos antes de baixar um novo.

Os dados locais são mantidos na atualização (mesmo `applicationId` e mesma chave de assinatura nos builds). Use **Configurações → Sua Conta → Exportar backup** para gerar um JSON com todos os dados locais e guardar em local seguro.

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

A keystore de release **não fica no repositório**. Ela é injetada no CI por secrets do GitHub:

- `PLANNER_KEYSTORE_BASE64` — conteúdo da keystore PKCS12 codificado em base64 (obrigatório para publicar a release em `main`, tags `v*` ou execução manual).
- `PLANNER_KEYSTORE_PASSWORD` — senha da keystore.
- `PLANNER_KEY_ALIAS` — alias da chave (padrão `planner`).
- `PLANNER_KEY_PASSWORD` — senha da chave.

Para gerar o valor de `PLANNER_KEYSTORE_BASE64` a partir da keystore atual:

```bash
base64 -w0 android/app/planner-release.keystore
```

Em pushes de outros branches, se o secret não existir, o CI gera uma keystore temporária só para o artifact daquele build (não serve para release nem para atualização incremental). Localmente, sem a keystore, `assembleRelease` usa a assinatura de debug.

Para builds locais com a keystore de release, defina `PLANNER_KEYSTORE_PATH` (ou coloque o arquivo em `android/app/planner-release.keystore`, que é ignorado pelo Git) e as variáveis de senha/alias acima.

Se trocar a keystore, usuários com o APK antigo precisam desinstalar antes de instalar o novo APK (assinaturas diferentes). As versões antigas do repositório ainda expõem uma keystore pública no histórico do Git; para proteção real, gere uma keystore nova em secret e aceite reinstalação única pelos usuários atuais.

---

## Workflow do GitHub Actions

Arquivos:

- [`.github/workflows/android.yml`](.github/workflows/android.yml) (este repositório): dispara o build no repositório público em push na `main`, tags `v*` ou execução manual, usando o secret `APK_REPO_DISPATCH_TOKEN`.
- [`.github/workflows/android.yml`](https://github.com/DECEPTIVONN/Life-Organizer-APK/blob/main/.github/workflows/android.yml) (repositório público `Life-Organizer-APK`): faz checkout deste repositório privado com `SOURCE_REPO_TOKEN`, compila, assina, valida e publica a release contínua `android-latest`.

Etapas do workflow público:

- Aceita `workflow_dispatch` (com `source_ref`) e `repository_dispatch` (`build-apk`).
- As actions são fixadas por commit SHA e o job tem `timeout-minutes: 30`.
- Instala Node 22, Java 21, Android SDK 36 e dependências do `package-lock.json`.
- Roda `npm run lint` e `npm run media:check` antes do build.
- Gera os assets web (`vite build`) e sincroniza o projeto Capacitor (`cap sync android`).
- Calcula `versionCode` **monotônico**: usa o maior valor entre `100000 + número da execução` e o último `versionCode` publicado na release + 1, mantendo-se acima das builds antigas do repositório privado. `versionName = <versão do package.json>.<1000 + execução>`.
- Restaura a keystore dos secrets do repositório público e falha se `PLANNER_KEYSTORE_BASE64` estiver ausente.
- Compila e assina o APK release (`assembleRelease`).
- **Valida o APK no CI**: `apksigner verify` e `aapt dump badging` conferem assinatura, `applicationId`, `versionCode` e `versionName`; o workflow falha se algo divergir.
- Gera `version.json`, corpo da release e marcador `PLANNER_UPDATE_JSON` com o `sha256` do APK, e valida o marcador contra o arquivo antes de publicar.
- Publica o APK como artifact da execução e atualiza a release contínua `android-latest` no repositório público.

### CI, segurança e manutenção

- **CI checks** (`.github/workflows/ci.yml`): roda em pull requests e pushes na `main`, com permissões somente leitura, `tsc --noEmit`, verificação de mídia e build web.
- **CodeQL** (`.github/workflows/codeql.yml`): análise de segurança JavaScript/TypeScript em push/PR na `main` e semanalmente.
- **Dependabot** (`.github/dependabot.yml`): atualizações semanais para npm, GitHub Actions e Gradle.
- **Verificação de mídia** (`scripts/verify-media.mjs`): valida assinatura, dimensões, blocos CRC e truncamento de PNG, JPEG, GIF, WebP, SVG e ICO. Impede que imagens corrompidas voltem ao repositório.
- **Proteção recomendada do repositório** (configurar em Settings → Branches/Rulesets): exigir PR e revisão, exigir checks `CI checks` e `CodeQL`, bloquear force push e exigir branches atualizadas antes do merge.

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
scripts/                 Verificação de mídia e scripts de apoio
public/                  Assets PWA e service worker
android/                 Projeto Android Capacitor (MainActivity + AppUpdaterPlugin nativo com verificação de SHA-256/assinatura)
.github/workflows/       CI e disparo do build do APK no repositório público
```

Documentação complementar: [`DESIGN.md`](DESIGN.md), [`CHANGELOG.md`](CHANGELOG.md), [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md), [`system_map.json`](system_map.json), [`Notificações.md`](Notificações.md), [`STANDALONE_OFFLINE_SYNC_GUIDE.md`](STANDALONE_OFFLINE_SYNC_GUIDE.md).

---

## Licença e governança

- Licença: [MIT](LICENSE).
- Contribuições: [CONTRIBUTING.md](CONTRIBUTING.md), templates de issue e PR em `.github/`.
- Segurança: [SECURITY.md](SECURITY.md) — reporte vulnerabilidades em privado.
- As telas secundárias são carregadas sob demanda (`React.lazy`), reduzindo o bundle inicial do WebView Android.

---

## Limitações conhecidas

- A atualização automática do APK é exclusiva do Android (o build iOS não é gerado pelo workflow).
- O Android exige confirmação do usuário no instalador do sistema; o download é automático, a instalação é confirmada por você.
- Alarmes exatos podem ser atrasados por economia de bateria do fabricante ou pela negação da permissão "Alarmes e lembretes".
- Recursos de nuvem (Supabase, Gemini, Google Calendar) e Web Push do navegador dependem de credenciais/servidor configurados.
