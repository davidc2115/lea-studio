#!/usr/bin/env python3
"""Lexique français compressé pour repérer les mots déformés des réponses (« J'effle la porte », « s'empurent »).

Source : an-array-of-french-words (MIT, Zeke Sikelianos) + tous les mots des fiches (anglicismes du catalogue :
week-end, shooting, cosplay…). Usage : npm pack an-array-of-french-words && tar xzf an-array-*.tgz
puis python3 tools/build-lexicon.py package/index.json
"""
import base64, glob, gzip, json, os, re, sys
ROOT = os.path.join(os.path.dirname(__file__), "..")
W = os.path.join(ROOT, "android/app/src/main/assets/www")
words = {x.lower().replace("œ", "oe") for x in json.load(open(sys.argv[1]))}
for f in glob.glob(os.path.join(W, "characters*.js")):
    for tok in re.findall(r"[A-Za-zÀ-ÿœŒæ]+", open(f, encoding="utf8").read().replace("\\n", " ")):
        words.add(tok.lower().replace("œ", "oe"))
words = sorted(w for w in words if 2 <= len(w) <= 24)
gz = gzip.compress("\n".join(words).encode("utf8"), 9)
out = os.path.join(W, "lexique-fr.js")
with open(out, "w", encoding="utf8") as fh:
    fh.write("/* Lexique français (an-array-of-french-words, licence MIT) + mots des fiches — généré par tools/build-lexicon.py */\n")
    fh.write('window.__leaLexGz = "' + base64.b64encode(gz).decode() + '";\n')
print(len(words), "mots,", os.path.getsize(out), "octets")
