# Política de segurança

## Versões suportadas

As correções de segurança são aplicadas à versão mais recente publicada no branch `main` e à release contínua `android-latest`.

## Como relatar uma vulnerabilidade

**Não abra uma issue pública.**

Use o recurso privado **Security → Report a vulnerability** (GitHub Security Advisories) do repositório:

https://github.com/DECEPTIVONN/Life-Organizerr/security/advisories/new

Inclua, se possível:

- versão do app ou commit afetado;
- passos para reproduzir o problema;
- impacto esperado;
- arquivo ou trecho de código relacionado;
- sugestão de correção, se tiver.

Você receberá uma resposta inicial em até 7 dias. Corrija o problema antes de divulgar os detalhes publicamente.

## Escopo e pontos de atenção

- **Atualizações do APK**: o app baixa o APK da release `android-latest`, confere `sha256`, `applicationId`, versão mais nova e certificado de assinatura antes de instalar. Falhas nessa verificação são tratadas como segurança.
- **Workflow e supply chain**: as actions são fixadas por commit SHA. Os workflows usam permissões mínimas e não devem receber secrets além do necessário para assinatura.
- **Secrets**: nunca commit `PLANNER_KEYSTORE_BASE64`, senhas, tokens do Supabase, Gemini, VAPID ou Google. Use GitHub Secrets / variáveis de ambiente.
- **Keystore**: versões antigas do repositório continham uma keystore pública no histórico do Git. Ela não deve ser considerada secreta. Para proteção real, gere uma nova keystore em secret e aceite reinstalação única pelos usuários atuais. Não use essa chave antiga para novos projetos.
- **Dados locais**: o app guarda dados em `localStorage` e IndexedDB no dispositivo. Backup é responsabilidade do usuário; não há criptografia adicional no arquivo JSON exportado.
- **Open source**: o projeto usa licença MIT. Dependências de terceiros mantêm suas próprias licenças.

## Boas práticas para contribuidores

- Não inclua dados reais de usuários em issues, prints, fixtures ou testes.
- Não desative validações do CI, do CodeQL ou da verificação de mídia.
- Mudanças no atualizador, nas permissões Android ou no workflow precisam de revisão com atenção extra.
