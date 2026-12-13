/**
 * The `pdf-parse` typings for the module path the spec imports.
 *
 * The package's entry point (`pdf-parse/index.js`) switches to a debug mode that reads a bundled
 * sample file when `module.parent` is undefined — which is what happens under Jest — so the spec
 * imports `pdf-parse/lib/pdf-parse.js` directly. The package ships no types.
 */
declare module 'pdf-parse/lib/pdf-parse.js' {
  interface IPdfParseResult {
    text: string;
    numpages: number;
  }
  const parse: (data: Uint8Array | Buffer) => Promise<IPdfParseResult>;
  export = parse;
}
