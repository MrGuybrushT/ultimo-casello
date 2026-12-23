# 0002 · Il server decide, il client indovina

Stato: accettata, 2026-12-22

**Contesto.** Malalago è single player e il suo `World` è costruito attorno a un solo giocatore. Street Racer ha già server autoritativo, predizione e riconciliazione, ma per due auto.

**Decisione.**

- Simulazione sul server a 60 Hz, snapshot a 30 Hz, JSON. Il client manda solo i comandi.
- Il client predice la propria auto contro muri e arredo. Tutte le altre auto le vede con 100 ms di ritardo, interpolate.
- Nasce una classe `Match` nuova, a più giocatori. Fisica, collisioni e traffico si estraggono da `World`; il resto di `World` non si porta.

**Perché non adattare `World`.** Missioni, soldi, armi e pedoni ci passano in mezzo. Costerebbe più toglierli che riscrivere il ciclo.

**Costo misurato.** La città grande di Malalago, con traffico, pedoni e polizia, costa 0,67 ms a tick sulla macchina cloud: circa il 4% di un core. Con sei giocatori sparsi il traffico sale; la stima è 8% a stanza, da misurare.

**Si riapre se** gli snapshot superano 50 KB/s per giocatore (si passa al binario) o i contatti tra auto risultano ingiocabili con 80 ms di latenza.

**Aggiornamento, stessa notte.** Le altre auto non si vedono con 100 ms di ritardo ma con 2 tick (33 ms), e si urtano esattamente dove si vedono. Con 100 ms l'auto disegnata e quella contro cui sbattevi erano due auto diverse, e in un gioco fatto di sportellate si nota. Prezzo: se la rete singhiozza, gli altri scattano un po' prima.

Misurato: correzione sotto i 25 cm nel 90% dei casi anche con 80 ms di latenza, meno di 50 KB/s a giocatore con sei client veri.
