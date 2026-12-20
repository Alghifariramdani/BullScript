import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compiler.js';

test('compiles the exact user example cleanly', () => {
  const src = `
name = "World"

func greet(who)
  say "Hello, {who}"

if name isnt ""
  greet name
`;
  const js = compile(src);
  assert.equal(
    js,
    `let name = "World";
function greet(who) {
  console.log(\`Hello, \${who}\`);
}
if (name !== "") {
  greet(name);
}
`
  );
});

test('sane equality and logical keywords', () => {
  const src = `
a = 1
b = "1"
x = a == b
y = a != b
z = a is 1 and not (b isnt "1") or false
`;
  const js = compile(src);
  assert.match(js, /let x = a === b;/);
  assert.match(js, /let y = a !== b;/);
  assert.match(js, /let z = a === 1 && !\(b !== "1"\) \|\| false;/);
});

test('null safety by default with !. opt-out and safe assignment targets', () => {
  const src = `
user = { profile: { name: "Ada" } }
a = user.profile.name
b = user!.profile!.name
c = items[0]
d = items![0]
user.profile.name = "Grace"
`;
  const js = compile(src);
  assert.match(js, /let a = user\?\.profile\?\.name;/);
  assert.match(js, /let b = user\.profile\.name;/);
  assert.match(js, /let c = items\?\.\[0\];/);
  assert.match(js, /let d = items\[0\];/);
  assert.match(js, /user\.profile\.name = "Grace";/);
});

test('cleaner async: fetch, fallback with object literal, fetch all, auto-async', () => {
  const src = `
func loadUser(url)
  data = fetch url or { ok: false, name: "Guest" }
  return data

func loadMany(p1, p2)
  return fetch all [p1, p2] or []
`;
  const js = compile(src);
  assert.match(js, /async function loadUser\(url\)/);
  assert.match(js, /let data = await fetch\(url\)\.catch\(\(\) => \(\{ ok: false, name: "Guest" \}\)\);/);
  assert.match(js, /async function loadMany\(p1, p2\)/);
  assert.match(js, /return await Promise\.all\(\[p1, p2\]\)\.catch\(\(\) => \[\]\);/);
});

test('implicit declarations and reassignments respect scope', () => {
  const src = `
count = 0
count = count + 1
func bump(count)
  count = count + 10
  return count
`;
  const js = compile(src);
  assert.match(js, /^let count = 0;/m);
  assert.match(js, /^count = count \+ 1;/m);
  assert.match(js, /  count = count \+ 10;/);
});

test('control flow: elif, else if, else, for..in, while', () => {
  const src = `
for n in [1, 2, 3]
  if n is 1
    say "one"
  elif n is 2
    say "two"
  else
    say "other {n}"

i = 0
while i < 2
  i += 1
`;
  const js = compile(src);
  assert.match(js, /for \(const n of \[1, 2, 3\]\)/);
  assert.match(js, /\} else if \(n === 2\) \{/);
  assert.match(js, /\} else \{/);
  assert.match(js, /while \(i < 2\) \{/);
  assert.match(js, /i \+= 1;/);
});

test('runtime execution of compiled BullScript produces expected output', async () => {
  const src = `
user = null
name = user.profile.name
if not name
  name = "Fallback"
label = "Hi, {name}"
return label
`;
  const js = compile(src);
  const fn = new Function(js);
  assert.equal(fn(), 'Hi, Fallback');
});
