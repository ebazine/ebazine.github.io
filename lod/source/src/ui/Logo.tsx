import { useLogo } from '../logo';
import { useLook } from '../look';
// The mark of Lod: the L is a wall and a floor, and the plumb hangs true beside it.
const OD = 'M65.86 56.99Q55.99 56.99 51.12 51.33Q46.25 45.66 46.25 36.12Q46.25 26.58 51.12 20.92Q55.99 15.26 65.86 15.26Q75.73 15.26 80.6 20.92Q85.47 26.58 85.47 36.12Q85.47 45.66 80.6 51.33Q75.73 56.99 65.86 56.99ZM65.86 49.84Q70.26 49.84 72.3 46.39Q74.34 42.95 74.34 36.09Q74.34 29.23 72.3 25.82Q70.26 22.41 65.86 22.41Q61.46 22.41 59.42 25.82Q57.38 29.23 57.38 36.09Q57.38 42.95 59.42 46.39Q61.46 49.84 65.86 49.84ZM103.38 56.8Q97.94 56.8 94.43 54.11Q90.92 51.43 89.2 46.72Q87.48 42.02 87.48 36.06Q87.48 29.9 89.23 25.26Q90.99 20.62 94.53 18.04Q98.08 15.45 103.38 15.45Q107.29 15.45 109.77 16.85Q112.25 18.24 113.71 20.62H115.3V3H126.03V56H116.1V50.83H114.51Q113.12 53.35 110.47 55.07Q107.82 56.8 103.38 56.8ZM106.42 49.24Q110.47 49.24 112.88 45.7Q115.3 42.15 115.3 36.12Q115.3 30.03 112.88 26.52Q110.47 23.01 106.42 23.01Q102.78 23.01 100.69 26.29Q98.61 29.57 98.61 36.12Q98.61 42.68 100.69 45.96Q102.78 49.24 106.42 49.24Z';
const Bob = ({ dark }: { dark: boolean }) => <><path d="M27.5 0h3v16h-3z" fill={dark ? 'var(--lime)' : 'var(--rep)'} /><path d="M29 13 18.5 21 29 41z" fill={dark ? 'var(--lime)' : 'var(--rep-line)'} /><path d="m29 13 10.5 8L29 41z" fill={dark ? 'var(--bob-2)' : 'var(--rep)'} /></>;
/** The whole name. On a dark ground the plumb is lime, on white it is plum. */
export function LodName({ size = 28, dark = true }: { size?: number; dark?: boolean }) {
  return <svg className="lod-name" role="img" aria-label="Lod" width={size * 127 / 57} height={size} viewBox="0 0 127 57"><path d={`M0 0h11v45h33v11H0z${OD}`} fill={dark ? '#fff' : 'var(--rep)'} /><Bob dark={dark} /></svg>;
}
/** The plumb alone, to mark a place on a line. */
export const Plumb = ({ size = 28 }: { size?: number }) => <svg className="plumb" aria-hidden="true" width={size * 0.75} height={size} viewBox="18.5 13 21 28"><path d="M29 13 18.5 21 29 41z" fill="var(--bob)" /><path d="m29 13 10.5 8L29 41z" fill="var(--bob-2)" /></svg>;
/** The user's own logo beside the mark of Lod. It stands on white, because most logos are made for paper. */
export function OwnPlate() { const logo = useLogo(), { look } = useLook(); return logo && look.logoOnTop ? <span className="plate"><img src={logo.src} alt="Your logo" /></span> : null; }

/** Marks everything that has to do with AI help. */
export const Spark = () => <svg className="spark" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M8 2l1.9 5.1L15 9l-5.1 1.9L8 16l-1.9-5.1L1 9l5.1-1.9zM15.5 12l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" fill="currentColor" /></svg>;
export const Lens = () => <svg className="spark" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M8.5 3a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12.7 12.7L17 17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>;

declare const __VERSION__: string;
/** The version that is running in this tab, beside the name on every page. */
export const Version = () => <span className="version"><span className="sr">, version </span><span aria-hidden="true">v</span>{__VERSION__}</span>;
