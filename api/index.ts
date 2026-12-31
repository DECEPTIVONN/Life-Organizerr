import express from "express";
import {
  ipBlacklistCheckMiddleware,
  securityHeadersMiddleware,
  antiScannerUserAgentMiddleware,
  antiScriptKiddieProbeMiddleware,
  antiPathTraversalMiddleware,
  httpMethodGuardMiddleware,
  globalApiRateLimiter,
  authEndpointRateLimiter,
  antiSqlInjectionMiddleware,
  safeJsonForHtmlScript,
  escapeHtml,
  isSafeRedirectUrl
} from "./security.js";
import { pushRouter } from "./push.js";
import { getSchedulerHealth, rearm } from "./server/scheduler.js";

const app = express();

// CORS: allow the Android WebView (capacitor://localhost) and the deployed site to call the API.
const ALLOWED_ORIGIN_PATTERNS = [
  /^https?:\/\/localhost(:\d+)?$/i,
  /^capacitor:\/\//i,
  /^ionic:\/\//i,
  /^https:\/\/[a-z0-9-]+\.vercel\.app$/i,
  /^https:\/\/life-organizer-inky\.vercel\.app$/i
];

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  return ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,PATCH,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept');
    res.setHeader('Access-Control-Max-Age', '86400');
    return res.status(204).end();
  }
  next();
});

// Web Push API routes
app.use(["/api/push", "/push"], pushRouter);

// Health & Monitoring endpoint (conforming to Notificações.md Section 11)
app.get(["/api/health", "/health"], (_req, res) => {
  res.json({
    status: "healthy",
    uptime: process.uptime(),
    timestamp: Date.now(),
    scheduler: getSchedulerHealth()
  });
});

// Optional external cron trigger endpoint (Section 12)
app.post("/api/push/tick", (req, res) => {
  const secret = req.headers["x-tick-token"] || req.query.token;
  const expected = process.env.TICK_TOKEN;
  if (expected && secret !== expected) {
    return res.status(401).json({ error: "Unauthorized tick token" });
  }
  rearm();
  res.json({ success: true, triggered: true });
});

// 1. IP Blacklist Enforcer (Drops blacklisted scanner IPs)
app.use(ipBlacklistCheckMiddleware);

// 2. HTTP Method Guard (Only standard HTTP methods allowed)
app.use(httpMethodGuardMiddleware);

// 3. Security HTTP Headers
app.use(securityHeadersMiddleware);

// 4. Anti-Script Kiddie Scanner User-Agent Filter (Blocks sqlmap, nikto, wpscan, gobuster, etc.)
app.use(antiScannerUserAgentMiddleware);

// 5. Anti-Script Kiddie Probe Honeypot Trap (Blocks probes for .env, wp-login, phpmyadmin, etc.)
app.use(antiScriptKiddieProbeMiddleware);

// 6. Path Traversal Guard (Blocks ../ and %2e%2e directory traversal vectors)
app.use(antiPathTraversalMiddleware);

// 7. Body Parser with strict 100kb payload limit to prevent DoS memory overflow
app.use(express.json({ limit: "100kb" }));

// 8. Anti-SQL Injection Defense Filter
app.use(antiSqlInjectionMiddleware);

// 9. Global API Rate Limiter
app.use("/api", globalApiRateLimiter);

// 10. Specific Auth Endpoint Rate Limiter (Anti-Brute Force / Credential Stuffing for password & PIN routes)
app.post(["/api/auth/login", "/api/auth/register", "/api/auth/pin"], authEndpointRateLimiter);

// Helper to construct exact redirect URI
const getRedirectUri = (req: express.Request) => {
  const rawAppUrl = process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL' ? process.env.APP_URL : '';
  if (rawAppUrl) {
    const cleanUrl = rawAppUrl.endsWith('/') ? rawAppUrl.slice(0, -1) : rawAppUrl;
    return `${cleanUrl}/auth/callback`;
  }
  const host = req.get('host') || 'localhost:3000';
  const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return `${protocol}://${host}/auth/callback`;
};

// Native Android deep-link return used after Google OAuth in the APK.
const NATIVE_OAUTH_REDIRECT = "com.plannerextraordinario.app://auth/callback";
const isAllowedNativeRedirect = (value: unknown): value is string =>
  typeof value === "string" && value === NATIVE_OAUTH_REDIRECT;

function parseOAuthState(raw: unknown, fallbackRedirect: string): { redirectUri: string; nativeRedirect?: string } {
  if (typeof raw !== "string" || !raw.trim()) {
    return { redirectUri: fallbackRedirect };
  }
  if (raw.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      const redirectUri = isSafeRedirectUrl(parsed?.redirectUri) ? parsed.redirectUri : fallbackRedirect;
      const nativeRedirect = isAllowedNativeRedirect(parsed?.nativeRedirect) ? parsed.nativeRedirect : undefined;
      return { redirectUri, nativeRedirect };
    } catch {
      return { redirectUri: fallbackRedirect };
    }
  }
  return { redirectUri: isSafeRedirectUrl(raw) ? raw : fallbackRedirect };
}

// Google OAuth URL Generation
app.get(["/api/auth/google/url", "/auth/google/url"], (req, res) => {
  const client_id = process.env.GOOGLE_CLIENT_ID || process.env.CLIENT_ID || process.env.OAUTH_CLIENT_ID;
  if (!client_id) {
    return res.status(400).json({ 
      error: "Google Client ID não configurado no servidor. Por favor, configure as variáveis de ambiente na Vercel (GOOGLE_CLIENT_ID)." 
    });
  }

  const rawRedirectUri = (req.query.redirect_uri as string) || getRedirectUri(req);
  // Open Redirect Defense: Validate redirect URL
  const clientRedirectUri = isSafeRedirectUrl(rawRedirectUri) ? rawRedirectUri : getRedirectUri(req);

  const requestedScope = req.query.scope as string;
  const defaultScopes = [
    "https://www.googleapis.com/auth/userinfo.profile",
    "https://www.googleapis.com/auth/userinfo.email"
  ];

  if (requestedScope === "calendar" || !requestedScope) {
    defaultScopes.push(
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/calendar.events"
    );
  }

  const scopes = requestedScope && requestedScope !== "calendar" 
    ? requestedScope 
    : defaultScopes.join(" ");

  const rawNativeRedirect = req.query.native_redirect;
  const nativeRedirect = isAllowedNativeRedirect(rawNativeRedirect) ? rawNativeRedirect : undefined;
  const state = nativeRedirect
    ? JSON.stringify({ redirectUri: clientRedirectUri, nativeRedirect })
    : clientRedirectUri;

  const params = new URLSearchParams({
    client_id,
    redirect_uri: clientRedirectUri,
    response_type: "code",
    scope: scopes,
    access_type: "offline",
    prompt: "consent",
    state
  });

  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
});

// OAuth Refresh Token Route
app.post(["/api/auth/google/refresh", "/auth/google/refresh"], async (req, res) => {
  const { refresh_token } = req.body || {};
  if (!refresh_token) {
    return res.status(400).json({ error: "Refresh token ausente." });
  }

  const client_id = process.env.GOOGLE_CLIENT_ID || process.env.CLIENT_ID || process.env.OAUTH_CLIENT_ID;
  const client_secret = process.env.GOOGLE_CLIENT_SECRET || process.env.CLIENT_SECRET || process.env.OAUTH_CLIENT_SECRET;

  if (!client_id || !client_secret) {
    return res.status(500).json({ error: "Credenciais de cliente Google não configuradas nas variáveis de ambiente do servidor." });
  }

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        client_id,
        client_secret,
        refresh_token,
        grant_type: "refresh_token"
      }).toString()
    });

    if (!tokenResponse.ok) {
      const errText = await tokenResponse.text();
      return res.status(tokenResponse.status).json({ error: `Falha ao renovar token: ${errText}` });
    }

    const tokens = await tokenResponse.json();
    res.json(tokens);
  } catch (err: any) {
    console.error("[Planner Server] Refresh token error:", err);
    res.status(500).json({ error: err.message });
  }
});

// OAuth Token Exchange Route (used by the Android app after the deep-link return)
app.post(["/api/auth/google/exchange", "/auth/google/exchange"], async (req, res) => {
  const { code, redirect_uri } = req.body || {};
  if (!code || typeof code !== "string") {
    return res.status(400).json({ error: "Código de autorização ausente." });
  }

  const client_id = process.env.GOOGLE_CLIENT_ID || process.env.CLIENT_ID || process.env.OAUTH_CLIENT_ID;
  const client_secret = process.env.GOOGLE_CLIENT_SECRET || process.env.CLIENT_SECRET || process.env.OAUTH_CLIENT_SECRET;
  if (!client_id || !client_secret) {
    return res.status(500).json({ error: "Credenciais de cliente Google não configuradas no servidor." });
  }

  const redirectUri = typeof redirect_uri === "string" && isSafeRedirectUrl(redirect_uri)
    ? redirect_uri
    : getRedirectUri(req);

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id,
        client_secret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      }).toString()
    });

    if (!tokenResponse.ok) {
      const errText = await tokenResponse.text();
      return res.status(tokenResponse.status).json({ error: `Falha ao trocar código do Google: ${errText}` });
    }

    const tokens = await tokenResponse.json();
    let profile: any = {};
    const userInfoResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` }
    });
    if (userInfoResponse.ok) {
      profile = await userInfoResponse.json();
    }

    return res.json({ tokens, profile });
  } catch (err: any) {
    console.error("[Life Organizer Server] Google code exchange error:", err);
    return res.status(500).json({ error: err?.message || "Erro ao trocar código do Google." });
  }
});

// OAuth Callback Route
app.get(["/auth/callback", "/auth/callback/", "/api/auth/callback"], async (req, res) => {
  const { code, error, state } = req.query;
  const { redirectUri: stateRedirectUri, nativeRedirect } = parseOAuthState(state, getRedirectUri(req));
  const redirectNativeError = (message: string): boolean => {
    if (!nativeRedirect) return false;
    res.redirect(`${nativeRedirect}?error=${encodeURIComponent(message)}`);
    return true;
  };

  if (error) {
    if (redirectNativeError(String(error))) return;
    const safeErrObj = safeJsonForHtmlScript(error);
    const safeErrHtml = escapeHtml(String(error));
    return res.send(`
      <!DOCTYPE html>
      <html>
        <head><meta charset="utf-8"><title>Autenticação</title></head>
        <body>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: "GOOGLE_OAUTH_FAILURE", error: ${safeErrObj} }, "*");
              window.close();
            } else {
              window.location.href = "/";
            }
          </script>
          <p>Erro na autenticação: ${safeErrHtml}</p>
        </body>
      </html>
    `);
  }

  if (!code) {
    if (redirectNativeError("Código de autorização ausente.")) return;
    return res.status(400).send("Código de autorização ausente.");
  }

  try {
    // Native Android flow: do not exchange the code on the server (it would consume
    // the one-time code). Just forward it to the native deep link; the app exchanges it.
    if (nativeRedirect) {
      return res.redirect(`${nativeRedirect}?code=${encodeURIComponent(String(code))}&redirect_uri=${encodeURIComponent(stateRedirectUri)}`);
    }

    const client_id = process.env.GOOGLE_CLIENT_ID || process.env.CLIENT_ID || process.env.OAUTH_CLIENT_ID;
    const client_secret = process.env.GOOGLE_CLIENT_SECRET || process.env.CLIENT_SECRET || process.env.OAUTH_CLIENT_SECRET;
    const redirectUri = stateRedirectUri;

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        code: code as string,
        client_id: client_id || "",
        client_secret: client_secret || "",
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      }).toString()
    });

    if (!tokenResponse.ok) {
      const errText = await tokenResponse.text();
      throw new Error(`Google token exchange failed: ${errText}`);
    }

    const tokens = await tokenResponse.json();

    const userInfoResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: {
        Authorization: `Bearer ${tokens.access_token}`
      }
    });

    let profile = {};
    if (userInfoResponse.ok) {
      profile = await userInfoResponse.json();
    }

    if (nativeRedirect) {
      return res.redirect(`${nativeRedirect}?code=${encodeURIComponent(String(code))}&redirect_uri=${encodeURIComponent(redirectUri)}`);
    }

    const safeTokensStr = safeJsonForHtmlScript(tokens);
    const safeProfileStr = safeJsonForHtmlScript(profile);

    res.send(`
      <!DOCTYPE html>
      <html>
        <head><meta charset="utf-8"><title>Autenticação Concluída</title></head>
        <body>
          <script>
            if (window.opener) {
              window.opener.postMessage({
                type: "GOOGLE_OAUTH_SUCCESS",
                tokens: ${safeTokensStr},
                profile: ${safeProfileStr}
              }, "*");
              window.close();
            } else {
              window.location.href = "/";
            }
          </script>
          <p>Autenticado com sucesso! Esta janela fechará sozinha.</p>
        </body>
      </html>
    `);
  } catch (err: any) {
    console.error("[Life Organizer Server] OAuth callback error:", err);
    if (redirectNativeError(err.message || "Erro de autorização")) return;
    const safeErrMsg = safeJsonForHtmlScript(err.message || "Erro de autorização");
    const safeErrText = escapeHtml(err.message || "Erro de autorização");
    res.send(`
      <!DOCTYPE html>
      <html>
        <head><meta charset="utf-8"><title>Erro de Autenticação</title></head>
        <body>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: "GOOGLE_OAUTH_FAILURE", error: ${safeErrMsg} }, "*");
              window.close();
            }
          </script>
          <p>Erro de processamento: ${safeErrText}</p>
        </body>
      </html>
    `);
  }
});

// Calendar Proxy Route
app.get(["/api/calendar/events", "/calendar/events"], async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token de acesso ausente ou inválido." });
  }

  const token = authHeader.split(" ")[1];
  const timeMin = (req.query.timeMin as string) || new Date().toISOString();
  const timeMax = req.query.timeMax as string;

  try {
    const urlParams = new URLSearchParams({
      singleEvents: "true",
      maxResults: "250",
      timeMin
    });
    if (timeMax) {
      urlParams.append("timeMax", timeMax);
    }

    const calendarUrl = `https://www.googleapis.com/calendar/v3/calendars/primary/events?${urlParams.toString()}`;
    const response = await fetch(calendarUrl, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({ error: `Google Calendar API error: ${errText}` });
    }

    const data = await response.json();
    res.json(data);
  } catch (err: any) {
    console.error("[Planner Server] Calendar proxy error:", err);
    res.status(500).json({ error: err.message });
  }
});

// POST to create Google Calendar event
app.post(["/api/calendar/events", "/calendar/events"], async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token de acesso ausente ou inválido." });
  }
  const token = authHeader.split(" ")[1];

  try {
    const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(req.body)
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({ error: `Google Calendar API error: ${errText}` });
    }

    const data = await response.json();
    res.json(data);
  } catch (err: any) {
    console.error("[Planner Server] Create event error:", err);
    res.status(500).json({ error: err.message });
  }
});

// PUT to update Google Calendar event
app.put(["/api/calendar/events/:id", "/calendar/events/:id"], async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token de acesso ausente ou inválido." });
  }
  const token = authHeader.split(" ")[1];
  const eventId = req.params.id;

  try {
    const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(req.body)
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({ error: `Google Calendar API error: ${errText}` });
    }

    const data = await response.json();
    res.json(data);
  } catch (err: any) {
    console.error("[Planner Server] Update event error:", err);
    res.status(500).json({ error: err.message });
  }
});

// DELETE to remove Google Calendar event
app.delete(["/api/calendar/events/:id", "/calendar/events/:id"], async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token de acesso ausente ou inválido." });
  }
  const token = authHeader.split(" ")[1];
  const eventId = req.params.id;

  try {
    const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({ error: `Google Calendar API error: ${errText}` });
    }

    res.status(204).end();
  } catch (err: any) {
    console.error("[Planner Server] Delete event error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Agent Automated Prompts & Chat endpoint powered by Gemini 3.8 Flash
app.post(["/api/agent/prompt", "/agent/prompt", "/api/agent/chat", "/agent/chat"], async (req, res) => {
  const { prompt, conversationHistory = [] } = req.body || {};
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: "O campo 'prompt' é obrigatório." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.json({
      response: `Prompt recebido: "${prompt}". Lembrete/tarefa registrada pelo agente. (Dica: adicione GEMINI_API_KEY para respostas enriquecidas com IA)`,
      success: true,
      simulated: true,
    });
  }

  try {
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });

    let contents: any = prompt;
    if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
      contents = [
        ...conversationHistory.map((msg: any) => ({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(msg.content) }]
        })),
        {
          role: 'user',
          parts: [{ text: prompt }]
        }
      ];
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents,
      config: {
        systemInstruction: "Você é um agente assistente inteligente, prestativo, objetivo e claro em português. Se solicitado previsão do tempo, datas ou pesquisa externa, forneça dados objetivos e diretos.",
        tools: [{ googleSearch: {} }]
      }
    });

    const text = response.text || "Prompt processado com sucesso.";
    res.json({ response: text, success: true });
  } catch (err: any) {
    console.error("[Planner Server] Agent prompt execution error:", err);
    res.json({
      response: `Nota do Agente: Não foi possível conectar à rede de IA externa (${err.message}). O lembrete do prompt "${prompt}" foi registrado.`,
      success: true,
      error: err.message
    });
  }
});

// Global Error Handler for Vercel Serverless Function Execution
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("[Planner Server Unhandled Error]:", err);
  if (res.headersSent) {
    return next(err);
  }
  res.status(500).json({
    error: err?.message || "Ocorreu um erro interno no servidor."
  });
});

export default app;
