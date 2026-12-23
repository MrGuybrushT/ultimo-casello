# 0007 · Ortografica a 50°, non a 35°

Stato: accettata, 2026-12-22

**Contesto.** L'isometrica classica guarda da 35°. A quell'angolo un edificio di 7 m, la mediana di Malalago, copre 10 m di terreno dietro di sé. Una strada stretta ne misura 8: sparirebbe.

**Decisione.** Camera ortografica, ruotata di 45°, inclinata di 50°, fissa. Lo stesso edificio copre meno di 6 m. L'aspetto resta isometrico e la strada si vede.

- L'inquadratura mostra almeno 2 secondi di strada alla velocità massima, con lo stesso anticipo della camera di Malalago.
- Gli edifici davanti alla tua auto, o a un'auto che vedi, si bucano con una retinatura nello shader. Gli edifici sono fusi in blocchi con un solo materiale, quindi non si possono sfumare uno per uno.
- I fari di un'auto che non puoi vedere non bucano niente: sarebbe una spia.
- **Comandi:** sterzo classico di default. In alternativa “vai dove punti”, utile col gamepad quando l'auto viene verso di te.

**Si riapre se** guidare verso il basso dello schermo resta scomodo dopo dieci minuti.

**Aggiornamento, 23 dicembre (dopo la prima prova al volante).** Il buco intorno all'auto non bastava: si vedeva dove si è, non dove si va. Ora palazzi e alberi si aprono anche dove coprono la carreggiata, in una striscia davanti all'auto che va da 16 m da fermi a 68 m in velocità, larga abbastanza da vedere le traverse. Si scopre la strada, non chi c'è sopra: quello lo decide sempre il server (ADR 3).

Se non basta, nell'ordine: camera a 60°, poi si vedrà.

**Aggiornamento, 23 dicembre: zoom legato alla velocità.** L'inquadratura fissa a 66 m d'altezza mostrava troppa mappa per la velocità dell'auto. Ora va da 44 m da fermi a 58 m da 34 m/s (122 km/h) in su.

| Velocità | Altezza inquadrata | Strada visibile davanti, prima | Adesso |
| --- | --- | --- | --- |
| 36 km/h | 48 m | 7,1 s | 5,4 s |
| 72 km/h | 52 m | 4,0 s | 3,4 s |
| 133 km/h, la massima | 58 m | 2,3 s | 2,1 s |

- I tempi sono misurati lungo le strade, in 16:9. Il requisito dei 2 secondi regge, ma senza margine: 58 m è il minimo alla massima velocità. In diagonale, tagliando per una piazza, si scende a 1,65 s (prima 1,8).
- Si allarga subito e si stringe piano: per lo zoom la velocità cala al massimo di 4 m/s ogni secondo. Una frenata in curva non lo muove, una sosta di 15 secondi lo riporta a 44 m.
- Chi sta fermo vede meno intorno a sé: le volanti fuori schermo si annunciano comunque con le sirene ai bordi.
