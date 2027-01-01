import { describe, expect, it } from 'vitest';
import { detect, guideFor, splitStorage } from '../../src/core/platform';

const KIT = 'AppleWebKit/605.1.15 (KHTML, like Gecko)', CR = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0';
const CASES: [string, string, number, string, boolean][] = [
  ['Safari iPhone', `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${KIT} Version/26.0 Mobile/15E148 Safari/604.1`, 5, 'iphone', true],
  ['Chrome iPhone', `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${KIT} CriOS/148.0 Mobile/15E148 Safari/604.1`, 5, 'iphone', true],
  ['iPad en mode ordinateur', `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${KIT} Version/26.0 Safari/605.1.15`, 5, 'ipad', true],
  ['iPad en mode mobile', `Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) ${KIT} Version/26.0 Mobile/15E148 Safari/604.1`, 5, 'ipad', true],
  ['Safari Mac', `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${KIT} Version/26.0 Safari/605.1.15`, 0, 'safari-mac', true],
  ['Chrome Mac', `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${CR} Safari/537.36`, 0, 'chrome', false],
  ['Chrome Windows', `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CR} Safari/537.36`, 0, 'chrome', false],
  ['Edge Windows tactile', `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CR} Safari/537.36 Edg/148.0`, 10, 'edge', false],
  ['Firefox Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0', 0, 'firefox-windows', false],
  ['Firefox Linux', 'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0', 0, 'none', false],
  ['Firefox Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0', 0, 'none', false],
  ['Chrome Android', `Mozilla/5.0 (Linux; Android 10; K) ${CR} Mobile Safari/537.36`, 5, 'android', false],
  ['Samsung', `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0 Mobile Safari/537.36`, 5, 'samsung', false],
  ['Firefox Android', 'Mozilla/5.0 (Android 15; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0', 5, 'android-firefox', false],
];
describe('procédure d’installation', () => it.each(CASES)('%s', (_, ua, touch, guide, split) => {
  const p = detect(ua, touch);
  expect(guideFor(p)).toBe(guide);
  expect(splitStorage(p)).toBe(split);
}));
