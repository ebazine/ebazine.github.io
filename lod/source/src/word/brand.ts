// What the Word files need to look like Lod: the two typefaces and the mark. They are part of the program, because the page may not fetch anything.
import bodyBold from './fonts/atkinson-bold.ttf?inline';
import body from './fonts/atkinson-regular.ttf?inline';
import head from './fonts/familjen-grotesk-bold.ttf?inline';
import mark from './lod-mark.png?inline';
export const bytes = (url: string) => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), x => x.charCodeAt(0));
export const FONTS = () => [{ name: 'Atkinson Hyperlegible Next', data: bytes(body), bold: bytes(bodyBold) }, { name: 'Familjen Grotesk', data: bytes(head), bold: bytes(head) }];
export const LOD_MARK = { src: mark, w: 762, h: 342 };
