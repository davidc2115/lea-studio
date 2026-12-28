/*
 * Cohérence d'une réplique avec ce qui a été dit : qui est nommé, à qui est la main, quel moment, quel vêtement.
 * Tout est relu dans les messages ; la réponse est corrigée sur place, jamais regénérée.
 *
 *   fix(reply, messages, o)     → o : { user, woman, mate }
 *   sense(messages, o)          → faute de frappe qui change le sens (« tu le regardais » pour « tu me regardais »)
 *   dress(words, messages)      → « chemisier » → « chemisier crème » si elle l'a déjà décrit ainsi
 *   thread(c, messages, o)      → le point de départ de l'histoire, rappelé de temps en temps
 */
(function () {
  "use strict";
  const L = "(?<![\\wÀ-ÿ-])", R = "(?![\\wÀ-ÿ-])";
  const fold = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/œ/g, "oe");
  const bare = (t) => String(t || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "").replace(/\n\[(?:Mémo|Note de jeu|Sens de son message|Il ACCEPTE|POSITION|Écris|TON CARACT|ÉTAT)[\s\S]*$/i, "").replace(/[’‘]/g, "'");
  const talk = (l) => (Array.isArray(l) ? l : []).filter((m) => m && (m.role === "user" || m.role === "assistant") && !m.image && bare(m.content).trim());
  const tidy = (t) => String(t).replace(/«\s*»|\*\s*\*|\(\s*\)/g, "").replace(/[ \t]{2,}/g, " ").replace(/ +([,.])/g, "$1").trim();

  // ---------- Elle parle de lui… à lui (« Ma fille ne mesure pas la valeur de David. Tu mérites mieux ») ----------
  const V2 = { est: "es", a: "as", "mérite": "mérites", sait: "sais", peut: "peux", veut: "veux", fait: "fais", va: "vas", compte: "comptes", reste: "restes", "était": "étais", avait: "avais", doit: "dois", comprend: "comprends", regarde: "regardes", pense: "penses", aime: "aimes", dit: "dis", vaut: "vaux", "m'a": "m'as", "l'a": "l'as" };
  function nameFix(text, user) {
    const u = String(user || "").trim(); if (!/^[A-ZÀ-Ý][A-Za-zÀ-ÿ-]{2,}$/.test(u) || text.indexOf(u) < 0) return text; const N = u.replace(/[-]/g, "\\-");
    return String(text)
      .replace(new RegExp(L + "(près|loin|à côté|autour|en face|au-dessus|en dessous|amoureuse|envie|besoin|peur|fière|jalouse|parl(?:e|es|er|é|ais|ait)|rêv(?:e|é|er|ais)|profit(?:e|er)|occup(?:e|er)|souvien[st]|souvenir) de " + N + R, "g"), "$1 de toi")
      .replace(new RegExp(L + "(la|le|les) ((?:[a-zà-ÿ'-]+ ){1,2})de " + N + R, "gi"), (m, d, n) => { const w = d.toLowerCase(), v = /^[aeiouyhéèêâîô]/i.test(n), x = w === "les" ? "tes " : w === "le" || v ? "ton " : "ta "; return (/^[A-Z]/.test(d) ? x[0].toUpperCase() + x.slice(1) : x) + n.trim(); })
      .replace(new RegExp(L + "l'([a-zà-ÿ-]+) de " + N + R, "gi"), (m, n) => "ton " + n)
      .replace(new RegExp(L + "((?:un|une|des) [a-zà-ÿ'-]+) de " + N + R, "g"), "$1 à toi")
      .replace(new RegExp(L + "(avec|pour|sans|chez|vers|contre|sur|devant|derrière|comme|malgré|envers|entre nous et) " + N + R + "(?! [A-ZÀ-Ý])", "g"), "$1 toi")
      .replace(new RegExp("(?<=[a-zà-ÿ] )à " + N + R, "g"), "à toi")
      .replace(new RegExp("(^|[.!?…«*(]\\s*|" + L + "(?:que|quand|si|et|mais|parce que|puisque|pourquoi|comme) )" + N + " (ne |n')?(" + Object.keys(V2).join("|") + ")" + R, "g"), (m, a, ne, v) => a + (/(?:^|[.!?…«*(]\s*)$/.test(a) ? "Tu " : "tu ") + (ne || "") + V2[v]);
  }

  // ---------- « Je pose ma main sur ton genou… le regard baissé sur TA main qui repose sur MA cuisse » ----------
  function handSwap(text, messages, contact) {
    const re = /(?<![\wÀ-ÿ])ta main ((?:qui )?(?:repose|reste|est (?:encore |toujours )?posée|posée|s'attarde|immobile)(?: encore| toujours)?) sur (?:ma cuisse|mon genou|ma hanche|mon (?:avant-)?bras|mon épaule|mon poignet)(?![\wÀ-ÿ])/gi;
    if (contact || !re.test(text)) return text; re.lastIndex = 0;
    const l = talk(messages), her = l.filter((m) => m.role === "assistant").slice(-1).map((m) => bare(m.content)).concat([text]).join("\n"), last = fold(bare((l.filter((m) => m.role === "user").pop() || {}).content || ""));
    if (/mains?|doigts|paume/.test(last)) return text; // il vient de poser la sienne
    const p = [...her.matchAll(/(?:ma main|mes doigts|la main) (?:[a-zà-ÿ]+ )?sur (ton genou|ta cuisse|ton (?:avant-)?bras|ton torse|ton épaule|ta main|ton poignet)/gi)].pop(); if (!p) return text;
    return text.replace(re, (m, v) => (/^T/.test(m) ? "Ma" : "ma") + " main " + v + " sur " + p[1].toLowerCase());
  }

  // ---------- « cet après-midi où tu as réparé la porte » devenu « ce matin-là » ----------
  const WHEN = "matin|après-midi|soir|nuit|jour|dimanche|samedi|vendredi|lundi|mardi|mercredi|jeudi|été|hiver", det = (w) => (/^(?:après-midi|été|hiver)$/.test(w) ? "cet " : w === "nuit" ? "cette " : "ce ");
  const STOPM = new Set("cette tout tous toute mais avec sans dans pour comme quand alors encore elle nous vous leur votre mon ton son mes tes ses une des les".split(" "));
  const stems = (t) => (fold(t).match(/[a-z]{4,}/g) || []).filter((w) => !STOPM.has(w)).map((w) => w.slice(0, 5));
  function momentFix(text, messages) {
    if (!new RegExp(L + "ce(?:t|tte)? (?:" + WHEN + ")-là", "i").test(text)) return text;
    const ev = []; talk(messages).slice(-60).forEach((m) => { for (const x of bare(m.content).matchAll(new RegExp("(?:ce(?:t|tte)?|un|une|l'|le|la) ?(" + WHEN + ") où ([^.!?\\n]{8,140})", "gi"))) ev.push({ w: x[1].toLowerCase(), k: new Set(stems(x[2])) }); }); if (!ev.length) return text;
    return text.replace(/[^.!?…\n]+[.!?…]*/g, (s) => s.replace(new RegExp(L + "(ce(?:t|tte)?) (" + WHEN + ")-là", "gi"), (m, d, w) => { const k = stems(s), hit = ev.find((e) => k.filter((z) => e.k.has(z)).length >= 2); if (!hit || hit.w === w.toLowerCase()) return m; const y = det(hit.w) + hit.w + "-là"; return /^C/.test(d) ? y[0].toUpperCase() + y.slice(1) : y; }));
  }

  // ---------- Vêtements : pas de boutons sur un t-shirt, pas « nue sous mes vêtements encore portés » ----------
  const SOFT = "t-shirt|tee-shirt|pull|débardeur|sweat|legging|jogging|polo";
  function clothes(text) {
    return String(text)
      .replace(new RegExp(L + "(défais|ouvre|dégrafe|détache|déboutonne|dénoue)((?: [a-zà-ÿ]+ment)?) (?:un|le|les|deux|trois|quelques|le premier|un premier|les premiers) boutons? de (ton|mon) (" + SOFT + ")" + R, "gi"), "soulève$2 un peu le bas de $3 $4")
      .replace(new RegExp(L + "déboutonne((?: [a-zà-ÿ]+ment)?) (ton|mon) (" + SOFT + ")" + R, "gi"), "soulève$1 $2 $3")
      .replace(/,? ?(?:et )?(?:(?:complètement|presque|entièrement|toute) )?nue sous mes vêtements(?: encore portés)?/gi, "")
      .replace(/(mes|tes) vêtements encore portés/gi, "$1 vêtements");
  }
  function fix(reply, messages, o) {
    o = o || {}; let t = String(reply || ""); if (!t) return t;
    try { if (o.user && fold(o.user) !== fold(o.mate || "")) t = nameFix(t, o.user); } catch (_) {}
    try { const C = window.leaConv; if (!o.woman) t = handSwap(t, messages, C ? C.contact(messages) : ""); } catch (_) {}
    try { t = momentFix(t, messages); } catch (_) {}
    try { const c = clothes(t); if (c !== t) t = tidy(c).replace(/([.!?…]) ?([.,])/g, "$1"); } catch (_) {}
    return t;
  }

  // ---------- Sens d'un message mal tapé ----------
  function sense(messages, o) {
    const l = talk(messages), last = l[l.length - 1]; if (!last || last.role !== "user") return ""; const f = fold(bare(last.content));
    const m = f.match(/(?<![a-z])tu (?:avais de |as de )?(?:le|la) (regard\w*|devor\w* des yeux|observ\w*|mat(?:ais|es))(?![a-z])/) || f.match(/que tu avais de (?:le|la) (regard\w*)/); if (!m || !/(?<![a-z])(?:j'|je |j ai|moi|me )/.test(f)) return "";
    const near = fold(l.slice(-5, -1).map((x) => bare(x.content)).join(" ")); if (/(?<![a-z])(?:mon mari|ton mari|mon pere|ton pere|mon fils|ton fils|mon frere|ton frere|un homme|cet homme|un autre)(?![a-z])/.test(near + " " + f) || o && o.mate && f.indexOf(fold(o.mate)) >= 0) return "";
    return "« " + m[0].trim() + " » : faute de frappe, il veut dire « " + (/avais? de|as de/.test(m[0]) ? "de ME " : "tu ME ") + m[1] + " ». C'est LUI que tu regardais, pas quelqu'un d'autre.";
  }

  // ---------- Sa tenue avec sa couleur, comme elle l'a décrite ----------
  const COL = "crème|blanc(?:he)?|noire?|rouge|bleue?(?: marine| nuit| ciel| pâle)?|grise?|beige|écrue?|ivoire|bordeaux|verte?(?: sombre| émeraude| foncé)?|rose|jaune|violette?|marron|camel|kaki|rayée?|à fleurs|à pois|en (?:soie|satin|dentelle|coton|laine|jean|lin|maille|cuir)|plissée?|crayon|droite";
  function dress(list, messages, start) {
    const her = talk(messages).filter((m) => m.role === "assistant").slice(-30).map((m) => bare(m.content)).join("\n");
    return (Array.isArray(list) ? list : []).map((w) => { const n = String(w).match(/^([a-zà-ÿ-]+)((?: \([^)]*\))?)$/i); if (!n) return w; const x = [...her.matchAll(new RegExp(L + "(?:mon|ma|mes) (?:petite? |longue )?" + n[1] + "((?: (?:" + COL + ")){1,2})" + R, "gi"))].pop(); const d = (Array.isArray(start) ? start : []).find((y) => y.split(" ")[0] === n[1].toLowerCase() && y.indexOf(" ") > 0); return x ? n[1] + x[1].toLowerCase() + n[2] : d ? d + n[2] : w; });
  }

  // ---------- Le fil : ce qui a lancé l'histoire ne s'évapore pas ----------
  function thread(c, messages, o) {
    o = o || {}; const n = Number(o.turn) || 0; if (n < 3 || n % 4 !== 3 || !c || o.act) return "";
    let t = String(c.title || "").split(/\s[—–-]\s/)[0].replace(/[«»*]/g, "").trim(); if (t.length < 10 || t.length > 70 || !/^(?:La|Le|Les|L'|Un|Une|Des)(?![\wÀ-ÿ])/.test(t) || new RegExp(String(c.name || "§").split(" ")[0], "i").test(t)) return "";
    t = t[0].toLowerCase() + t.slice(1);
    t = o.kin === "mere" ? t.replace(/(?:ta|de ta) (?:compagne|femme|copine|petite amie)/i, (m) => (/^de/i.test(m) ? "de ta fille" : "ta fille")) : t.replace(/(?<![\wÀ-ÿ])(ta|ton|tes|toi)(?![\wÀ-ÿ])/g, (m) => ({ ta: "sa", ton: "son", tes: "ses", toi: "lui" }[m]));
    const u = fold(bare((talk(messages).filter((m) => m.role === "user").pop() || {}).content || "")), k = stems(t); if (k.some((w) => u.indexOf(w) >= 0)) return "";
    return "Ce qui a lancé cette histoire (« " + t + " ») n'a pas disparu : ça pèse sur ce que tu ressens et sur ce que tu oses. Tu peux y revenir d'un mot, d'une pensée ou d'un détail nouveau, sans refaire la même conversation.";
  }

  window.leaCoh = { fix, nameFix, handSwap, momentFix, clothes, sense, dress, thread };
})();
