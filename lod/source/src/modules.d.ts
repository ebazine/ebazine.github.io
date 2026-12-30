declare module 'pdfjs-dist/legacy/build/pdf.min.mjs' { export * from 'pdfjs-dist'; }
declare module '*?url' { const url: string; export default url; }
interface ImportMeta { glob<T>(pattern: string, options: { eager: true; query?: string; import?: string }): Record<string, T>; }
