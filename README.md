# 💜 Léa Studio

Chatbot roleplay **SFW / NSFW 18+** — version propre, **Léa Moreau uniquement**.

## Contenu
- 🌟 Découvrir + 👤 Profil (galerie, scénario, physique ultra détaillé)
- 💌 Message d'accueil affiché et utilisé en chat
- 💬 Chat immersif (`*actions*` `(pensées)`)
- ✏️ Tout modifiable (profil + réglages)
- 🔑 Clés Gemini / OpenAI / Groq
- ❌ Pas de génération d'images

## Web
```bash
cp .env.example .env   # GEMINI_API_KEYS=...
npm install
npm start
```
→ http://localhost:3000

## Android
Push sur `main` → workflow **Build APK Android**.

## Fiches personnages : source unique
Les catalogues `android/app/src/main/assets/www/characters*.js` sont la **seule source**.
Après toute modification de fiche (à la main ou via un outil) :

```bash
node tools/sync.cjs   # compacte les catalogues, copie l'app web dans public/, régénère les dossiers characters/
```

Outils :
- `tools/physique.cjs` — fiches physiques structurées (`--add <catalogue>` pour un nouveau catalogue)
- `tools/chambre.cjs` + `tools/chambre-spec.json` — catalogue « Erreur de chambre »
