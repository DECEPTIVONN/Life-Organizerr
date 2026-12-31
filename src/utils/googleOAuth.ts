import { App as CapacitorApp } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import { apiUrl, getApiOrigin } from './apiUrl';

export const NATIVE_OAUTH_REDIRECT = 'com.plannerextraordinario.app://auth/callback';

interface ExternalBrowserPlugin {
  openExternalUrl(options: { url: string }): Promise<void>;
}

const NativeBrowser = registerPlugin<ExternalBrowserPlugin>('AppUpdater');

export interface GoogleOAuthResult {
  tokens: {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    [key: string]: any;
  };
  profile: {
    email: string;
    name?: string;
    picture?: string;
    [key: string]: any;
  };
}

async function fetchGoogleAuthUrl(scope: string): Promise<{ url: string; redirectUri: string }> {
  const origin = getApiOrigin();
  if (!origin) {
    throw new Error('Servidor de autenticação não configurado para o app Android.');
  }

  const redirectUri = `${origin}/auth/callback`;
  const params = new URLSearchParams({
    redirect_uri: redirectUri,
    scope,
    native_redirect: NATIVE_OAUTH_REDIRECT
  });

  let res: Response;
  try {
    res = await fetch(`${origin}/api/auth/google/url?${params.toString()}`);
  } catch (err) {
    throw new Error('Não foi possível conectar ao servidor de autenticação. Verifique sua conexão e tente novamente.');
  }
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível gerar URL do Google OAuth.');
  }
  if (!data.url) {
    throw new Error('URL de autenticação do Google não recebida.');
  }

  return { url: data.url, redirectUri };
}

async function exchangeGoogleCode(code: string, redirectUri: string): Promise<GoogleOAuthResult> {
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/auth/google/exchange'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, redirect_uri: redirectUri })
    });
  } catch (err) {
    throw new Error('Não foi possível conectar ao servidor para concluir o login. Verifique sua conexão e tente novamente.');
  }
  const data = await res.json().catch(() => ({}));

  if (!res.ok || !data.tokens || !data.profile) {
    throw new Error(data.error || 'Falha ao concluir o login com Google.');
  }
  if (!data.profile.email) {
    throw new Error('O Google não retornou o e-mail da conta.');
  }

  return { tokens: data.tokens, profile: data.profile };
}

/**
 * Opens the Google consent screen in the system browser and waits for the
 * deep link callback on Android. The backend exchanges the one-time code and
 * returns tokens + profile without exposing secrets in the URL.
 */
export async function startNativeGoogleOAuth(scope = 'calendar'): Promise<GoogleOAuthResult> {
  const { url, redirectUri } = await fetchGoogleAuthUrl(scope);

  return new Promise<GoogleOAuthResult>((resolve, reject) => {
    let settled = false;
    let removeListener: (() => void) | null = null;
    let timeoutId: number | null = null;

    const cleanup = () => {
      if (removeListener) {
        try { removeListener(); } catch {}
        removeListener = null;
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };

    const handleUrl = async (event: { url: string }) => {
      if (!event?.url || !event.url.startsWith(NATIVE_OAUTH_REDIRECT)) return;

      try {
        const query = event.url.split('?')[1]?.split('#')[0] || '';
        const params = new URLSearchParams(query);
        const error = params.get('error');
        if (error) {
          throw new Error(`Falha no login com Google: ${error}.`);
        }
        const code = params.get('code');
        if (!code) {
          throw new Error('Código de autenticação do Google não recebido.');
        }
        const redirect = params.get('redirect_uri') || redirectUri;
        const result = await exchangeGoogleCode(code, redirect);
        finish(() => resolve(result));
      } catch (err: any) {
        finish(() => reject(err));
      }
    };

    CapacitorApp.addListener('appUrlOpen', handleUrl)
      .then((handle) => {
        removeListener = () => { handle.remove(); };
        if (settled) {
          cleanup();
          return;
        }
        return NativeBrowser.openExternalUrl({ url }).catch(() => {
          window.open(url, '_system');
        });
      })
      .catch((err) => finish(() => reject(err)));

    timeoutId = window.setTimeout(() => {
      finish(() => reject(new Error('Tempo esgotado ao aguardar o login com Google. Tente novamente.')));
    }, 5 * 60 * 1000);
  });
}
