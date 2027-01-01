/** Appareil et navigateur, pour montrer la bonne procédure d'installation. */
export type Os = 'iphone' | 'ipad' | 'android' | 'windows' | 'mac' | 'linux' | 'other';
export type Browser = 'safari' | 'chrome' | 'edge' | 'samsung' | 'opera' | 'firefox' | 'other';
export interface Platform { os: Os; browser: Browser }
export type Guide = 'iphone' | 'ipad' | 'android' | 'android-firefox' | 'samsung' | 'chrome' | 'edge' | 'firefox-windows' | 'safari-mac' | 'none';

/** Un iPad se présente comme un Mac ; seul son écran tactile le trahit, aucun Mac n'en a. */
export function detect(ua: string, touchPoints: number): Platform {
  const os: Os = /iPhone|iPod/.test(ua) ? 'iphone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1) ? 'ipad' : /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : /Linux|CrOS|X11/.test(ua) ? 'linux' : 'other';
  const browser: Browser = /Edg(e|A|iOS)?\//.test(ua) ? 'edge' : /SamsungBrowser/.test(ua) ? 'samsung' : /OPR\/|OPT\/|Opera/.test(ua) ? 'opera' : /Firefox\/|FxiOS/.test(ua) ? 'firefox' : /Chrome\/|CriOS|Chromium/.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
  return { os, browser };
}
/** Procédure à afficher quand le navigateur ne laisse pas le site lancer l'installation. */
export function guideFor({ os, browser }: Platform): Guide {
  if (os === 'iphone' || os === 'ipad') return os;
  if (os === 'android') return browser === 'firefox' ? 'android-firefox' : browser === 'samsung' ? 'samsung' : 'android';
  if (browser === 'firefox') return os === 'windows' ? 'firefox-windows' : 'none';
  if (browser === 'safari') return os === 'mac' ? 'safari-mac' : 'none';
  return browser === 'edge' ? 'edge' : browser === 'chrome' ? 'chrome' : 'none';
}
/** Sur les appareils Apple, l'application installée a son propre stockage : elle ne voit pas les projets de Safari. */
export const splitStorage = ({ os, browser }: Platform) => os === 'iphone' || os === 'ipad' || (os === 'mac' && browser === 'safari');
