# 0010 · Si collauda senza browser

Stato: accettata, 2026-12-22

**Decisione.** La build Docker fallisce se fallisce uno di questi:

- **Riservatezza:** nessuna informazione del ladro ai poliziotti fuori vista (ADR 3).
- **Rete:** sei client veri su WebSocket completano una partita, anche con 80 ms di latenza.
- **Regole:** un test per ogni esito della tabella dell'ADR 4.
- **Mappa:** uscite raggiungibili con 200 seed diversi (ADR 6 e 11).

Le 200 partite tra bot girano a parte, perché misurano l'equilibrio e non la correttezza. In produzione ci sono `/healthz`, `/metrics` con durata del tick e byte per giocatore, e log JSON.
