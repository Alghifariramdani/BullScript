// BullScript (BS) Code Generator
// Emits clean, readable, zero-dependency modern JavaScript.

function containsAwait(nodes) {
  const list = Array.isArray(nodes) ? nodes : [nodes];
  for (const node of list) {
    if (!node || typeof node !== 'object') continue;
    // Do not leak async requirement from nested functions
    if (node.type === 'FunctionDeclaration') continue;
    if (
      node.type === 'FetchExpression' ||
      node.type === 'FetchAllExpression' ||
      node.type === 'AwaitExpression' ||
      node.type === 'AwaitAllExpression'
    ) {
      return true;
    }
    for (const key of Object.keys(node)) {
      if (key === 'type') continue;
      const val = node[key];
      if (Array.isArray(val)) {
        if (containsAwait(val)) return true;
      } else if (val && typeof val === 'object') {
        if (containsAwait(val)) return true;
      }
    }
  }
  return false;
}

function escapeTemplateText(text) {
  return text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

export function generate(ast) {
  const ctx = {
    scopes: [new Set()],
    indent: 0,
  };

  const pad = () => '  '.repeat(ctx.indent);

  const isDeclared = (name) => {
    for (let i = ctx.scopes.length - 1; i >= 0; i--) {
      if (ctx.scopes[i].has(name)) return true;
    }
    return false;
  };

  const declare = (name) => {
    ctx.scopes[ctx.scopes.length - 1].add(name);
  };

  const pushScope = (names = []) => {
    ctx.scopes.push(new Set(names));
  };

  const popScope = () => {
    ctx.scopes.pop();
  };

  function emitBlock(stmts) {
    if (stmts.length === 0) return '{}';
    const lines = ['{'];
    ctx.indent++;
    for (const stmt of stmts) {
      const code = emitStatement(stmt);
      if (code !== '') {
        lines.push(`${pad()}${code}`);
      }
    }
    ctx.indent--;
    lines.push(`${pad()}}`);
    return lines.join('\n');
  }

  function emitStatement(node) {
    switch (node.type) {
      case 'EmptyStatement':
        return '';

      case 'FunctionDeclaration': {
        const isAsync = node.async || containsAwait(node.body);
        declare(node.name);
        const paramNames = node.params.map((p) => p.name);
        const paramsStr = node.params
          .map((p) => (p.defaultValue ? `${p.name} = ${emitExpr(p.defaultValue)}` : p.name))
          .join(', ');
        pushScope(paramNames);
        const bodyStr = emitBlock(node.body);
        popScope();
        return `${isAsync ? 'async ' : ''}function ${node.name}(${paramsStr}) ${bodyStr}`;
      }

      case 'IfStatement': {
        const test = emitExpr(node.test);
        pushScope();
        const cons = emitBlock(node.consequent);
        popScope();
        let out = `if (${test}) ${cons}`;
        if (node.alternate) {
          if (node.alternate.type === 'IfStatement') {
            out += ` else ${emitStatement(node.alternate)}`;
          } else {
            pushScope();
            const alt = emitBlock(node.alternate);
            popScope();
            out += ` else ${alt}`;
          }
        }
        return out;
      }

      case 'ForInStatement': {
        const iter = emitExpr(node.iterable);
        pushScope([node.variable]);
        const bodyStr = emitBlock(node.body);
        popScope();
        return `for (const ${node.variable} of ${iter}) ${bodyStr}`;
      }

      case 'WhileStatement': {
        const test = emitExpr(node.test);
        pushScope();
        const bodyStr = emitBlock(node.body);
        popScope();
        return `while (${test}) ${bodyStr}`;
      }

      case 'ReturnStatement':
        return node.argument ? `return ${emitExpr(node.argument)};` : 'return;';

      case 'BreakStatement':
        return 'break;';

      case 'ContinueStatement':
        return 'continue;';

      case 'Assignment': {
        const value = emitExpr(node.value);
        if (node.target.type === 'Identifier' && node.operator === '=') {
          if (!isDeclared(node.target.name)) {
            declare(node.target.name);
            return `let ${node.target.name} = ${value};`;
          }
          return `${node.target.name} = ${value};`;
        }
        // Assignment targets must NOT use optional chaining (invalid JS syntax)
        const target = emitAssignTarget(node.target);
        return `${target} ${node.operator} ${value};`;
      }

      case 'ExpressionStatement':
        return `${emitExpr(node.expression)};`;

      default:
        throw new Error(`Codegen: unknown statement type "${node.type}"`);
    }
  }

  function emitAssignTarget(node) {
    if (node.type === 'Identifier') return node.name;
    if (node.type === 'MemberExpression') {
      const obj = emitAssignTarget(node.object);
      if (node.computed) return `${obj}[${emitExpr(node.property)}]`;
      return `${obj}.${node.property}`;
    }
    return emitExpr(node);
  }

  function emitExpr(node) {
    switch (node.type) {
      case 'NumberLiteral':
        return node.value;

      case 'StringLiteral':
        return JSON.stringify(node.value);

      case 'TemplateLiteral': {
        const inner = node.parts
          .map((part) =>
            part.kind === 'text' ? escapeTemplateText(part.value) : `\${${emitExpr(part.node)}}`
          )
          .join('');
        return `\`${inner}\``;
      }

      case 'BooleanLiteral':
        return node.value ? 'true' : 'false';

      case 'NullLiteral':
        return 'null';

      case 'Identifier':
        return node.name;

      case 'GroupedExpression':
        return `(${emitExpr(node.expression)})`;

      case 'ArrayLiteral':
        return `[${node.elements.map(emitExpr).join(', ')}]`;

      case 'ObjectLiteral': {
        if (node.properties.length === 0) return '{}';
        const props = node.properties.map((p) =>
          p.shorthand ? p.key : `${p.key}: ${emitExpr(p.value)}`
        );
        return `{ ${props.join(', ')} }`;
      }

      case 'MemberExpression': {
        const obj = emitExpr(node.object);
        const op = node.optional ? '?.' : '';
        if (node.computed) {
          return `${obj}${op}[${emitExpr(node.property)}]`;
        }
        return `${obj}${node.optional ? '?.' : '.'}${node.property}`;
      }

      case 'CallExpression': {
        const args = node.args.map(emitExpr).join(', ');
        if (node.callee.type === 'Identifier' && node.callee.name === 'say') {
          return `console.log(${args})`;
        }
        const callee = emitExpr(node.callee);
        return `${callee}(${args})`;
      }

      case 'UnaryExpression':
        if (node.operator === '!') {
          return `!${emitExpr(node.argument)}`;
        }
        return `${node.operator}${emitExpr(node.argument)}`;

      case 'BinaryExpression':
        return `${emitExpr(node.left)} ${node.operator} ${emitExpr(node.right)}`;

      case 'LogicalExpression':
        return `${emitExpr(node.left)} ${node.operator} ${emitExpr(node.right)}`;

      case 'FetchExpression': {
        const url = emitExpr(node.url);
        if (node.fallback) {
          const fb = emitExpr(node.fallback);
          const wrapped = node.fallback.type === 'ObjectLiteral' ? `(${fb})` : fb;
          return `await fetch(${url}).catch(() => ${wrapped})`;
        }
        return `await fetch(${url})`;
      }

      case 'FetchAllExpression': {
        const arg = emitExpr(node.argument);
        if (node.fallback) {
          const fb = emitExpr(node.fallback);
          const wrapped = node.fallback.type === 'ObjectLiteral' ? `(${fb})` : fb;
          return `await Promise.all(${arg}).catch(() => ${wrapped})`;
        }
        return `await Promise.all(${arg})`;
      }

      case 'AwaitExpression':
        return `await ${emitExpr(node.argument)}`;

      case 'AwaitAllExpression':
        return `await Promise.all(${emitExpr(node.argument)})`;

      default:
        throw new Error(`Codegen: unknown expression type "${node.type}"`);
    }
  }

  const lines = [];
  for (const stmt of ast.body) {
    const code = emitStatement(stmt);
    if (code !== '') lines.push(code);
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}
