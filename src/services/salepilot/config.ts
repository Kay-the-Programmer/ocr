/** Public addresses only. There is no key or secret in this app to configure. */
const env = import.meta.env ?? ({} as ImportMetaEnv);
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function address(value: string | undefined, dev: string, live: string): string {
  const url = (value || (env.DEV ? dev : live)).replace(/\/+$/, '');
  if (!url.startsWith('https://') && !LOCAL.test(url)) throw new Error(`SalePilot must be reached over https: ${url}`);
  return url;
}

export const SALEPILOT_API = `${address(env.VITE_SALEPILOT_API_URL, 'http://localhost:5000', 'https://api.salepilot.space')}/api/v1`;
export const SALEPILOT_WEB = address(env.VITE_SALEPILOT_WEB_URL, 'http://localhost:5173', 'https://www.salepilot.space');
export const CLIENT_ID = 'stock-importer';
export const SCOPE = 'stores:read products:read products:write';
