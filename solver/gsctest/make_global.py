#!/usr/bin/env python3
"""Turn the ES module tb.mjs into a classic script that defines a global `tb` object (no import needed).

  python3 make_global.py tb.mjs tb.global.js

Use it with  <script src="tb.global.js"></script>  before your own script; then call tb.checkCode(...), tb.analyze(...)
etc. immediately. Re-run it whenever tb.mjs changes.
"""
import re, sys

src = open(sys.argv[1], encoding='utf-8').read()
names = []
def strip(m):
    kind, rest = m.group(1), m.group(2)
    if kind == 'const' and re.match(r'G\s*=\s*1,\s*J\s*=', rest):           # export const G = 1, J = 2, D = 3, P = 4;
        names.extend(re.findall(r'(\w+)\s*=', rest.split(';')[0]))
    else:
        names.append(re.match(r'(\w+)', rest).group(1))
    return kind + ' ' + rest
out = re.sub(r'^export ((?:async )?function|class|const|let) ([^\n]*)', strip, src, flags=re.M)
if re.search(r'^\s*export\s', out, flags=re.M) or re.search(r'^\s*import\s', out, flags=re.M):
    sys.exit('unhandled export/import statement left in the file')
header = '// Generated from tb.mjs by make_global.py - do not edit. Defines the global `tb`.\n'
body = '(function (global) {\n"use strict";\n' + out + '\nglobal.tb = {' + ', '.join(sorted(set(names))) + '};\n})(typeof window !== "undefined" ? window : globalThis);\n'
open(sys.argv[2], 'w', encoding='utf-8').write(header + body)
print(f'wrote {sys.argv[2]} with {len(set(names))} exports')
