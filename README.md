# BullScript (BS)

A simpler, human-readable language that compiles to clean, zero-dependency JavaScript.

## Features

- **No punctuation soup**: No semicolons, optional parentheses for simple calls (`say "Hello, {who}"`, `greet name`), and indentation-based blocks (with optional `end`).
- **String interpolation**: `"{expr}"` inside double-quoted strings compiles to JS template literals.
- **Sane equality & logic**: `==` and `is` compile to `===`; `!=` and `isnt` compile to `!==`; `and`, `or`, `not` compile to `&&`, `||`, `!`.
- **Cleaner async**: `fetch url` compiles to `await fetch(url)`, `fetch url or fallback` compiles to `await fetch(url).catch(() => fallback)`, `fetch all [...]` compiles to `await Promise.all([...])`, and functions using `fetch`/`await` are automatically marked `async`.
- **Null safety by default**: Chained property and index access (`user.profile.name`, `items[0]`) automatically compiles to optional chaining (`user?.profile?.name`, `items?.[0]`). Opt out with `!.` / `![`. Assignment targets stay normal dot access.
- **Built-in `say`**: Compiles directly to `console.log`.

## Usage

```bash
# Print compiled JS
node src/cli.js examples/hello.bs

# Compile to a file
node src/cli.js compile examples/hello.bs -o dist/hello.js

# Compile and run
node src/cli.js run examples/hello.bs

# Run tests
npm test
```

## Example

Input (`examples/hello.bs`):

```bs
name = "World"

func greet(who)
  say "Hello, {who}"

if name isnt ""
  greet name
```

Output:

```js
let name = "World";
function greet(who) {
  console.log(`Hello, ${who}`);
}
if (name !== "") {
  greet(name);
}
```
