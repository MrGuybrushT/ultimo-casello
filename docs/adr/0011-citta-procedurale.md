# 0011 · Mai due città uguali

Stato: accettata, 2026-12-22

**Decisione.** Un generatore con seed produce una città per partita, nello stesso formato di Malalago. Arriva dopo la prima versione giocabile.

**Perché costa poco.** Il file di Malalago contiene solo terreno, quartieri, luoghi e pochi edifici speciali. Case, alberi, semafori, corsie e parcheggi li ricava già il codice. Il generatore deve quindi disegnare strade, acqua, ponti e quartieri, e il validatore esistente boccia le città rotte.

- **Struttura, non rumore.** Un canale, pochi ponti, viali principali, quartieri con stile diverso e isolati di misura variabile. Cimitero, banca e moli sono pezzi fissi da piazzare.
- **Il labirinto nasce qui.** Una città generata può avere meno incroci e più strade cieche di Malalago, dove le chiusure da sole allungano poco.
- **Il server genera, i client ricevono la mappa.** Il seed si può salvare e rigiocare.
- Una città scartata dal validatore si rigenera; dopo 20 tentativi si torna a Malalago.

**Si riapre se** le città si somigliano tutte: allora servono più pezzi disegnati a mano, non più casualità.

**Com'è venuto, stessa notte.** Scheletro di viali, fiume con ponti, lungolago, isola (non sempre), poi isolati tagliati da strade che finiscono sempre in un'altra strada. Alla fine la città viene specchiata a caso, quindi il lago può stare a nord.

- 200 seed su 200 superano il controllo della mappa, hanno cinque uscite raggiungibili anche a strade chiuse e nessun vicolo cieco per il traffico.
- Una città costa circa 50 ms, sul processo principale, una volta a partita: le altre stanze perdono tre tick. Se dà fastidio, si sposta in un worker.
- `CITTA=<seed>` rigioca una città, `CITTA=disegnata` quella disegnata a mano. Il seed è nei log. Le strade chiuse hanno un seed diverso, che non esce mai dal server.
