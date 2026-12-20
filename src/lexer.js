// BullScript (BS) Lexer
// Handles indentation-based blocks (INDENT / DEDENT), keywords, operators,
// and double-quoted string interpolation ("Hello, {who}").

const KEYWORDS = new Set([
  'func',
  'async',
  'return',
  'if',
  'elif',
  'else',
  'for',
  'in',
  'while',
  'break',
  'continue',
  'true',
  'false',
  'null',
  'is',
  'isnt',
  'and',
  'or',
  'not',
  'fetch',
  'await',
  'all',
  'end',
]);

export class LexerError extends Error {
  constructor(message, line, col) {
    super(`Lexer error at line ${line}, col ${col}: ${message}`);
    this.name = 'LexerError';
    this.line = line;
    this.col = col;
  }
}

export function tokenize(source) {
  const input = source.replace(/\r\n?/g, '\n');
  const tokens = [];
  const indentStack = [0];
  let i = 0;
  let line = 1;
  let col = 1;
  let atLineStart = true;
  let parenDepth = 0; // Inside (), [], {}, ignore indentation/newlines for clean multiline literals

  const push = (type, value, tokLine = line, tokCol = col) => {
    tokens.push({ type, value, line: tokLine, col: tokCol });
  };

  const peek = (offset = 0) => input[i + offset] ?? '';

  const advance = () => {
    const ch = input[i++];
    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  const readString = (quote) => {
    const startLine = line;
    const startCol = col;
    advance(); // consume opening quote

    if (quote === "'") {
      // Single-quoted strings are literal (no interpolation)
      let raw = '';
      while (i < input.length && peek() !== "'") {
        if (peek() === '\\') {
          raw += advance();
          if (i < input.length) raw += advance();
        } else {
          raw += advance();
        }
      }
      if (peek() !== "'") {
        throw new LexerError('Unterminated single-quoted string', startLine, startCol);
      }
      advance(); // consume closing quote
      push('STRING', raw, startLine, startCol);
      return;
    }

    // Double-quoted strings support {expr} interpolation
    const parts = [];
    let buf = '';
    let hasInterp = false;

    while (i < input.length && peek() !== '"') {
      const ch = peek();
      if (ch === '\\') {
        advance();
        const next = peek();
        if (next === '{' || next === '}' || next === '"' || next === '\\') {
          buf += advance();
        } else {
          buf += '\\' + advance();
        }
      } else if (ch === '{') {
        hasInterp = true;
        if (buf.length > 0) {
          parts.push({ kind: 'text', value: buf });
          buf = '';
        }
        advance(); // consume '{'
        let depth = 1;
        let exprSrc = '';
        const exprLine = line;
        const exprCol = col;
        while (i < input.length && depth > 0) {
          const c = peek();
          if (c === '{') {
            depth++;
            exprSrc += advance();
          } else if (c === '}') {
            depth--;
            if (depth > 0) exprSrc += advance();
            else advance(); // consume matching '}'
          } else if (c === '"' || c === "'") {
            const q = advance();
            exprSrc += q;
            while (i < input.length && peek() !== q) {
              if (peek() === '\\') exprSrc += advance();
              if (i < input.length) exprSrc += advance();
            }
            if (i < input.length) exprSrc += advance();
          } else {
            exprSrc += advance();
          }
        }
        if (depth !== 0) {
          throw new LexerError('Unterminated interpolation expression in string', exprLine, exprCol);
        }
        parts.push({ kind: 'expr', value: exprSrc.trim(), line: exprLine, col: exprCol });
      } else {
        buf += advance();
      }
    }

    if (peek() !== '"') {
      throw new LexerError('Unterminated double-quoted string', startLine, startCol);
    }
    advance(); // consume closing quote

    if (hasInterp) {
      if (buf.length > 0) parts.push({ kind: 'text', value: buf });
      push('TSTRING', parts, startLine, startCol);
    } else {
      push('STRING', buf, startLine, startCol);
    }
  };

  while (i < input.length) {
    // Handle indentation at start of each logical line (when not inside brackets)
    if (atLineStart && parenDepth === 0) {
      let spaces = 0;
      const lineStartIdx = i;
      while (i < input.length) {
        const ch = peek();
        if (ch === ' ') {
          spaces += 1;
          advance();
        } else if (ch === '\t') {
          spaces += 2;
          advance();
        } else {
          break;
        }
      }

      // Skip blank lines and full-line comments
      const next = peek();
      if (next === '\n') {
        advance();
        continue;
      }
      if (next === '#' || (next === '/' && peek(1) === '/')) {
        while (i < input.length && peek() !== '\n') advance();
        continue;
      }
      if (i >= input.length) {
        break;
      }

      const currentIndent = indentStack[indentStack.length - 1];
      if (spaces > currentIndent) {
        indentStack.push(spaces);
        push('INDENT', spaces, line, 1);
      } else if (spaces < currentIndent) {
        while (indentStack.length > 1 && spaces < indentStack[indentStack.length - 1]) {
          indentStack.pop();
          push('DEDENT', spaces, line, 1);
        }
        if (spaces !== indentStack[indentStack.length - 1]) {
          throw new LexerError(
            `Inconsistent indentation (got ${spaces} spaces, expected ${indentStack[indentStack.length - 1]})`,
            line,
            1
          );
        }
      }
      void lineStartIdx;
      atLineStart = false;
    }

    const ch = peek();

    // Horizontal whitespace
    if (ch === ' ' || ch === '\t') {
      advance();
      continue;
    }

    // Newline
    if (ch === '\n') {
      advance();
      if (parenDepth === 0) {
        // Avoid duplicate NEWLINE tokens
        const last = tokens[tokens.length - 1];
        if (last && last.type !== 'NEWLINE' && last.type !== 'INDENT' && last.type !== 'DEDENT') {
          push('NEWLINE', '\\n', line - 1, col);
        }
        atLineStart = true;
      }
      continue;
    }

    // Comments
    if (ch === '#' || (ch === '/' && peek(1) === '/')) {
      while (i < input.length && peek() !== '\n') advance();
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'") {
      readString(ch);
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      let num = '';
      while (i < input.length && /[0-9]/.test(peek())) num += advance();
      if (peek() === '.' && /[0-9]/.test(peek(1))) {
        num += advance();
        while (i < input.length && /[0-9]/.test(peek())) num += advance();
      }
      push('NUMBER', num, startLine, startCol);
      continue;
    }

    // Identifiers and keywords
    if (/[a-zA-Z_$]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      let id = '';
      while (i < input.length && /[a-zA-Z0-9_$]/.test(peek())) id += advance();
      if (KEYWORDS.has(id)) {
        push('KW', id, startLine, startCol);
      } else {
        push('IDENT', id, startLine, startCol);
      }
      continue;
    }

    // Two- or three-character operators
    const startLine = line;
    const startCol = col;
    const three = input.slice(i, i + 3);
    if (three === '===' || three === '!==' || three === '...') {
      advance(); advance(); advance();
      push('OP', three, startLine, startCol);
      continue;
    }

    const two = input.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '=>', '?.', '??', '&&', '||'].includes(two)) {
      advance(); advance();
      push('OP', two, startLine, startCol);
      continue;
    }

    // Single-character punctuation / operators
    if (ch === '(' || ch === '[' || ch === '{') {
      parenDepth++;
      push('PUNCT', advance(), startLine, startCol);
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      parenDepth = Math.max(0, parenDepth - 1);
      push('PUNCT', advance(), startLine, startCol);
      continue;
    }
    if (',.:;'.includes(ch)) {
      push('PUNCT', advance(), startLine, startCol);
      continue;
    }
    if ('+-*/%<>=!'.includes(ch)) {
      push('OP', advance(), startLine, startCol);
      continue;
    }

    throw new LexerError(`Unexpected character '${ch}'`, startLine, startCol);
  }

  // Close trailing line and any remaining indentation blocks
  const last = tokens[tokens.length - 1];
  if (last && last.type !== 'NEWLINE' && last.type !== 'DEDENT') {
    push('NEWLINE', '\\n');
  }
  while (indentStack.length > 1) {
    indentStack.pop();
    push('DEDENT', 0);
  }
  push('EOF', null);
  return tokens;
}
