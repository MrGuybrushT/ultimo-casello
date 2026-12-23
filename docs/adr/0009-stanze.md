# 0009 · Stanze con link, nessun account

Stato: accettata, 2026-12-22

**Decisione.** Nome, link, si gioca. Si riusano i limiti di Street Racer: controllo dell'origine, messaggi da 2 KB al massimo, tetto ai messaggi al secondo, nomi ripuliti.

- Il codice stanza passa da 4 a 6 caratteri: circa un miliardo di combinazioni invece di un milione.
- Un gettone casuale nella scheda del browser permette di rientrare al proprio posto.
- Le stanze vuote spariscono dopo 60 secondi. Non si salva niente su disco.
- La porta ascolta solo su localhost; davanti ci va Caddy, che blocca `/metrics`.

**Si riapre se** diventa pubblico e arrivano sconosciuti con troppo tempo libero.
