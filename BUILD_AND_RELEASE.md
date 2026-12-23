# Guida alla Compilazione di LiViA (PWA) su GitHub Pages

Questa guida descrive come LiViA è impostata come **Progressive Web App (PWA)**, eliminando la necessità di binari nativi e garantendo compatibilità universale su tutti i dispositivi tramite browser.

---

## 1. Architettura PWA

LiViA è ora esclusivamente una PWA. Questo significa:
- **Nessun eseguibile nativo:** Non ci sono file `.exe`, `.app`, `.dmg`, `.AppImage`, o `.apk`.
- **Installazione Web:** Gli utenti possono "installare" l'app direttamente dal browser (Aggiungi a schermata Home su iOS/Android o Installa su Desktop tramite Chrome/Edge/Safari).
- **Offline Ready:** L'app sfrutta i Service Workers e la cache del browser per funzionare anche in assenza di rete.

## 2. Pubblicazione su GitHub Pages

Puoi eseguire il deployment dell'app gratuitamente utilizzando **GitHub Pages**.

### Metodo 1 — Automatico via GitHub Actions (Consigliato)
Il repository include già `.github/workflows/deploy.yml` (configurato con **Node.js 22**, rilevamento automatico del `base_path` tramite `actions/configure-pages@v5` e file `.nojekyll`):
1. Nel repository GitHub apri **Settings → Pages → Build and deployment**.
2. Imposta **Source** su **GitHub Actions**.
3. Esegui un push sul ramo `main` (oppure avvia manualmente il workflow **Deploy to GitHub Pages** nella scheda **Actions**).

### Metodo 2 — Build manuale (ramo `gh-pages` / sottocartella)
Se pubblichi manualmente `dist/` su un URL di progetto (es. `https://<utente>.github.io/livia-app/`), devi obbligatoriamente specificare `--base` con il nome del repository:
1. Installa le dipendenze (richiede **Node.js 22+**):
   ```bash
   npm install
   ```
2. Compila la PWA con il percorso base del repository e crea `.nojekyll`:
   ```bash
   npx vite build --base=/livia-app/
   touch dist/.nojekyll
   ```
   *(Usa `npm run build` semplice solo per domini radice `/` o server locale `localhost:3000`.)*
3. Pubblica il contenuto della cartella `dist/` sul ramo `gh-pages`.

---

## 3. Requisiti di Versione NodeJS

- **In Locale e su GitHub Actions:** **Node.js 22+** (richiesto da `@google/genai`).
