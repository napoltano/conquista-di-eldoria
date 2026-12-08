"""Configurazioni delle mappe di gioco. Ogni mappa: continenti (parti fatte di cerchi con n territori),
nomi dei territori, rotte marittime tra continenti, decorazioni del terreno."""

ELDORIA = dict(
  id="eldoria", name="Eldoria", desc="Il mondo classico: 8 regni e 72 territori. Ideale da 4 a 12 giocatori.",
  players=[2, 12], seed=7, separate=True,
  continents=[
    dict(id="gelidia", name="Gelidia, Terre del Gelo", color="#9fc3d9", parts=[
      dict(n=9, circles=[(560,120,80),(680,105,90),(800,125,95),(930,110,90),(1050,130,80),(640,170,60),(900,175,70)])]),
    dict(id="sylvaren", name="Sylvaren, Foresta Elfica", color="#7fb069", parts=[
      dict(n=8, circles=[(300,330,120),(230,430,100),(380,440,95),(330,250,85),(420,330,70)])]),
    dict(id="valdoria", name="Regno di Valdoria", color="#e0c068", parts=[
      dict(n=12, circles=[(760,430,130),(860,500,130),(700,540,100),(830,360,100),(950,420,85),(780,600,90)])]),
    dict(id="khazdur", name="Khazdur, Montagne dei Nani", color="#b39b8e", parts=[
      dict(n=9, circles=[(1250,330,115),(1340,270,90),(1180,400,85),(1330,400,80),(1200,250,70)])]),
    dict(id="morvath", name="Morvath, Terre Oscure", color="#9a82b8", parts=[
      dict(n=9, circles=[(1300,720,115),(1220,780,90),(1390,650,85),(1400,780,85),(1240,680,70)])]),
    dict(id="sharrak", name="Sharrak, Deserto Dorato", color="#e8a465", parts=[
      dict(n=9, circles=[(800,830,110),(700,860,85),(900,860,95),(840,760,70),(980,820,60)])]),
    dict(id="smeraldo", name="Arcipelago di Smeraldo", color="#5fb3a1", parts=[
      dict(n=2, circles=[(250,740,70),(320,720,45)]),
      dict(n=1, circles=[(420,800,48)]),
      dict(n=2, circles=[(200,880,55),(280,900,50)]),
      dict(n=1, circles=[(400,920,42)]),
      dict(n=1, circles=[(110,780,40)]),
      dict(n=1, circles=[(520,900,40)])]),
    dict(id="pyrrhos", name="Pyrrhos, Isole di Fuoco", color="#d9746a", parts=[
      dict(n=3, circles=[(1420,110,70),(1490,150,55)]),
      dict(n=2, circles=[(1540,300,50),(1520,360,35)]),
      dict(n=2, circles=[(1330,90,45),(1250,80,35)]),
      dict(n=1, circles=[(1560,460,38)])]),
  ],
  names={
    "gelidia": ["Brinavalle","Cima Algida","Fiordo Nero","Vetta di Ymir","Lago Cristallo","Steppa Bianca","Porto Boreale","Ghiacciaio Muto","Rocca Inverna"],
    "sylvaren": ["Bosco Lunare","Radura d'Argento","Valle dei Salici","Querciantica","Sorgente Elfica","Selva Smeraldina","Torre di Lirien","Colli Fatati"],
    "valdoria": ["Altamura","Campi d'Oro","Ponte Regio","Castelfiume","Borgo Leone","Pianure di Aster","Corona Bianca","Vallalta","Marca Orientale","Rocca Grifone","Colle dei Re","Porto Valdo"],
    "khazdur": ["Forgia Profonda","Picco di Durin","Miniere di Ferro","Sala dei Martelli","Gola Tonante","Cresta di Pietra","Passo del Drago","Bastione Grigio","Vena d'Argento"],
    "morvath": ["Palude Nera","Torre del Negromante","Bosco Cinereo","Valle delle Ombre","Rovine di Morth","Fossa Cremisi","Lande Spettrali","Cittadella Scura","Guado dei Corvi"],
    "sharrak": ["Oasi di Zahir","Dune Cantanti","Città di Ottone","Canyon Rosso","Sabbie Erranti","Tempio del Sole","Pozzo dei Djinn","Mar di Sale","Porta del Deserto"],
    "smeraldo": ["Isola Corallo","Baia Turchese","Isola delle Sirene","Atollo Perlato","Scoglio del Kraken","Isola Lanterna","Rifugio Pirata","Isola Medusa"],
    "pyrrhos": ["Monte Ardente","Caldera Nera","Isola Fenice","Lago di Lava","Cenere Alta","Scogli di Brace","Isola Salamandra","Faro Vulcanico"],
  },
  links=[("gelidia","sylvaren",1),("gelidia","valdoria",2),("gelidia","pyrrhos",1),("gelidia","khazdur",1),
         ("sylvaren","valdoria",2),("sylvaren","smeraldo",1),("valdoria","khazdur",2),
         ("valdoria","sharrak",2),("khazdur","morvath",1),("khazdur","pyrrhos",1),("morvath","sharrak",1),
         ("smeraldo","sharrak",1),("morvath","pyrrhos",1)],
  deco={"gelidia": ["peak", "pine"], "sylvaren": ["tree", "tree", "pine"], "valdoria": ["castle", "wheat", "tree"],
        "khazdur": ["mountain", "mountain", "peak"], "morvath": ["deadtree", "spire", "deadtree"],
        "sharrak": ["dune", "palm", "dune"], "smeraldo": ["palm", "palm"], "pyrrhos": ["volcano", "rock"]},
  title=("ELDORIA", "MARE DELLE NEBBIE"),
)

ARCIPELAGO = dict(
  id="arcipelago", name="Arcipelago delle Mille Isole", desc="48 territori sparsi su isole: tante rotte marittime, galeoni e grifoni al potere. Da 2 a 8 giocatori.",
  players=[2, 8], seed=21, separate=True,
  continents=[
    dict(id="corallo", name="Isole di Corallo", color="#5fb3a1", parts=[
      dict(n=4, circles=[(260,260,95),(330,320,70)]), dict(n=2, circles=[(470,160,60)]), dict(n=2, circles=[(140,440,58)])]),
    dict(id="nebbie", name="Regno delle Nebbie", color="#9fc3d9", parts=[
      dict(n=5, circles=[(800,180,100),(900,210,80),(710,210,60)]), dict(n=2, circles=[(1040,110,55)]), dict(n=1, circles=[(620,80,40)])]),
    dict(id="fuoco", name="Isole Brace", color="#d9746a", parts=[
      dict(n=4, circles=[(1340,230,95),(1420,300,70)]), dict(n=2, circles=[(1210,110,52)]), dict(n=2, circles=[(1500,470,55)])]),
    dict(id="giada", name="Giadaterra", color="#7fb069", parts=[
      dict(n=5, circles=[(800,530,105),(715,570,75),(885,570,75)]), dict(n=2, circles=[(560,420,55)]), dict(n=1, circles=[(1030,450,42)])]),
    dict(id="ambra", name="Costa d'Ambra", color="#e8a465", parts=[
      dict(n=4, circles=[(330,760,95),(250,700,60)]), dict(n=2, circles=[(490,890,58)]), dict(n=2, circles=[(120,890,50)])]),
    dict(id="ombra", name="Scogli d'Ombra", color="#9a82b8", parts=[
      dict(n=4, circles=[(1250,770,95),(1340,720,70)]), dict(n=2, circles=[(1070,890,58)]), dict(n=2, circles=[(1490,890,52)])]),
  ],
  names={
    "corallo": ["Baia Corallina","Punta Sirena","Isola Conchiglia","Faro Azzurro","Atollo Gemello","Scoglio Perla","Isola Medusa","Lido dei Granchi"],
    "nebbie": ["Porto Velato","Rocca Grigia","Brughiera Muta","Torre del Faro","Valle Fumosa","Isola Nebbiosa","Capo Silenzio","Scoglio Fantasma"],
    "fuoco": ["Vulcano Rosso","Caldera Ardente","Porto Cenere","Isola Lapillo","Baia Zolfo","Isola Fenice","Scoglio Rovente","Lago di Magma"],
    "giada": ["Giungla di Giada","Tempio Verde","Cascate Lucenti","Porto Smeraldo","Collina dei Pappagalli","Isola Liana","Isola Mango","Laguna Quieta"],
    "ambra": ["Dune d'Ambra","Porto Mercante","Faro del Sole","Baia Dorata","Isola Ostrica","Scoglio Pirata","Isola Palma","Atollo Salato"],
    "ombra": ["Rovine Sommerse","Faro Spento","Grotta del Kraken","Isola Corvina","Baia dei Relitti","Scoglio Nero","Isola Teschio","Fossa Abissale"],
  },
  links=[("corallo","nebbie",2),("corallo","giada",1),("corallo","ambra",1),("nebbie","fuoco",1),("nebbie","giada",2),
         ("fuoco","giada",1),("fuoco","ombra",1),("giada","ambra",1),("giada","ombra",2),("ambra","ombra",1)],
  deco={"corallo": ["palm", "palm"], "nebbie": ["pine", "castle", "rock"], "fuoco": ["volcano", "rock"],
        "giada": ["tree", "palm", "tree"], "ambra": ["dune", "palm"], "ombra": ["deadtree", "spire", "rock"]},
  title=("MILLE ISOLE", "OCEANO DI CRISTALLO"),
)

VALLE = dict(
  id="valle", name="Valle di Ferro", desc="Un solo grande continente con 36 territori e confini di terra ovunque: partite rapide e combattute. Da 2 a 6 giocatori.",
  players=[2, 6], seed=33, separate=False,
  continents=[
    dict(id="altopiano", name="Altopiano di Ferro", color="#b39b8e", parts=[dict(n=8, circles=[(450,360,190),(300,460,140),(580,260,120)])]),
    dict(id="foresta", name="Foresta dei Lupi", color="#7fb069", parts=[dict(n=7, circles=[(820,300,190),(980,330,150)])]),
    dict(id="lago", name="Terre del Lago", color="#5fb3a1", parts=[dict(n=6, circles=[(1210,420,170),(1330,360,120)])]),
    dict(id="pianura", name="Pianura d'Oro", color="#e0c068", parts=[dict(n=8, circles=[(640,640,190),(430,650,140),(780,760,110)])]),
    dict(id="palude", name="Paludi Rosse", color="#d9746a", parts=[dict(n=7, circles=[(1060,670,190),(1230,640,140)])]),
  ],
  names={
    "altopiano": ["Forte Incudine","Picco del Corvo","Miniera Profonda","Passo Gelido","Rocca Martello","Cava d'Argento","Torre di Guardia","Gola del Vento"],
    "foresta": ["Tana dei Lupi","Querceto Antico","Radura Lunare","Bosco Silente","Ponte di Liane","Capanna dell'Eremita","Sentiero Oscuro"],
    "lago": ["Riva Lucente","Isola del Mulino","Porto Lacustre","Canneto","Villa delle Ninfe","Ponte dei Pescatori"],
    "pianura": ["Granaio Reale","Borgo Spiga","Mulino a Vento","Campi Dorati","Fiera del Raccolto","Castel Grano","Vigne Alte","Strada Maestra"],
    "palude": ["Acquitrino Rosso","Capanna della Strega","Torre Affondata","Bruma Cremisi","Rovine del Ponte","Stagno dei Rospi","Cimitero dei Fuochi"],
  },
  links=[],
  deco={"altopiano": ["mountain", "peak", "mountain"], "foresta": ["pine", "tree", "pine"], "lago": ["tree", "castle"],
        "pianura": ["wheat", "castle", "wheat"], "palude": ["deadtree", "spire"]},
  title=("VALLE DI FERRO", "MARE INTERNO"),
)

MAPS = {m["id"]: m for m in (ELDORIA, ARCIPELAGO, VALLE)}
