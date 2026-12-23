# 0001 · Un container, un processo

Stato: accettata, 2026-12-22

**Decisione.** TypeScript, Three.js con `WebGLRenderer`, Vite, `ws`. Un solo processo Node 24 serve i file e i WebSocket, in un'immagine distroless non-root con filesystem in sola lettura. Le stanze vivono in memoria, come in Street Racer.

**Perché Node 24 e non 26.** È quello di Malalago, è supportato fino ad aprile 2028 e due giochi con lo stesso runtime si aggiornano insieme.

**Conseguenze.** Un riavvio uccide le partite in corso. Il server ora simula invece di distribuire file, quindi i limiti di Malalago (0,5 CPU, 128 MB) non bastano: si parte da 1 CPU, 256 MB e 8 stanze.

**Si riapre se** serve più di un'istanza, oppure il tick supera 8 ms.
