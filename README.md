# Ultimo casello

> Prendi una passione per i videogiochi, aggiungi troppo tempo libero e un abbonamento a Claude Code. Agita. Allontanati.

Il sonno della ragione genera mostri. Questo invece l'ha generato qualcuno che dormiva davvero: la sera prima ha risposto a qualche domanda, la mattina dopo c'erano una città, una banca da rapinare e tre volanti con pessime intenzioni.

Nessuno ne aveva bisogno. Nessuno l'aveva chiesto, tranne uno. Però funziona, e ormai è tardi per fare finta di niente.

![Due volanti, una coupé nera e nessuna buona spiegazione](docs/immagini/arresto.jpg)

## Che cos'è

Suona l'allarme di una banca. Tu sei l'autista. Cinque caselli, tutti sbarrati, e otto minuti per trovare quello che si libera.

Guardie e ladri da browser, per 2-6 persone: uno scappa, gli altri sono la polizia, e a ogni turno cambia il ladro. I bot riempiono le volanti vuote, quindi si gioca anche da soli, senza doverlo spiegare a nessuno. La città è nuova a ogni partita.

## Avvio

```sh
make up      # http://localhost:8080
make lan     # lo stesso, ma raggiungibile dagli altri computer di casa
make down
```

Serve solo Docker. Un container, un processo, nessun database: riavviarlo chiude le partite in corso, e nessuno piangerà.

| Variabile | Predefinito | A cosa serve |
|---|---|---|
| `INDIRIZZO` | `127.0.0.1` | su quale interfaccia ascoltare |
| `PORTA` | `8080` | |
| `CITTA` | vuoto | vuoto: città nuova ogni partita; `disegnata`: quella disegnata a mano; un numero: sempre quella |
| `MAX_ROOMS` | `8` | stanze insieme |
| `ALLOWED_ORIGINS` | vuoto | solo se la pagina arriva da un altro dominio: si attiva in `docker-compose.yml` |

In rete pubblica: [Caddyfile.example](Caddyfile.example), che nasconde anche `/metrics`.

## Regole

### Il ladro

- Ha dieci secondi di vantaggio, dei complici che si lamentano della guida e strade chiuse diverse ogni volta.
- **I caselli** sono sbarrati da furgoni blindati che non si spostano. Dopo i primi due tentativi un complice telefona in centrale fingendosi il questore, e uno degli altri si libera. La radio dice quale solo al ladro.
- **Cambiare auto** cancella le tracce, se nessuno guarda. Il furto però viene segnalato dopo 20 secondi, e chi guida da ladro viene riconosciuto lo stesso. L'auto nuova ha i suoi danni, non i tuoi: è l'unica officina in città.
- **Sa quando l'hanno segnalato.** Un fumetto con la cornetta dice chi ha telefonato e perché, un cerchio sulla mappa dove lo cercano. Sotto l'orologio c'è il suo stato: anonimo, ricercato, ti vedono.

### La polizia

- Vede solo ciò che ha davanti. Chi trova il ladro lo segna a tutti.
- Le frecce azzurre sull'asfalto portano all'ultima notizia, evitando i cantieri.
- Il casello libero se lo deve trovare da sola: passando di lì e notando che i furgoni non ci sono più, o quando la sbarra si alza.
- Per l'arresto bisogna tenere fermo il ladro tre secondi con una volante accanto. Vale anche sfasciargli l'auto. Dopo otto minuti vince comunque la polizia.

![Le frecce portano all'ultima notizia, e la sbarra si alza per le volanti](docs/immagini/polizia.jpg)

### Che cosa si apre e che cosa ti apre

| In strada | Sulla mappa | Il ladro | La polizia |
|---|---|---|---|
| **Posto di blocco:** sbarra bianca e blu, due agenti a piedi | disco blu | lo sfonda, ma paga in carrozzeria e si fa trovare | passa, la sbarra si alza |
| **Cantiere:** ruspa gialla e barriere | triangolo giallo | cambia strada | cambia strada |
| **Incidente:** auto accartocciate e coni | croce rossa | passa piano nel varco | passa piano nel varco |
| **Furgoni blindati** davanti ai caselli | | cambia casello | cambia strada |

![Il casello è chiuso. Il motivo è parcheggiato davanti](docs/immagini/fuga.jpg)

### Punti

| | |
|---|---|
| Il ladro scappa | 5 |
| ...senza aver mai cambiato auto: *Non si abbandona una Ranocchia* | +2 |
| Il ladro non ce la fa | 1 per casello provato, massimo 2 |
| La polizia lo ferma | 3 a chi lo arresta, 2 agli altri |
| Il tempo scade | 1 a ogni poliziotto |

## Comandi

| Tasto | |
|---|---|
| `WASD` o frecce | guidare |
| `Spazio` | freno a mano |
| `E` (tenere premuto) | cambiare auto |
| `H` | clacson, che non serve a niente ma aiuta |
| `R` | rimettersi in strada |
| `Tab` | mappa |
| `V` | sterzo classico o "vai dove punti" |
| `M` | audio |
| `F3` | numeri per chi non si fida |

Va anche il gamepad.

## Sviluppo

```sh
npm ci
npm run dev:server   # :8080
npm run dev:client   # Vite, con /ws girato al server
npm test             # qualche minuto, quasi tutto di partita vera via WebSocket
npm run balance -- 40 3 1            # bot contro bot su città nuove
npm run balance -- 40 3 1 disegnata  # sulla città disegnata a mano
```

```
src/shared   simulazione, regole, bot, generatore di città: niente browser, niente rete
src/server   stanze, filtro di ciò che ognuno può vedere, HTTP e WebSocket
src/client   three.js, audio, comandi, interfaccia
docs/adr     perché è fatto così
```

La regola che non si tocca: il server non manda mai a un poliziotto la posizione di un ladro che non sta vedendo. `tests/secrecy.test.ts` legge ogni messaggio e lo pretende.

Il codice l'ha scritto Claude Code. Le idee, le pretese e i collaudi al volante sono di un essere umano che avrebbe potuto fare altro. Le decisioni, con i ripensamenti, sono in [docs/adr](docs/adr).

## Licenza

AGPL-3.0-only: se lo metti in rete modificato, pubblichi le modifiche. Da dove viene il codice: [PROVENIENZA.md](PROVENIENZA.md). Città, nomi, auto e targhe sono inventati.
