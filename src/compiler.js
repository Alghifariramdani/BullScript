// BullScript (BS) Compiler Public API

import { parse } from './parser.js';
import { generate } from './codegen.js';

export { tokenize, LexerError } from './lexer.js';
export { parse, ParseError } from './parser.js';
export { generate } from './codegen.js';

/**
 * Compile BullScript source code into JavaScript.
 * @param {string} source - BullScript (.bs) source code
 * @returns {string} Generated JavaScript code
 */
export function compile(source) {
  const ast = parse(source);
  return generate(ast);
}
