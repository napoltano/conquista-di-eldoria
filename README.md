# ⚔️ Conquista di Eldoria

Gioco di strategia e conquista in stile Risiko, online, da **2 a 12 giocatori**, ognuno dal proprio telefono o computer. Si gioca nel mondo fantasy di **Eldoria**: 8 regni e 72 territori.

## Cosa c'è dentro

- **Multigiocatore in tempo reale**: si entra con un codice di 4 lettere o con un link. Se cadi la connessione rientri al tuo posto.
- **Bot**: l'host può riempire i posti vuoti con avversari controllati dal computer. Se un giocatore resta offline per 30 secondi durante il suo turno, un bot gioca al posto suo finché non torna. Chi abbandona viene sostituito da un bot.
- **Notifiche "è il tuo turno"** anche a telefono bloccato (su iPhone dopo aver aggiunto il gioco alla schermata Home).
- **Chat** con reazioni rapide, già nella sala d'attesa.
- **Salvataggio** delle partite su database (Upstash Redis, gratuito), così sopravvivono ai riavvii del server.
- **App installabile** (PWA) sulla schermata Home, senza store.
- **Narratore** 🎙️ a voce (sintesi vocale italiana del telefono) e a testo: annuncia assalti, conquiste, disfatte, imprese ed eliminazioni.
- **Suoni diversi per ogni attacco**: tamburi e corni per gli assalti, carica e clangore di spade, onde e cannoni per gli sbarchi, ali e bombe per i grifoni, ruggito per i draghi, magia per i maghi, gong per le eliminazioni (tutto generato dal browser, nessun file audio).
- **Animazioni di battaglia**: freccia e spade sul territorio attaccato, soldati che caricano, scintille, bandiera piantata e colore che invade il territorio conquistato, galeoni che navigano, stormi di grifoni con esplosioni, fiamme del drago, schermata di eliminazione e mappa che trema nelle battaglie più grandi.
- Mappa illustrata: confini morbidi, montagne, foreste, deserti, vulcani, navi e mostri marini.
- **Tutorial** al primo avvio, pulsante 🎯 "il mio fronte", scheda dettagli tenendo premuto un territorio.

### Mappe 🗺️
| Mappa | Territori | Regni | Giocatori | Carattere |
|---|---|---|---|---|
| **Eldoria** | 72 | 8 | 2-12 | Il mondo classico, continenti e rotte marittime |
| **Arcipelago delle Mille Isole** | 48 | 6 | 2-8 | Tante isole e rotte: galeoni e grifoni contano molto |
| **Valle di Ferro** | 36 | 5 | 2-6 | Un unico continente con confini di terra: partite rapide |

Le mappe si generano con `python3 tools/gen_map.py <id>` a partire da `tools/map_configs.py`: per aggiungerne una basta descrivere regni, territori e rotte.

### Profilo, corone e Armeria 👑
Ogni dispositivo ha un profilo (senza registrazione). A fine partita si guadagnano **corone**: 20 per aver giocato, +60 per la vittoria, +1 ogni 10 oro rimasto, +10 per ogni avversario eliminato. Nell'**Armeria** si sbloccano forme delle armate (scudo, rombo, esagono, stella, torre, corona), motivi degli stendardi che decorano i propri territori (righe, puntini, scacchi, onde, rune, stelle) ed emblemi che sventolano sulla propria roccaforte. Sono solo estetici: non cambiano l'equilibrio.

### Diplomazia e alleanze 🤝
Dal menu 🤝 si propone un patto a un altro giocatore (anche ai bot, che decidono da soli), che può accettare o rifiutare.

| | 📜 Patto pubblico | 🕯️ Patto segreto |
|---|---|---|
| Bonus | +1 rinforzo per alleato (max +2); in difesa +1 al dado più alto se confini con l'alleato | +10 oro a giro; vedete l'obiettivo segreto l'uno dell'altro |
| Penalità | −10 oro a giro; tutti lo sanno | Nessun aiuto militare; ogni giro le spie possono scoprirlo (12%) |
| Se tradisci | Infamia: −3 rinforzi per 2 giri e −50 oro; la vittima riceve 3 armate | Il complotto è svelato a tutti e perdi 25 oro |

- Attaccare un alleato (anche con grifoni, drago o galeone) **rompe il patto**: è un tradimento, annunciato a tutti.
- Un patto segreto può essere **reso pubblico** in qualsiasi momento; un'alleanza si può anche **sciogliere** senza penalità.
- Quando un patto pubblico viene stretto o reso pubblico suona la **tromba** e si srotola una **pergamena** per tutti; i firmatari vedono le loro condizioni (bonus e penalità). I patti segreti li vedono solo i due alleati.
- **Pace di Eldoria** 🕊️: se restano almeno 3 giocatori e sono tutti alleati tra loro da almeno 3 giri, la partita finisce e vincono tutti insieme. L'host può cambiarla nella lobby (2 giocatori/2 giri, 4 giocatori/5 giri, oppure disattivata).

### Truppe iniziali e tributo d'oro 💰
- **Truppe iniziali** (scelta nella lobby): *Abbondanti* (+50%, predefinite), *Massicce* (doppie) o *Classiche* come nel Risiko. Nello schieramento a turni si piazzano 5 armate per turno (6 con le massicce, 3 con le classiche).
- **Tributo**: a ogni giro tutti ricevono +10 oro, +1 ogni 6 territori e +5 per ogni continente. Chi scende sotto i 40 oro riceve anche l'**aiuto del re** (+15), così nessuno resta a secco.

### Suoni ed effetti 💥
Esplosioni vere (palla di fuoco, fumo e detriti) per ogni armata persa in battaglia, per le bombe dei grifoni, il drago e le eruzioni; scoppio grande con tremore della mappa quando un territorio cade; monete per il tributo; battito del cuore quando ti attaccano e ti restano 3 territori o meno.

### Rientro in partita
Riaprendo l'app non si rientra più da soli: la home mostra **▶️ Riprendi la partita** (con ✕ per dimenticarla). Si rientra in automatico solo ricaricando la pagina durante la partita, se cade la connessione o aprendo il link o la notifica della stanza.

### Ricchezze dei giocatori e Carta Ladro 🦹
- In alto, sotto la barra del turno, c'è una striscia con **tutti i giocatori**: simbolo, 💰 oro, 🏰 territori, ⚔️ armate, 🃏 carte e truppe speciali. Chi sta giocando è illuminato.
- Tocca un giocatore per vedere la sua scheda: continenti, proprietà, territori più forti (tocca per andarci sulla mappa).
- **Carta Ladro** (bottega, 45 oro): nel tuo turno mandi un ladro in un territorio nemico confinante. Riesce 2 volte su 3 (meno se c'è un golem): ruba il 30% dell'oro della vittima (massimo 80) e una sua proprietà a caso (carta, truppa, drago o il golem di guardia). Se il territorio ha 1 sola armata, a volte il ladro si prende anche quello. Se viene preso, la vittima incassa 15 oro di taglia. Un ladro per turno; derubare un alleato è tradimento.

### Eventi straordinari 🐙🌋
Dal secondo giro, all'inizio di ogni turno c'è il **5%** di probabilità che arrivi un evento (si può disattivare nella lobby):
- 🐙 **Kraken** – colpisce le coste e affonda i galeoni in mare
- 🌋 **Eruzione**, 🌊 **Maremoto**, ☠️ **Peste**, 🐉 **Drago selvaggio**

L'evento dura **3 giri** e colpisce i territori evidenziati sulla mappa. Chi è colpito può combatterlo nel suo turno (⚔️ Combatti: 3 dadi contro 2) per abbassargli la vita. Se viene sconfitto, l'oro va diviso fra chi ha combattuto; se no, alla fine scatena un colpo finale devastante.

### Pausa, fine partita e cronaca parlante ⏸️🔊
- ⏸️ **Pausa** dal menu ⚙️: ferma timer, scommesse e bot per tutti. Chiunque può riprendere.
- 🏁 **Termina ora** (solo l'host): chiude la partita così com'è. Vince chi ha più territori (a parità, più armate) e compare la classifica finale.
- 🔊 **Ascolta** nella cronaca: il cronista legge ad alta voce le ultime imprese, la classifica e l'evento in corso.

### Meno attese quando si è in tanti ⚡
- **Rinforzi simultanei**: a inizio giro tutti schierano insieme, poi si attacca a turno (attivi in automatico da 7 giocatori in su).
- **Turni di squadra simultanei**: i compagni giocano il turno contemporaneamente. Con 12 giocatori in 3 squadre un giro dura 3 turni invece di 12.
- **Partita in diretta**: mentre aspetti vedi in tempo reale quale territorio sta selezionando chi gioca e la freccia del suo attacco.
- **Cronaca epica**: un narratore annuncia le imprese (regni conquistati, battaglie sanguinose, eliminazioni, rimonte).
- **Diplomazia segreta**: messaggi privati tra due giocatori, con frasi rapide (tregua, alleanza, patto rotto).
- **"Mentre eri via"**: al rientro, un riepilogo dei territori persi e conquistati e delle notizie principali.
- **Battaglie con scommesse**: quando qualcuno attacca, la mappa di tutti si sposta sulla battaglia e si apre una finestra (30 secondi, regolabile) in cui gli altri puntano oro sul Sì o sul No; il difensore, se la regola è attiva, sceglie i dadi. Poi l'attaccante **tocca il pulsante (o scuote il telefono) per lanciare i dadi**. La finestra si chiude prima se tutti hanno puntato o passato.
- **Bottega** 🏪: con l'oro (scommesse vinte, +5 a conquista, +50 per un'eliminazione) si comprano 🦅 Grifoni (attacchi aerei con gittata massima: bombardano ma non conquistano, e possono essere abbattuti), ⛵ Galeoni (sbarco su una costa nemica lontana con +1 al dado), 🐉 Draghi, 🗿 Golem (+1 in difesa a un territorio) e 🧙 Maghi (+4 armate).
- **Schiera in automatico** 🤖: mette le armate sui confini più minacciati.
- **Prepara i rinforzi**: mentre aspetti pianifichi dove mettere le armate; quando tocca a te vengono schierate in automatico.
- **Notifiche** anche quando ti conquistano un territorio o ricevi un messaggio privato; timer di 90 secondi proposto in automatico con più di 6 giocatori.

## Regole (Risiko classico, adattato a 12 giocatori)

| | Regola |
|---|---|
| **Preparazione** | I territori sono distribuiti a caso con 1 armata ciascuno; poi si schierano le altre armate a turno, 3 alla volta (o tutti insieme). |
| **Armate iniziali** | Circa 2,7 armate per territorio in totale: 65 a testa in 3, 32 in 6, 16 in 12. |
| **Rinforzi** | 1 armata ogni 3 territori + il bonus di ogni regno posseduto interamente. |
| **Tris di carte** | 3 Draghi = 4 · 3 Fanti = 6 · 3 Cavalieri = 8 · uno per tipo = 10 · Jolly + 2 uguali = 12; +2 armate su ogni territorio delle carte che possiedi. |
| **Attacco** | Chi attacca tira fino a 3 dadi (lasciando almeno 1 armata), chi difende fino a 3. Si confrontano dal più alto; **il pareggio vince il difensore**. |
| **Conquista** | Nel territorio conquistato entrano almeno tante armate quanti i dadi dell'ultimo lancio; puoi portarne di più. |
| **Spostamento** | Uno solo a fine turno, tra due tuoi territori confinanti. |
| **Carte** | Una carta se nel turno hai conquistato almeno un territorio. Chi elimina un giocatore prende le sue carte. |
| **Vittoria** | Completa il tuo **obiettivo segreto**, oppure, in "Conquista del mondo", prendi tutta la mappa. |

Adattamenti per giocare in tanti: mappa da 72 territori; con più di 6 giocatori le soglie degli obiettivi "conquista N territori" si abbassano; con 2 giocatori si gioca a "Conquista del mondo".

### Regole della casa (facoltative, le sceglie l'host)

- **Il difensore sceglie i dadi**: 15 secondi per decidere, poi tira il massimo.
- **Carte a valore crescente**: 4, 6, 8, 10, 12, 15, poi +5 a ogni tris.
- **Spostamento lungo**: tra territori tuoi collegati, anche lontani.
- **Squadre**: 2, 3, 4 o 6 squadre. Non si attaccano gli alleati; vince la squadra che conquista Eldoria.
- **Fazioni e draghi** ✨ (modalità a parte, non è Risiko ufficiale): ogni giocatore sceglie una fazione con un potere e ha un drago da usare una volta (brucia metà delle armate di un territorio nemico confinante, massimo 5).

| Fazione | Potere |
|---|---|
| 👑 Umani di Valdoria | +2 armate di rinforzo ogni turno |
| ⚒️ Nani di Khazdur | In difesa il dado più alto vale +1 |
| 🏹 Elfi di Sylvaren | Spostamento lungo |
| 👹 Orchi di Morvath | Attaccando con 3 dadi il più alto vale +1 |
| 🐪 Nomadi di Sharrak | Con 3+ conquiste in un turno peschi 2 carte |
| 🏴‍☠️ Pirati di Smeraldo | Attaccando via mare il dado più alto vale +1 |
| ❄️ Popolo di Gelidia | Sempre almeno 5 armate di rinforzo |
| 🔥 Signori di Pyrrhos | 2 draghi invece di 1 |

## Metterlo online gratis (Render)

1. Vai su [render.com](https://render.com) e accedi con il tuo account GitHub.
2. **New → Blueprint**, scegli il repository `conquista-di-eldoria`: Render legge `render.yaml` e configura tutto da solo.
   (In alternativa: **New → Web Service**, build `npm install`, start `npm start`, piano Free.)
3. Dopo un paio di minuti il gioco è online, a un indirizzo tipo `https://conquista-eldoria.onrender.com`.

Ogni volta che il codice su GitHub cambia, Render aggiorna il gioco da solo.

### Salvataggio delle partite

Il `render.yaml` crea anche un database **Render Key Value** gratuito (`eldoria-salvataggi`) e lo collega da solo al gioco con la variabile `REDIS_URL`: le partite sopravvivono quando il server si addormenta o si riavvia. Il Key Value gratuito tiene i dati in memoria: in rari casi di manutenzione di Render possono andare persi.

### Alternativa: Upstash (gratis, dati su disco)

Il piano gratuito di Render spegne il server dopo 15 minuti senza nessuno collegato e cancella i file. Per salvare partite e notifiche:

1. Crea un account su [upstash.com](https://upstash.com) → **Create Database** (Redis, regione Europa, piano Free).
2. Nella pagina del database copia **UPSTASH_REDIS_REST_URL** e **UPSTASH_REDIS_REST_TOKEN**.
3. Su Render → il tuo servizio → **Environment** → incolla le due variabili e salva.

Il primo accesso dopo un periodo di inattività può richiedere circa 30 secondi, il tempo che Render riaccenda il server.

### Variabili d'ambiente (tutte facoltative)
- `EVENT_CHANCE` – probabilità di un evento per turno (predefinita 0.05)

| Variabile | A cosa serve |
|---|---|
| `REDIS_URL` | Salvataggio su un Redis qualsiasi (impostata in automatico dal render.yaml) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Salvataggio delle partite su Upstash Redis |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Chiavi delle notifiche push (se mancano vengono generate e salvate da sole) |
| `DATA_FILE` | Percorso del file di salvataggio se non usi Upstash |
| `PORT` | Porta del server (Render la imposta da solo) |

## Provarlo sul computer

```bash
npm install
npm start          # http://localhost:3000
npm test           # partite simulate tra bot con tutte le combinazioni di regole
```

## Struttura

- `server.js`: server multigiocatore (Express + Socket.IO), stanze, riconnessione, bot, timer, chat, notifiche.
- `src/game.js`: motore delle regole. Il server decide tutto, dadi compresi, quindi nessuno può barare.
- `src/bot.js`: intelligenza artificiale dei bot.
- `src/storage.js`: salvataggio su Upstash Redis o su file.
- `src/maps/*.json`: le mappe, generate da `tools/gen_map.py` con le configurazioni di `tools/map_configs.py`.
- `src/profiles.js`: profili, corone e personalizzazioni.
- `public/`: l'app di gioco (`index.html`, `app.js`, `style.css`), service worker e icone.
