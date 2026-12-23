Q: mi riferisci il segnaposto del percorso file usato per [x], [gx] etc.? e..g. $f, %f o "$1".


A: Il segnaposto è **`{}`**. Se non lo scrivi, il percorso viene aggiunto in fondo al comando. L'ho verificato nel codice della 0.9.9 e con qualche prova.

| Comando | Dove si configura | Segnaposto | Valore |
|---|---|---|---|
| `x`, `2x`, `X` | sezione `[apri]` | `{}` | percorso completo del file |
| `gx` | chiave `browser` | `{}`, `%u` o `%U` | indirizzo della pagina di Drive |
| `gx`, se `browser` è vuoto o nessuno di quelli indicati è installato | regola `url` di `[apri]` | solo `{}` | indirizzo della pagina di Drive |
| `bm` | lo scrivi al momento | nessuno | i file `fm*`, sempre in fondo |

`x` nello shadow tree e sui documenti Google apre il browser, quindi segue le regole di `gx`.

```ini
[valefs]
browser = chromium --app={} ; google-chrome

[apri]
md  = ghostwriter ; gvim {} -c 'set ft=markdown'
pdf = zathura
```

- **`$f`, `%f` e `"$1"` non funzionano:** in `[apri]` arrivano al programma così come sono, e il file viene comunque aggiunto in fondo. `geany %f`, per esempio, proverebbe ad aprire anche un file chiamato `%f`.
- **Le virgolette attorno a `{}` non servono:** i comandi non passano dalla shell, quindi spazi, `$` e apostrofi nei nomi non danno problemi.
- **Per pipe o variabili devi chiamare tu la shell:** in quel caso `"$1"` funziona, perché lo interpreta `sh`. Il `_` finale occupa il posto di `$0`:
  ```ini
  md = xterm -e sh -c 'pandoc -t plain "$1" | less' _
  ```
- **Non usare `;` dentro un comando:** separa sempre i programmi, anche tra virgolette. Se ti serve, metti il comando in uno script.

Dopo una modifica, `:apri` rilegge le regole di `[apri]`, mentre `:config` rilegge anche `browser`.
