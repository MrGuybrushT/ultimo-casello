# 0004 · Banca, labirinto, ultimo casello

Stato: accettata, 2026-12-22

**Decisione.** Il ladro è l'autista della banda. La partita comincia davanti alla banca, con l'allarme che suona e i complici che salgono in auto. Restano a bordo fino alla fine, a lamentarsi della guida.

1. **La fuga.** 10 secondi di vantaggio. La polizia parte tra 300 e 500 m, conosce la banca e la descrizione dell'auto.
2. **Il labirinto.** A ogni partita un seed chiude strade diverse. La polizia sa quali, il ladro le scopre arrivandoci. Il server garantisce sempre un percorso verso ogni uscita.
3. **L'ultimo casello.** Le uscite sono cinque e una sola si apre. Le prime due che il ladro raggiunge sono sempre chiuse, e i furgoni avvisano la polizia. Poi la banda ne libera una e dice al ladro quale.

**Perché non basta il labirinto.** Misurato sulla mappa di Malalago: dalla banca a un casello ci sono 744 m, e con 75 strade chiuse diventano 824. La griglia offre troppe alternative. Cercare il casello giusto porta invece il percorso a circa 2,6 km.

| Chiusura | Effetto |
| --- | --- |
| Lavori in corso | Muro: non si passa e non si sfonda, si cambia strada |
| Incidente | Si aggira: resta un varco, si passa piano |
| Posto di blocco | Sopra i 25 km/h si sfonda: costa il 7% di carrozzeria, il 28% della velocità e la polizia sa dove sei. Sotto, si rimbalza. Per le volanti la sbarra si alza |
| Furgoni blindati ai caselli | Muro: non si sfondano. Segnalano chi arriva entro 26 m dal casello, ma non sono volanti e non arrestano |

**Riconoscerle a colpo d'occhio (23 dicembre).** Il primo a giocare da poliziotto ha schivato posti di blocco che poteva attraversare e ha scambiato un cantiere per uno di quelli. Ora la sagoma dice che cosa si apre:

| Chiusura | Si riconosce da | Sulla mappa | Si apre per |
| --- | --- | --- | --- |
| Posto di blocco | Sbarra bianca e blu, un agente a piedi per lato | Disco blu | Le volanti; il ladro lo sfonda |
| Lavori in corso | Escavatore giallo tra due file di barriere; nelle strade larghe anche un rullo | Triangolo giallo | Nessuno |
| Incidente | Auto accartocciate, coni ai lati del varco, transenna sul marciapiede chiuso | Croce rossa | Nessuno, ma c'è il varco |

- La sbarra si alza quando arriva una volante, tranne se tra lei e la sbarra c'è il ladro. È solo grafica: la volante passa comunque, senza danni.
- La decide lo schermo di chi guarda, con ciò che già vede. Se restasse giù per un ladro fuori vista, farebbe la spia (ADR 3).
- Per il ladro non cambia niente: entro 32 m da lui la sbarra è sempre giù.
- Gli agenti non hanno collisione. Se il ladro sfonda, si buttano di lato.
- Un collaudo verifica che ogni collisione corrisponda a qualcosa di disegnato. Mancava: negli incidenti i coni erano a specchio e il marciapiede accanto al varco era un muro invisibile.

**Meno ostacoli per la polizia (23 dicembre).** Da poliziotto umano era troppo caotico: quasi quattro chiusure su cinque fermavano anche le volanti.

- **Proporzioni.** Le chiusure restano circa 45, ma ora due su tre sono posti di blocco, il 22% cantieri e l'11% incidenti. Prima erano 20%, 60% e 20%.
- **Effetto misurato** su 244 percorsi in 12 città: gli ostacoli veri sulla via diretta di una volante scendono da 1,7 a 0,7, e il giro in più dal 6,5% al 2,4%.
- **Percorso consigliato.** Frecce azzurre sull'asfalto e una linea sulla mappa portano il poliziotto alla notizia più fresca, tra ultimo contatto e ultima segnalazione. Evitano cantieri e furgoni, passano dai posti di blocco e accettano un incidente solo se il giro è molto più lungo.
- Il percorso lo calcola lo schermo del poliziotto con ciò che ha già ricevuto: non può rivelare altro (ADR 3). Sparisce senza notizie, o col ladro in vista entro 45 m.
- Non balla: preferisce la via già presa, evita le inversioni e si ricalcola al massimo ogni 0,6 secondi.
- **Il prezzo.** Anche il ladro trova più sbarre da sfondare. Ognuna gli costa carrozzeria e velocità, e dice alla polizia dov'è.

**Perché i caselli sono chiusi (23 dicembre).** Prima erano chiusi e basta. Ora si vede il motivo: la polizia ti cerca e li ha già sbarrati con i furgoni blindati.

- I furgoni sono davanti a tutte e cinque le uscite dall'inizio, perché le prime due che il ladro raggiunge non si conoscono in anticipo.
- Al secondo casello bruciato un complice si finge il questore e ne fa sgomberare uno dei tre rimasti. La banda dice al ladro quale.
- Nessuno vede sparire i furgoni: l'ultimo casello è sempre a più di 120 m dal ladro (verificato su 200 città) e, se c'è scelta, fuori dalla vista delle volanti.
- **La polizia non riceve l'informazione.** La scopre passando di lì e trovando la strada libera, oppure quando la sbarra si alza, con il ladro a 34 m.

Quello libero quindi non si può indovinare al primo colpo. Conviene bruciarne due in fretta, meglio se vicini, poi correre al terzo.

| Esito | Condizione |
| --- | --- |
| Vince il ladro | Attraversa l'ultimo casello |
| Vince la polizia: arresto | Ladro sotto 3 m/s (11 km/h) con una volante entro 6 m, per 3 secondi. Se si libera, il conto scende al doppio della velocità |
| Vince la polizia: rottame | L'auto del ladro finisce a zero, o nel lago |
| Vince la polizia: tempo | 8 minuti |

**Cambio d'auto.** Fermo accanto a un'auto ferma per 1,5 secondi. Se nessuno vede, la descrizione della polizia non vale più; il furto viene segnalato dopo 20 secondi.

È anche l'officina: niente respray come in GTA, la macchina si cambia invece di ripararla.

- **Sospetto.** Senza testimoni la polizia cerca ancora la vecchia. La nuova si tradisce se per un secondo supera i 60 km/h entro 45 m da una volante, se le va addosso, se sfonda un posto di blocco o si presenta a un casello sbarrato. Con una volante che guarda, il cambio non nasconde niente.
- **Carrozzeria.** I danni restano sulla vecchia: chi ci risale la ritrova com'era. Quella nuova ha i suoi, cioè quasi sempre nessuno, a meno che non l'abbiano già tamponata.
- **Punti.** Chi scappa senza aver mai cambiato auto prende il bonus “Non si abbandona una Ranocchia”: +2. Basta un cambio per perderlo, anche se poi si risale sulla prima.

**Volanti distrutte.** Tornano in strada dopo 8 secondi.

**Fuori dalla prima versione.** Armi, pedoni, carrozzeria, camminare. Il codice esiste, ma ognuno è un problema di rete in più.

**Turni.** Il ladro ruota finché tutti hanno guidato una volta, poi classifica. Al ladro 5 punti se scappa (7 col bonus), altrimenti 1 per casello provato, massimo 2. Alla polizia, se vince, 3 a chi arresta e 2 agli altri; 1 a testa se scade il tempo.

**Si riapre se** in 200 partite tra bot il ladro vince meno del 35% o più del 65%, o la durata mediana esce da 5-8 minuti.
