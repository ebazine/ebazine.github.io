// What the Word files need to look right: the typeface in two weights. It is part of the program, because the page may not fetch anything.
import bodyBold from './fonts/atkinson-bold.ttf?inline';
import body from './fonts/atkinson-regular.ttf?inline';
export const bytes = (url: string) => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), x => x.charCodeAt(0));
export const FONTS = () => [{ name: 'Atkinson Hyperlegible Next', data: bytes(body), bold: bytes(bodyBold) }];
