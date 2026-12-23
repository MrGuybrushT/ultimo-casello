# 0003 · Ognuno riceve solo ciò che può vedere

Stato: accettata, 2026-12-22

**Decisione.** Il server costruisce uno snapshot diverso per ogni giocatore. Un'auto entra nello snapshot solo se è entro 80 m e in linea di vista. `World.sees()` di Malalago fa già il calcolo contro edifici e boschi.

- **Vale per tutte le auto, non solo per il ladro.** Se il traffico fosse sempre visibile, un'auto che compare dal nulla sarebbe lui.
- **Nessuna etichetta “ladro”.** Il poliziotto riceve un'auto con modello, colore e un id che cambia a ogni avvistamento. La sagoma si evidenzia solo se quell'auto è già segnalata.
- **Radio.** Se un collega lo vede, gli altri ricevono la posizione una volta al secondo. Perso il contatto, resta l'ultimo punto noto.
- **Segnalazioni.** Un incidente o un furto d'auto davanti a testimoni produce un cerchio di 60 m, con 2 secondi di ritardo.
- **Il ladro** segue la stessa regola: vede la polizia solo a vista, ma sente le sirene entro 120 m. Sa però che cosa la polizia sa di lui (vedi l'aggiunta del 23 dicembre).
- Quale casello è libero non lo sa nessun client finché non viene rivelato al ladro. Alla polizia non viene detto: un client della polizia continua a ricevere i furgoni al loro posto finché non li ha in vista. Le strade chiuse le conosce subito solo la polizia.

**Collaudo.** Un test legge ogni messaggio diretto ai poliziotti e fallisce se contiene la posizione del ladro fuori vista. Blocca il commit.

**Si riapre se** la polizia si annoia: prima si allarga il raggio delle segnalazioni, poi quello della vista.

**Aggiunte, stessa notte.**

- Dopo 40 secondi senza notizie arriva una segnalazione vaga (“uno guida come mio genero, zona Depositi”). Senza, la polizia si annoiava.
- Se il ladro cambia auto senza testimoni, la polizia continua a cercare la vecchia. Quella nuova diventa sospetta se corre o sbatte davanti a una volante; al casello sbarrato i furgoni ne riferiscono il modello.

**Aggiunta, 23 dicembre: il ladro sa quando l'hanno segnalato.** Prima si ritrovava tre volanti addosso senza sapere quale errore le avesse chiamate. Ora riceve tre segnali:

| Segnale | Che cosa dice |
| --- | --- |
| Fumetto con la cornetta e gracchio di radio, sul punto esatto | La causa: furto segnalato, pensionato al balcone, automobilista, furgoni blindati, posto di blocco sfondato, cambio visto, riconosciuto perché correva o ha urtato una volante |
| Cerchio sulla mappa | Lo stesso cerchio impreciso che riceve la polizia. Per entrambi sbiadisce in 16 secondi |
| Livello, sotto l'orologio | **Anonimo:** non sanno che auto ha, o ne sanno solo il modello. **Ricercato:** conoscono l'auto ma non la vedono. **Ti vedono:** una volante l'ha a vista |

- Il fumetto parte quando qualcuno telefona, il cerchio 2 secondi dopo, quando la polizia lo riceve: due secondi per cambiare strada.
- Il livello dice al ladro quando ha seminato tutti. È voluto: la tensione nasce dal saperlo, non dal tirare a indovinare.
- Non riceve mai la posizione delle volanti. Il punto esatto del fumetto va solo a lui: il collaudo fallisce se finisce in un messaggio per la polizia.
