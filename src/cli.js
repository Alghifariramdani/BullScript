#!/usr/bin/env node
// BullScript (BS) CLI
// Usage:
//   bs compile <file.bs> [-o out.js]
//   bs run <file.bs>
//   bs <file.bs>           (prints compiled JS)

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { compile } from './compiler.js';

function printHelp() {
  console.log(`BullScript (BS) — simpler JavaScript

Usage:
  bs compile <file.bs> [-o output.js]   Compile .bs file to .js
  bs run <file.bs>                      Compile and execute .bs file
  bs <file.bs>                          Print compiled JS to stdout
  bs --help                             Show this help
`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    process.exit(args.length === 0 ? 1 : 0);
  }

  let command = 'compile';
  let fileArg = null;
  let outArg = null;

  if (args[0] === 'compile' || args[0] === 'run') {
    command = args[0];
    fileArg = args[1];
    const oIdx = args.indexOf('-o');
    if (oIdx !== -1 && args[oIdx + 1]) {
      outArg = args[oIdx + 1];
    }
  } else {
    fileArg = args[0];
    const oIdx = args.indexOf('-o');
    if (oIdx !== -1 && args[oIdx + 1]) {
      outArg = args[oIdx + 1];
    }
  }

  if (!fileArg) {
    console.error('Error: missing input .bs file');
    process.exit(1);
  }

  const inputPath = path.resolve(fileArg);
  if (!fs.existsSync(inputPath)) {
    console.error(`Error: file not found: ${inputPath}`);
    process.exit(1);
  }

  const source = fs.readFileSync(inputPath, 'utf8');
  let js;
  try {
    js = compile(source);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  if (command === 'run') {
    const tmpFile = path.join(os.tmpdir(), `bullscript-${Date.now()}-${path.basename(inputPath)}.mjs`);
    fs.writeFileSync(tmpFile, js, 'utf8');
    try {
      await import(pathToFileURL(tmpFile).href);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
    return;
  }

  if (outArg) {
    const outputPath = path.resolve(outArg);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, js, 'utf8');
    console.log(`Compiled ${inputPath} -> ${outputPath}`);
  } else {
    process.stdout.write(js);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
