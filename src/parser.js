// BullScript (BS) Parser
// Recursive-descent parser turning tokens into a clean AST.

import { tokenize } from './lexer.js';

export class ParseError extends Error {
  constructor(message, token) {
    const loc = token ? `line ${token.line}, col ${token.col}` : 'EOF';
    super(`Parse error at ${loc}: ${message}`);
    this.name = 'ParseError';
    this.token = token;
  }
}

export function parse(source) {
  const tokens = tokenize(source);
  return parseTokens(tokens);
}

export function parseExpressionSource(source) {
  const tokens = tokenize(source);
  const p = new Parser(tokens);
  p.skipNewlines();
  const expr = p.parseExpression();
  return expr;
}

function parseTokens(tokens) {
  const p = new Parser(tokens);
  const body = [];
  while (!p.isAtEnd()) {
    p.skipNewlines();
    if (p.isAtEnd()) break;
    body.push(p.parseStatement());
  }
  return { type: 'Program', body };
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  peek(offset = 0) {
    return this.tokens[this.pos + offset] ?? { type: 'EOF', value: null, line: 0, col: 0 };
  }

  advance() {
    return this.tokens[this.pos++];
  }

  isAtEnd() {
    return this.peek().type === 'EOF';
  }

  check(type, value) {
    const t = this.peek();
    if (t.type !== type) return false;
    if (value !== undefined && t.value !== value) return false;
    return true;
  }

  match(type, value) {
    if (this.check(type, value)) {
      return this.advance();
    }
    return null;
  }

  expect(type, value, message) {
    const t = this.peek();
    if (this.check(type, value)) {
      return this.advance();
    }
    throw new ParseError(message ?? `Expected ${value ?? type}, got ${t.type}(${t.value})`, t);
  }

  skipNewlines() {
    while (this.check('NEWLINE') || this.check('PUNCT', ';')) {
      this.advance();
    }
  }

  consumeEndOfStatement() {
    while (this.check('NEWLINE') || this.check('PUNCT', ';')) {
      this.advance();
    }
  }

  parseBlock() {
    this.skipNewlines();
    if (!this.match('INDENT')) {
      throw new ParseError('Expected an indented block', this.peek());
    }
    const body = [];
    while (!this.isAtEnd() && !this.check('DEDENT')) {
      this.skipNewlines();
      if (this.check('DEDENT') || this.isAtEnd()) break;
      if (this.match('KW', 'end')) {
        this.consumeEndOfStatement();
        break;
      }
      body.push(this.parseStatement());
    }
    this.match('DEDENT');
    return body;
  }

  parseStatement() {
    const tok = this.peek();

    if (this.check('KW', 'async') && this.peek(1).type === 'KW' && this.peek(1).value === 'func') {
      this.advance(); // consume 'async'
      return this.parseFuncDecl(true);
    }
    if (this.check('KW', 'func')) {
      return this.parseFuncDecl(false);
    }
    if (this.check('KW', 'if')) {
      return this.parseIf();
    }
    if (this.check('KW', 'for')) {
      return this.parseFor();
    }
    if (this.check('KW', 'while')) {
      return this.parseWhile();
    }
    if (this.check('KW', 'return')) {
      return this.parseReturn();
    }
    if (this.match('KW', 'break')) {
      this.consumeEndOfStatement();
      return { type: 'BreakStatement' };
    }
    if (this.match('KW', 'continue')) {
      this.consumeEndOfStatement();
      return { type: 'ContinueStatement' };
    }
    if (this.match('KW', 'end')) {
      this.consumeEndOfStatement();
      return { type: 'EmptyStatement' };
    }

    // Expression, assignment, or parentheseless call statement
    const expr = this.parseExpression();

    // Assignment: x = expr, obj.prop = expr, x += expr
    if (
      this.check('OP', '=') ||
      this.check('OP', '+=') ||
      this.check('OP', '-=') ||
      this.check('OP', '*=') ||
      this.check('OP', '/=')
    ) {
      const op = this.advance().value;
      const value = this.parseExpression();
      this.consumeEndOfStatement();
      return { type: 'Assignment', operator: op, target: expr, value };
    }

    // Optional parentheses for simple calls:
    //   say "Hello, {who}"
    //   greet name
    //   log "sum:", a + b
    if (this.isCallTarget(expr) && this.canStartImplicitArg(this.peek())) {
      const args = [this.parseExpression()];
      while (this.match('PUNCT', ',')) {
        args.push(this.parseExpression());
      }
      this.consumeEndOfStatement();
      return {
        type: 'ExpressionStatement',
        expression: { type: 'CallExpression', callee: expr, args },
      };
    }

    this.consumeEndOfStatement();
    if (!tok) return { type: 'EmptyStatement' };
    return { type: 'ExpressionStatement', expression: expr };
  }

  isCallTarget(node) {
    return node.type === 'Identifier' || node.type === 'MemberExpression';
  }

  canStartImplicitArg(tok) {
    if (!tok) return false;
    if (tok.type === 'NEWLINE' || tok.type === 'EOF' || tok.type === 'DEDENT' || tok.type === 'INDENT') {
      return false;
    }
    if (tok.type === 'IDENT' || tok.type === 'NUMBER' || tok.type === 'STRING' || tok.type === 'TSTRING') {
      return true;
    }
    if (tok.type === 'PUNCT' && (tok.value === '[' || tok.value === '{' || tok.value === '(')) {
      return true;
    }
    if (
      tok.type === 'KW' &&
      ['true', 'false', 'null', 'not', 'fetch', 'await'].includes(tok.value)
    ) {
      return true;
    }
    return false;
  }

  parseFuncDecl(isAsync) {
    this.expect('KW', 'func');
    const nameTok = this.expect('IDENT', undefined, 'Expected function name');
    const params = [];

    if (this.match('PUNCT', '(')) {
      if (!this.check('PUNCT', ')')) {
        do {
          const p = this.expect('IDENT', undefined, 'Expected parameter name');
          let defaultValue = null;
          if (this.match('OP', '=')) {
            defaultValue = this.parseExpression();
          }
          params.push({ name: p.value, defaultValue });
        } while (this.match('PUNCT', ','));
      }
      this.expect('PUNCT', ')', 'Expected ) after parameter list');
    }

    const body = this.parseBlock();
    return {
      type: 'FunctionDeclaration',
      name: nameTok.value,
      params,
      body,
      async: isAsync,
    };
  }

  parseIf() {
    this.expect('KW', 'if');
    const test = this.parseExpression();
    const consequent = this.parseBlock();
    let alternate = null;

    this.skipNewlines();
    if (this.check('KW', 'elif')) {
      alternate = this.parseElif();
    } else if (this.check('KW', 'else')) {
      this.advance();
      if (this.check('KW', 'if')) {
        alternate = this.parseIf();
      } else {
        alternate = this.parseBlock();
      }
    }

    return { type: 'IfStatement', test, consequent, alternate };
  }

  parseElif() {
    this.expect('KW', 'elif');
    const test = this.parseExpression();
    const consequent = this.parseBlock();
    let alternate = null;

    this.skipNewlines();
    if (this.check('KW', 'elif')) {
      alternate = this.parseElif();
    } else if (this.check('KW', 'else')) {
      this.advance();
      if (this.check('KW', 'if')) {
        alternate = this.parseIf();
      } else {
        alternate = this.parseBlock();
      }
    }

    return { type: 'IfStatement', test, consequent, alternate };
  }

  parseFor() {
    this.expect('KW', 'for');
    const id = this.expect('IDENT', undefined, 'Expected loop variable name');
    this.expect('KW', 'in', 'Expected "in" in for loop');
    const iterable = this.parseExpression();
    const body = this.parseBlock();
    return { type: 'ForInStatement', variable: id.value, iterable, body };
  }

  parseWhile() {
    this.expect('KW', 'while');
    const test = this.parseExpression();
    const body = this.parseBlock();
    return { type: 'WhileStatement', test, body };
  }

  parseReturn() {
    this.expect('KW', 'return');
    if (this.check('NEWLINE') || this.check('EOF') || this.check('DEDENT') || this.check('PUNCT', ';')) {
      this.consumeEndOfStatement();
      return { type: 'ReturnStatement', argument: null };
    }
    const argument = this.parseExpression();
    this.consumeEndOfStatement();
    return { type: 'ReturnStatement', argument };
  }

  // --- Expressions (precedence low -> high) ---

  parseExpression() {
    return this.parseOr();
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.check('KW', 'or') || this.check('OP', '||')) {
      this.advance();
      const right = this.parseAnd();
      left = { type: 'LogicalExpression', operator: '||', left, right };
    }
    return left;
  }

  parseAnd() {
    let left = this.parseNullish();
    while (this.check('KW', 'and') || this.check('OP', '&&')) {
      this.advance();
      const right = this.parseNullish();
      left = { type: 'LogicalExpression', operator: '&&', left, right };
    }
    return left;
  }

  parseNullish() {
    let left = this.parseEquality();
    while (this.match('OP', '??')) {
      const right = this.parseEquality();
      left = { type: 'LogicalExpression', operator: '??', left, right };
    }
    return left;
  }

  parseEquality() {
    let left = this.parseComparison();
    while (
      this.check('KW', 'is') ||
      this.check('KW', 'isnt') ||
      this.check('OP', '==') ||
      this.check('OP', '!=') ||
      this.check('OP', '===') ||
      this.check('OP', '!==')
    ) {
      const tok = this.advance();
      let operator = tok.value;
      // BullScript sane equality: == / is -> ===, != / isnt -> !==
      if (operator === 'is' || operator === '==') operator = '===';
      if (operator === 'isnt' || operator === '!=') operator = '!==';
      const right = this.parseComparison();
      left = { type: 'BinaryExpression', operator, left, right };
    }
    return left;
  }

  parseComparison() {
    let left = this.parseAdditive();
    while (
      this.check('OP', '<') ||
      this.check('OP', '>') ||
      this.check('OP', '<=') ||
      this.check('OP', '>=')
    ) {
      const operator = this.advance().value;
      const right = this.parseAdditive();
      left = { type: 'BinaryExpression', operator, left, right };
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.check('OP', '+') || this.check('OP', '-')) {
      const operator = this.advance().value;
      const right = this.parseMultiplicative();
      left = { type: 'BinaryExpression', operator, left, right };
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    while (this.check('OP', '*') || this.check('OP', '/') || this.check('OP', '%')) {
      const operator = this.advance().value;
      const right = this.parseUnary();
      left = { type: 'BinaryExpression', operator, left, right };
    }
    return left;
  }

  parseUnary() {
    if (this.check('KW', 'not') || this.check('OP', '!')) {
      this.advance();
      return { type: 'UnaryExpression', operator: '!', argument: this.parseUnary() };
    }
    if (this.match('OP', '-')) {
      return { type: 'UnaryExpression', operator: '-', argument: this.parseUnary() };
    }
    if (this.match('OP', '+')) {
      return { type: 'UnaryExpression', operator: '+', argument: this.parseUnary() };
    }
    if (this.check('KW', 'fetch')) {
      return this.parseFetch();
    }
    if (this.check('KW', 'await')) {
      return this.parseAwait();
    }
    return this.parsePostfix();
  }

  parseFetch() {
    this.expect('KW', 'fetch');
    if (this.match('KW', 'all')) {
      const target = this.parsePostfix();
      let fallback = null;
      if (this.match('KW', 'or')) {
        fallback = this.parseAnd();
      }
      return { type: 'FetchAllExpression', argument: target, fallback };
    }
    const url = this.parsePostfix();
    let fallback = null;
    if (this.match('KW', 'or')) {
      fallback = this.parseAnd();
    }
    return { type: 'FetchExpression', url, fallback };
  }

  parseAwait() {
    this.expect('KW', 'await');
    if (this.match('KW', 'all')) {
      const target = this.parsePostfix();
      return { type: 'AwaitAllExpression', argument: target };
    }
    const argument = this.parseUnary();
    return { type: 'AwaitExpression', argument };
  }

  parsePostfix() {
    let expr = this.parsePrimary();

    while (true) {
      // Explicit non-null assertion opt-out: user!.profile
      if (this.check('OP', '!') && this.peek(1).type === 'PUNCT' && this.peek(1).value === '.') {
        this.advance(); // consume '!'
        this.advance(); // consume '.'
        const prop = this.expect('IDENT', undefined, 'Expected property name after !.');
        expr = {
          type: 'MemberExpression',
          object: expr,
          property: prop.value,
          computed: false,
          optional: false,
        };
        continue;
      }

      // Explicit non-null computed access: items![0]
      if (this.check('OP', '!') && this.peek(1).type === 'PUNCT' && this.peek(1).value === '[') {
        this.advance(); // consume '!'
        this.advance(); // consume '['
        const prop = this.parseExpression();
        this.expect('PUNCT', ']', 'Expected ] after index expression');
        expr = {
          type: 'MemberExpression',
          object: expr,
          property: prop,
          computed: true,
          optional: false,
        };
        continue;
      }

      // Standard dot access -> optional chaining by default!
      if (this.match('PUNCT', '.')) {
        const prop = this.expect('IDENT', undefined, 'Expected property name after .');
        expr = {
          type: 'MemberExpression',
          object: expr,
          property: prop.value,
          computed: false,
          optional: true,
        };
        continue;
      }

      // Explicit optional dot access
      if (this.match('OP', '?.')) {
        const prop = this.expect('IDENT', undefined, 'Expected property name after ?.');
        expr = {
          type: 'MemberExpression',
          object: expr,
          property: prop.value,
          computed: false,
          optional: true,
        };
        continue;
      }

      // Computed member access: items[0] -> items?.[0]
      if (this.match('PUNCT', '[')) {
        const prop = this.parseExpression();
        this.expect('PUNCT', ']', 'Expected ] after index expression');
        expr = {
          type: 'MemberExpression',
          object: expr,
          property: prop,
          computed: true,
          optional: true,
        };
        continue;
      }

      // Function call: fn(a, b)
      if (this.match('PUNCT', '(')) {
        const args = [];
        if (!this.check('PUNCT', ')')) {
          do {
            args.push(this.parseExpression());
          } while (this.match('PUNCT', ','));
        }
        this.expect('PUNCT', ')', 'Expected ) after arguments');
        expr = { type: 'CallExpression', callee: expr, args };
        continue;
      }

      break;
    }

    return expr;
  }

  parsePrimary() {
    const tok = this.peek();

    if (tok.type === 'NUMBER') {
      this.advance();
      return { type: 'NumberLiteral', value: tok.value };
    }
    if (tok.type === 'STRING') {
      this.advance();
      return { type: 'StringLiteral', value: tok.value };
    }
    if (tok.type === 'TSTRING') {
      this.advance();
      const parts = tok.value.map((part) => {
        if (part.kind === 'text') return { kind: 'text', value: part.value };
        return { kind: 'expr', node: parseExpressionSource(part.value) };
      });
      return { type: 'TemplateLiteral', parts };
    }
    if (this.match('KW', 'true')) {
      return { type: 'BooleanLiteral', value: true };
    }
    if (this.match('KW', 'false')) {
      return { type: 'BooleanLiteral', value: false };
    }
    if (this.match('KW', 'null')) {
      return { type: 'NullLiteral' };
    }
    if (tok.type === 'IDENT') {
      this.advance();
      return { type: 'Identifier', name: tok.value };
    }
    if (this.match('PUNCT', '(')) {
      const expr = this.parseExpression();
      this.expect('PUNCT', ')', 'Expected closing )');
      return { type: 'GroupedExpression', expression: expr };
    }
    if (this.match('PUNCT', '[')) {
      const elements = [];
      if (!this.check('PUNCT', ']')) {
        do {
          if (this.check('PUNCT', ']')) break; // allow trailing comma
          elements.push(this.parseExpression());
        } while (this.match('PUNCT', ','));
      }
      this.expect('PUNCT', ']', 'Expected closing ]');
      return { type: 'ArrayLiteral', elements };
    }
    if (this.match('PUNCT', '{')) {
      const properties = [];
      if (!this.check('PUNCT', '}')) {
        do {
          if (this.check('PUNCT', '}')) break; // allow trailing comma
          let key;
          let computed = false;
          if (this.check('IDENT') || this.check('KW')) {
            key = this.advance().value;
          } else if (this.check('STRING')) {
            key = JSON.stringify(this.advance().value);
          } else {
            throw new ParseError('Expected object property key', this.peek());
          }
          if (this.match('PUNCT', ':')) {
            const value = this.parseExpression();
            properties.push({ key, value, shorthand: false, computed });
          } else {
            properties.push({
              key,
              value: { type: 'Identifier', name: key },
              shorthand: true,
              computed,
            });
          }
        } while (this.match('PUNCT', ','));
      }
      this.expect('PUNCT', '}', 'Expected closing }');
      return { type: 'ObjectLiteral', properties };
    }

    throw new ParseError(`Unexpected token ${tok.type}(${tok.value})`, tok);
  }
}
