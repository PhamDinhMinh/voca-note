import { HOME_WEBVIEW_URL } from '@env';

/** Set in .env (see .env.example). Empty hides the home-screen panel. */
export const homeWebViewUrl: string = (HOME_WEBVIEW_URL ?? '').trim();
