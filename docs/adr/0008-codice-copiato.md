# 0008 · Si copia, con la provenienza

Stato: accettata, 2026-12-22

**Decisione.** Repo nuovo, `ultimo-casello`. I moduli si copiano e un file `PROVENIENZA.md` segna origine e commit. Malalago e Street Racer non si modificano.

| Da | Si prende | Adattamento |
| --- | --- | --- |
| Malalago | mappa, generatore della città, grafo stradale, semafori, parcheggi | quasi nessuno |
| Malalago | veicoli, modelli, ammaccature, materiali cel shading, audio e sirene | allarme della banca da aggiungere |
| Malalago | fisica, collisioni, traffico, guida della polizia | da staccare dal giocatore unico |
| Street Racer | stanze, protocollo, predizione, limiti, metriche, spegnimento pulito | da 2 a 6 giocatori, snapshot per destinatario |

**Perché non un pacchetto comune.** Al terzo gioco verrebbe spontaneo, ma congelerebbe interfacce ancora in movimento.

**Licenza.** AGPL-3.0, come Malalago da cui arriva la maggior parte del codice.

**Si riapre se** lo stesso bug va corretto in due repo per la seconda volta.
