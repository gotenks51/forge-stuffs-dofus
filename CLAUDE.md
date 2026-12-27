# Dofus Stuff (optimiseur de stuffs) : cahier des charges pour Claude Code

Ce fichier est la référence du projet. Lis-le en entier avant de modifier quoi que ce soit.
L'utilisateur parle français, joue sur Windows et teste aussi sur iPhone. Réponds-lui en français.

## 1. Le but

Un optimiseur de stuffs Dofus 3.8, façon DofusBook, mais qui **trouve lui-même la meilleure panoplie**
pour une demande : classe, niveau, éléments (un ou plusieurs), dommages de poussée, PvP ou PvM,
objectif (équilibré, dégâts, survie, sagesse, prospection), minimums de PA/PM/PO, objets exclus.

L'utilisateur veut **tout voir et que tout soit exact** : chaque objet ajouté change les totaux
exactement comme en jeu (une cape +100 Vitalité donne +100 Vitalité et +100 PV au personnage),
le détail de chaque stat, une estimation des dégâts de chaque sort, les parchemins réglables.

## 2. Ce qui existe déjà (fonctionne et testé)

```
server.py            serveur local (Python, bibliothèque standard + OR-Tools) : sert web/ et POST /api/solve
lancer.bat           double-clic sous Windows : installe si besoin et lance le serveur
tools/app/installer.ps1  crée le raccourci « Dofus Stuff » ; installation par une ligne collée dans PowerShell
                     (irm …/main/tools/app/installer.ps1 | iex : pas de .bat, que Windows bloque ; fichier sans BOM) ; le raccourci lance
                     tools/app/DofusStuff.ps1 copié dans %LOCALAPPDATA%\DofusStuff : met à jour depuis la branche main
                     (codeload.github.com), installe Python (winget) et OR-Tools si besoin, lance server.py
solver/reqsolve.py   solveur EXACT (CP-SAT) d'une demande, toute classe/tout niveau ; formules = web/core.js
web/index.html       le site (mobile d'abord, thème sombre inspiré de DofusBook) : 4 onglets en bas sur téléphone
                     (Demande, Stuff, Stats, Mes stuffs), tout visible sur PC. Inventaire : grille 5 colonnes,
                     emplacements gauche/droite, personnage au centre, 6 Dofus en bas, emplacements vides grisés.
                     Stats en listes à 2 colonnes (touche une stat = détail), tableau Base/Parcho modifiable
web/core.js          moteur JS : totaux, conditions, score, optimiseur local (recherche locale + panoplies)
web/app.js           interface ; détecte /api/health pour activer le bouton « Calcul exact »
web/db.json          base : 3 815 équipements, 534 panoplies, 20 classes (champ ic = icône dans img/items.webp,
                     w.dmg = lignes de dégâts d'arme, classes[].art = portraits, classes[].full = personnages entiers)
web/spells.json      sorts des 20 classes (niveaux, dégâts normaux/critiques, PA, portée, lancers, variantes)
web/img/spells.webp  icônes des sorts ; web/img/classes/<id>-m.png / -f.png : portraits officiels ;
                     <id>-m-full.webp / -f-full.webp : personnage entier (18 classes, rendu static.ankama.com)
web/presets.json     144 stuffs Iop 150-155 précalculés (4 éléments × hybride/do pou × 3 objectifs × 6 PA/PM)
web/img/             items.webp (planche 64 colonnes × cases de 48 px), stats/*.png, classes/<id>.png
tools/update.py      mise à jour complète à chaque patch (T1 fait) ; tools/spells.py : classes et sorts
tools/legacy/        première version (Iop 150) : modèle, CP-SAT, lots, affinage. Référence seulement.
data/raw/            données brutes : equipment_raw.json, sets_raw.json, version.json, breeds.json (coûts des stats)
data/cache/          non versionné : tables et archives d'images du jeu (data/cache/dofus3-<version>/)
```

Vérifications déjà faites :
- Le JS (web/core.js) et le Python (solver/reqsolve.py) donnent le même score (écart < 0,05).
- Les 144 stuffs précalculés respectent toutes les règles d'équipement.
- L'optimiseur du navigateur atteint 99,6 à 99,9 % du calcul exact (3 demandes, voir T4).
- Bout en bout : `python server.py`, bouton « Calcul exact » → optimum prouvé en environ 30 s.
- Détail des stats : pour les 42 stats affichées, la somme des sources égale le total.
- `node tests/parity.js` : 444 cas (presets + demandes aléatoires avec parchemins, points manuels, exos,
  jets moyens) identiques en JS et en Python, et chacun des 3 815 objets ajouté seul change les totaux
  exactement de ses valeurs (jets parfaits et moyens). Corrigé au passage : Python arrondissait les jets
  moyens .5 au pair (round), JS vers le haut ; Python utilise maintenant floor(x + 0,5).

## 3. Règles du jeu déjà appliquées (à garder)

- Emplacements : coiffe, cape, amulette, ceinture, bottes, arme, bouclier, familier/monture (un seul
  pour les deux), 2 anneaux distincts, 6 Dofus/trophées distincts. Les trophées mineur/normal/majeur
  d'un même type se cumulent ; deux trophées identiques, non.
- Conditions d'équipement (arbres ET/OU) évaluées sur les totaux du personnage, y compris
  « Bonus de panoplies < 2 » des trophées (Remueur…) : règle 3.7, = nombre de panoplies dont au moins
  2 objets sont portés ; une seule panoplie, même complète, est permise, deux panoplies actives non.
  (Avant la 3.7 : somme de max(0, objets − 1) ≤ 1.)
- Bonus de panoplie : valeur totale pour le nombre d'objets portés (pas incrémentale).
- Les 20 classes ont les mêmes coûts de caractéristiques en 3.8 : paliers 1/2/3/4 points par stat
  aux seuils 0/100/200/300 ; Vitalité 1 pour 1 ; Sagesse 3 pour 1. 6 PA (7 dès le niveau 100), 3 PM.
- PV = 50 + 5 × niveau + Vitalité.
- Jets des objets (R.roll) : 'good' par défaut = bons jets réalistes, floor((2 × min + 8 × max)/10 + 0,5)
  (80 % de la fourchette) ; 'max' parfaits ; 'avg' moyens. Pas d'overmax ni d'exo autre que PA/PM/PO :
  l'utilisateur veut des stuffs réalistes (pas de « Gelano exo 600 vita »).
- Données : version du jeu dans data/raw/version.json (3.8.4.9 au 19/12/2026, identique à api.dofusdu.de/dofus3/v1/meta/version).
  Boucliers forgemageables (Façomage, exos PM vus en jeu). Plafond 6 PO non confirmé (devblog 2011 inaccessible).
- Plafonds du personnage : 12 PA, 6 PM, 6 PO (au-delà, rien ne compte ; le détail affiche « Plafond du jeu »).
  Les conditions d'objets voient la valeur plafonnée.
- Exos (annonce officielle « Nouvelles restrictions PA/PM/PO ») : seuls 1 PA, 1 PM et 1 PO exotiques comptent ;
  un exo par objet, sur un objet forgemageable (coiffe, cape, amulette, ceinture, bottes, anneau, arme, bouclier)
  qui n'a pas déjà la stat. R.exos = 'auto' (choisis par l'optimiseur et le solveur exact), 'none', 'main'
  (R.xpa/xpm/xpo = 0 ou 1). En auto : on essaie les ensembles d'exos maximaux faisables (condition de Hall),
  tous les ensembles seulement si une condition PA/PM d'un objet échoue, puis on retire un à un (PA, PM, PO) les
  exos qui n'améliorent pas le score (exo PO inutile pour les dégâts, exo au-delà d'un plafond). Ce retrait n'est
  pas fait pendant l'optimisation (paramètre fast en JS et Python : même valeur). Même code dans core.js (evalStuff) et reqsolve.py (objective). L'ancien « Exo PM sur le Gelano »
  (R.exo) n'existe plus.
- Exemplaires de l'utilisateur (R.ov[id] = {stat: valeur, x: 'pa'|'pm'|'po'}) : valeur exacte d'une ligne de l'objet
  (jet réglé, overmax) ou ligne ajoutée en forgemagie ; x = exo déjà sur l'objet (acheté exo). itemLines / item_lines
  (PA, PM, PO jamais par les lignes : seulement par x). Un exo d'exemplaire compte même en « Sans exo », un seul par type,
  et son objet n'en porte pas d'autre (fixedExo / fixed_exo, exoCandidates, exoAssign, CP-SAT : c_k = e_k OU objets à
  exo fixe). L'optimiseur et le calcul exact prennent les exemplaires en compte ; R.mine : « seulement mes exemplaires »
  là où il y en a (pool). Interface : sélecteur > « Ton exemplaire : jets et forgemagie », badge FM sur l'emplacement.
  Exemple vérifié : stuff DofusBook d-bk.net/fr/d/1cpUn (Iop 199 do pou ; « 350 Vita » = ligne Vitalité à 350, overmax).
- Forgemagie ajoutée par le site (#fmauto) : « Classique » (par défaut) = jets parfaits (R.roll 'max') + exos auto ;
  « Exos seulement » = bons jets + exos ; « Aucune » = bons jets sans exo. Pas d'overmax automatique (il dépend du puits
  et de la chance) : l'utilisateur entre les siens par exemplaire. Plafonds de l'éditeur (fmCap, FM_W dans app.js) :
  une ligne ne dépasse pas un poids total de 101 (poids par point : Vitalité 0,25 → 404 ; Force… 1 → 101 ; Puissance 2 → 50 ;
  Dommages 20 → 5 ; do élément/poussée/crit 5 → 20 ; % crit 10 → 10 ; % rés 6 → 16 ; rés fixes 2 → 50 ; PA 100, PM 90, PO 51 → 1),
  sauf si le jet maximum d'origine pèse déjà plus ; stats sans rune (% do sorts/mêlée/distance/armes, % rés mêlée/distance) : pas de FM.
  Source : tableau des poids des runes (dafous.app/guides/poids-runes-fm.html), règle des 101 (tutoriel du forum officiel).
- Objets exclus d'office : objets de PNJ/MJ (sans recette et anormalement forts : voir _blacklist
  dans tools/legacy/optimize.py, champ `bl` dans db.json). Dofus « rares » (champ `rare`) masqués
  sauf case cochée. Objets à condition impossible (alignement) ignorés.

## 4. Le modèle de score actuel (identique en JS et Python)

- Dégâts/tour, modèle « sorts » (par défaut, R.model = 'sorts', données web/spells.json) :
  meilleure suite de sorts de la classe sur H = 4 tours (sac à dos à choix multiples sur 4 × PA :
  coût PA, lancers par tour et par cible pour une seule cible, relance et relance initiale, une seule
  variante par paire), divisée par 4. Sorts retenus : niveau débloqué, au moins une ligne de dégâts,
  toutes les lignes dans les éléments choisis, « meilleur élément » ou neutre (si Terre).
  Valeur d'un lancer = (1 − c) × normal + c × critique, c = min(1, (critique du sort + %crit)/100),
  lignes au jet moyen : jet × (100 + stat + puissance)/100 + do + do élément (+ do crit),
  × (100 + % do sorts)/100 × (100 + % mêlée si portée max ≤ 1, sinon % distance)/100.
  Lignes ignorées : poisons (duration > 0), déclencheurs autres que « I », cibles conditionnelles.
  Le score vise une cible sans résistance ; l'affichage (Core.hit, arrondis à chaque étape) prend la
  cible réglable R.tgt = {res, fix} : (dégâts − fixe) × (100 − %)/100.
  Coups d'arme (CAC) : l'arme portée est un « sort » de plus dans la suite (weaponSpell / weapon_spell, t._wid) :
  w.pa PA, w.nb coups par tour, critique w.cc + %crit, critique = jet + w.cb (+ do crit), % dommages d'armes (dArm)
  au lieu de % sorts, lignes de dégâts et de vol de vie (pas les soins). Calcul exact : gain propre de chaque arme
  au point de linéarisation ajouté à D. Iop 200 PvM dégâts : Marteau R'ture ×0,5/tour, 49 % crit.
- Modèle générique (R.model = 'generique', ou classe sans sort de dégâts dans ces éléments) :
  PA × 11 × (100 + stat + puissance)/100 × (1 + 0,2 × c) + PA/3,5 × (dommages + dommages élément
  + c × do crit), avec c = min(1, (15 + %crit)/100). En multi-éléments : moyenne des éléments choisis.
- Poussée (modèle « sorts ») : chaque sort qui pousse (champ `pou` de spells.json, poussée d'ennemis) ajoute à la valeur
  d'un lancer (niveau/2 + 32 + do pou) × pou / 4 × part des poussées contre un obstacle (R.cells 0/4/8 → 0, ½, 1) ;
  ces sorts entrent dans la suite même sans ligne de dégâts (Violence, Coup pour Coup). pushValue / push_value ;
  rotationValue / rotation renvoient (dégâts par tour, dont poussée). Avant (jusqu'au 27/12/2026), la poussée était une
  constante (cases/4 par tour) hors de la suite : Iop 199 « beaucoup de do pou » ne trouvait que 79 do pou.
- PvP : l'adversaire a M.PVP_RES = 30 % de résistances ; elles réduisent les dégâts des sorts (et le modèle générique),
  pas la poussée (elemK / elem_k, appliqué dans le choix de la suite). L'affichage des sorts garde la cible R.tgt.
- Objectif « Do pou max » (goal 'pou') : sc.push / n.dmg + 0,2 × sc.dmg / n.dmg ; CP-SAT : 200000 × do pou + D.
  L'optimiseur du navigateur part aussi d'un stuff do pou quand R.cells > 0 (un stuff élémentaire ne devient pas do pou
  objet par objet). Iop 199 Terre do pou PvP : 615 do pou, Intimidation (3 cases) ≈ 560 contre un obstacle ; exact : 2 220 de poussée/tour.
  Le modèle trouve un stuff élémentaire légèrement meilleur en « Dégâts max » (3 147 contre 2 828 à 30 % de rés.).
- Hybride (R.cells = 4, « Hybride : élément + un minimum de do pou ») : dégâts = somme (sorts + poussée, ½ des poussées
  contre un obstacle) et do pou minimum R.minpou (≈ 2 × niveau par défaut au choix du mode ; pénalité 0,01 par point manquant
  en JS/Python, contrainte dans CP-SAT). Le premier essai, 2√(sorts × poussée), sacrifiait la Terre (619 force, 0 do Terre,
  40 % de rés) : abandonné le 27/12/2026. Équilibré par défaut : w = 0,6 (« Plutôt dégâts ») ; à 0,5 en PvP l'optimiseur
  bascule vers des stuffs très résistants. Iop 199 Terre hybride PvP, w 0,6, do pou ≥ 400 (navigateur = exact) :
  2 482 dégâts / 5 148 PV eff., 1 085 force, 104 do Terre, 415 do pou — mieux que le stuff DofusBook d-bk.net/fr/d/1cpUn
  sur tout (2 155 / 4 968, 965 force, 95, 388 ; sans sa forgemagie). Valeur d'un point (Iop Terre 199) : 1 do Terre ≈ 3,6 force.
- Poussée, modèle générique : (niveau/2 + 32 + do pou) × cases/4 (0, 4 ou 8 cases bloquées par tour).
- Facteur PM : 1 + 0,08 × (min(PM, 7) − 5).
- Survie : PV / (1 − rés% moyenne (plafond 50) − rés fixes moyennes/400) + 0,5 × rés poussée + 0,5 × rés crit.
- Équilibré = 2 × (w × D/Dref + (1−w) × E/Eref), refs = meilleurs stuffs « dégâts » et « survie »
  de la même demande.
- PvP (tous objectifs) : aucune résistance % négative, et moyenne des 5 rés % (plafonnées à 50) ≥ R.minres
  (0/10/20/30, 20 par défaut ; pénalité 0,2 par point manquant en JS/Python, contrainte dans CP-SAT ; resAvg/res_avg).
  Iop 130 Terre PvP dégâts : 5,6 % de rés → 20,6 % pour −8 % de dégâts.
- Exos proposés : encadré « Exos à forgemager » sous l'inventaire, avec PA/PM/PO sans les exos
  (l'utilisateur croyait avoir 12 PA : c'était 11 + l'exo proposé).
- Le solveur exact linéarise les dégâts autour du meilleur stuff connu par dérivées numériques
  (grad_dmg, valable pour les deux modèles ; jusqu'à 6 itérations), puis affine par recherche locale sur le vrai score.
  Survie : tangente exacte de PV/(1 − x) (x = (4 × Σ rés % plafonnées + Σ rés fixes)/2000, borne x ≤ 0,95) ;
  objectif « survie » seul (et référence E de l'équilibré) par la méthode de Dinkelbach : max PV − λ(1 − x),
  λ = rapport du stuff précédent, jusqu'à convergence (exact pour le rapport ; rés poussée/crit au point courant).
  Iop Terre 155 équilibré avec les sorts : optimum en ~40 s ; l'optimiseur du navigateur atteint ~97 %.
- Conseil élément/niveau (bouton « Demander conseil », #advise, ~1 min) : Core.compareElements optimise pour chaque
  élément un stuff dégâts, un stuff survie et un équilibré (refs communes), puis Core.compareLevels refait l'équilibré
  du meilleur élément jusqu'à +10 niveaux, puis plafonne juste sous le niveau requis par ce stuff, et recommence (frontière :
  chaque niveau où un objet utile devient portable, 10 essais max) ; réévalué au niveau requis ; gains ≥ 2 % affichés, seulement
  s'ils battent tous les niveaux plus bas.
  Boutons « Prendre » (charge le stuff et l'élément) et « Passer au niveau N ». Recherche rapide, pas le calcul exact.
- Stats « comme en jeu » (DERIV / derivPart / gameStat en JS, DERIV / deriv_part / game_stat en Python) : Initiative = Force +
  Intelligence + Chance + Agilité + objets ; Tacle et Fuite = Agilité ÷ 10 ; Esquives et Retraits PA/PM = Sagesse ÷ 10 ;
  Prospection = 100 + Chance ÷ 10 ; Pods = 1 000 + 5 × Force (divisions arrondies vers le bas). t garde les valeurs des objets
  (le test « objet seul » reste exact) ; l'affichage montre la valeur du jeu, et les dommages élémentaires y incluent « Dommages »
  (comme DofusBook : 78 do Terre + 17 Dommages = 95). Objectif prospection : valeur du jeu (CP-SAT : 10 × pp + Chance).
- Minimums de stats secondaires R.mins = {ini, fui, tac, esqPA, esqPM, retPA, retPM, pp} (valeurs du jeu) : pénalité par point
  manquant (MIN_W) en JS/Python, contrainte exacte dans CP-SAT (c + 10 × objets ≥ 10 × min). Bouton « Prendre celles du stuff
  affiché » (initiative, fuite, esquives). Iop 199 Terre hybride PvP, w 0,6, do pou ≥ 420, minimums du stuff DofusBook
  (3 077 ini, 70 fuite, 68/40 esquives) : navigateur 2 288 dégâts / 5 098 PV eff., exact 2 514 / 4 871 (DofusBook 2 223 / 5 240).
  Choix « Équilibre dégâts / survie » visible sous l'objectif (#wchips : 0,7 / 0,6 / 0,5 / 0,3 ; avertissement à 0,5 et moins).
  Demandes enregistrées avant (sans R.v) : w 0,5 → 0,6 et do pou 300 → autoPou au chargement. Cas réel de l'utilisateur
  (w 0,5, do pou 300, jets parfaits) : 1 451 dégâts / 11 462 PV eff., 46 % de rés, 51 Dommages, 0 do Terre ;
  à w 0,6 ou 0,7 : 2 567 / 5 320, 1 157 force, 112 Dommages Terre, 420 do pou.
  Do pou minimum par défaut d'un hybride : autoPou = 2,1 × niveau arrondi à 10 (420 au niveau 199).
- Répartition des points choisie par le site (R.pts = 'best', par défaut ; 'elem' = tout dans les éléments ; R.base = à la main) :
  paliers essayés (capList / cap_list) : tout dans les éléments, ou arrêt à 300, 200, 100, 0 par élément et le reste en Vitalité
  (R._cap, autoBase / auto_base). evalStuff / objective non rapides gardent le meilleur palier (ev.cap, t['_cap']) ; l'optimiseur
  du navigateur réajuste les objets au palier trouvé (capRun) ; CP-SAT : points en variables (paliers 1/2/3/4, reste en Vitalité),
  affinage (polish) au palier du stuff. Le sélecteur d'objets garde le palier du stuff affiché (sinon 5 évaluations par objet).
- Minimum de Vie (R.mins.pv, 50 + 5 × niveau + Vitalité ; CP-SAT : Vitalité + 50 + 5 × niveau ≥ min). « Prendre celles du stuff
  affiché » prend aussi la vie. Stuff DofusBook avec sa forgemagie (overmax Vitalité) : 2 139 dégâts / 6 055 PV eff., 4 560 PV ;
  exact avec ses minimums (vie 4 560, ini 2 980, fuite 70, esquives 68/40), sans overmax : 2 189 / 6 157, 4 735 PV, 128 Dommages Terre,
  425 do pou, 200 Force puis Vitalité (~380 s) ; navigateur ~2 045 à 2 116 (11 PA). Effets spéciaux des Dofus (Émeraude, Pourpre,
  Dokoko, Argenté…) : comptés depuis le 27/12/2026 (voir « Combat » ci-dessous).
- Combat (fight en JS et Python, mêmes formules ; score l'applique) :
  · Effets spéciaux des Dofus (DOFUS_FX : 20 Dofus, un bit par Dofus porté dans t._dfx / t['_dfx']), estimés sur
    M.FIGHT_T = 4 tours, a = probabilité d'être attaqué entre deux tours (PvP 1, PvM 0,7), c = part des tours au contact
    (classMelee : part des sorts de dégâts de la classe à portée ≤ 2). Ex. Émeraude : bouclier niveau × c par tour ;
    Dorigami : niveau × 4 ; Argenté 20 % / Scintillant 30 % de la vie ; Dokoko 10 % ; Pourpre +5 % × a ; Abyssal +c PA,
    +(1−c) PM ; Ocre +1−a PA, +20a Fuite ; Ivoire ×1/0,9 ; Source +30 % de rés sur la moitié de la vie ; texte de chaque
    effet compté : FXTXT (fiche de l'objet, « Compté par le site »). Veilleurs, Domakuro, Dofoozbz : 0 (alliés, invocations).
  · Adversaire PvP R.opp = {cls, ret, tac, el} (défauts : aucune classe, retrait 100, tacle 50, tous les éléments).
    Retraits tentés par tour (spells.json « rem », [PA, PM] par classe) : tools/spells.py (removal_profile) prend les sorts
    de retrait de la classe (actions 101, 84, 168, 1079 pour les PA ; 127, 77, 169, 1080 pour les PM ; blocages de 20 points
    ou plus ignorés) et en lance pour 6 PA par tour (REM_BUDGET), meilleurs points par PA d'abord. Xélor 6 PA, Enutrof
    4,7 PA / 5,9 PM, Iop 0 / 6 PM, Pandawa 0. Sans classe : 1 PA et 1 PM. Chaque point retiré avec la probabilité
    0,5 × retrait / esquive × points restants / points de départ, entre 10 et 90 % (lostPts / lost_pts) ; esquive = valeur
    du jeu (Sagesse ÷ 10 + objets) + Cawotte. Dégâts × PA en combat / PA ; PM en combat dans le facteur PM.
    Tacle (devblog « tacle déterministe ») : part gardée = (Fuite + 2) / (2 × (Tacle + 2)) ; M.LEAVE = 25 % des tours à
    fuir ; dégâts et PM × (1 − 0,25 × part perdue). Survie : rés % et fixes moyennées sur les éléments de l'adversaire.
  · CP-SAT : GRAD inclut sag, esqPA, esqPM, fui ; survie sur les éléments de l'adversaire (x = S / DEN, DEN = 400 × n) ;
    gain propre de chaque Dofus à effet au point de linéarisation ajouté à D et à E.
  · « Adapter les Dofus à l'adversaire » (#adapt, Core.adaptSlots) : recherche locale sur d1–d6 seulement, le reste gardé.
    Stuff DofusBook contre un Xélor : 3,8 PA perdus par tour ; Dofus adaptés : Insaisissable majeur, Source, Argenté.
    Exact Iop 199 hybride contre un Xélor (rares exclus) : 1 836 dégâts / 6 347 PV eff., esquive PA 132, 2,1 PA perdus, ~220 s.
  · Pas encore compté : tes propres retraits contre l'adversaire, ton tacle, ses dommages de poussée.
- Les dégâts par tour des sorts sont mémorisés selon les seules stats utiles (DMG_KEYS) : JS et Python.

Les 144 stuffs précalculés (presets.json) l'ont été avec le modèle générique.

## 5. Ce que l'utilisateur a demandé (à faire, dans cet ordre)

### T1. Mise à jour à chaque patch : `python tools/update.py` (FAIT)
Réalisé avec d'autres sources que prévu : **DofusDB est exclu** (sa licence LPNC-IA interdit les projets
faits majoritairement par IA et la mise à disposition de ses données à une IA : ne pas l'utiliser).
Classes, sorts, icônes et portraits viennent des fichiers du jeu exportés par dofusdude
(https://github.com/dofusdude/dofus3-main/releases/download/<version>/<fichier>, tables Unity :
`references.RefIds[].data`). Les grandes illustrations de dofus.com ne sont pas téléchargeables
automatiquement. Le centre de l'inventaire montre le personnage entier rendu par le serveur d'Ankama
(static.ankama.com/dofus/renderer/look/<look en hexadécimal>/full/1/300_400-10.png, look = corps, tête,
couleurs de la classe ; têtes : constante HEADS de tools/update.py, issue de la table Heads du jeu). Forgelance
et Bellaphone n'ont pas de tête connue (Bellaphone n'est pas rendu du tout) : elles gardent le portrait 64 px.

### Interface façon DofusBook (FAIT)
Grand personnage au centre ; fiche objet (jets min–max, jet retenu, arme, conditions, panoplie et paliers)
au survol sur PC et en haut du sélecteur sur téléphone ; sur PC ≥ 1280 px, 3 colonnes (inventaire puis
demande | caractéristiques | sorts, colonnes 2 et 3 collantes à défilement propre). app.js déplace #spells
dans #spcol sur grand écran.
Texte d'origine de la tâche :
- Télécharger depuis l'API dofusdude (`https://api.dofusdu.de/dofus3/v1/fr/items/equipment/all`,
  `/sets/all`) ; les classes et sorts depuis l'API DofusDB (`https://api.dofusdb.fr/breeds`,
  `/spells`, `/spell-levels`, pages de 50 avec `$skip`).
- Télécharger **toutes** les icônes (`image_urls.icon` de chaque objet) : 745 manquent aujourd'hui
  (montures et objets récents). Reconstruire web/img/items.webp et le champ `ic`.
- Recalculer `bl`, `rare`, `classes`, puis écrire web/db.json. Remplacer prep/build_assets/export_site.
- Télécharger l'illustration officielle de chaque classe (DofusDB ou site d'Ankama), pour remplacer
  l'emblème affiché au centre de l'inventaire (`#hero` dans web/app.js, fichiers web/img/classes/).
  Idéalement mâle et femelle, avec un choix dans la demande.
- Afficher un résumé : objets ajoutés, retirés, modifiés depuis la version précédente.
- Le PC de l'utilisateur a un accès Internet normal : pas besoin de contourner quoi que ce soit.

### T2. Tout voir, tout exact (priorité de l'utilisateur)
Déjà fait : parchemins réglables par stat (`R.parcho`), répartition auto ou à la main (`R.base` = valeurs
obtenues avec les points, coût par paliers, points restants affichés), exos PA/PM/PO ajoutés à la main
(`R.xpa/xpm/xpo`, comptés dans les totaux et les conditions, pas encore choisis par l'optimiseur),
toutes les stats secondaires affichées, test par objet. Reste : jets réglables objet par objet.
- **Parchemins réglables** par stat (Force, Intelligence, Chance, Agilité, Vitalité, Sagesse : 0 à 100,
  100 par défaut) et **répartition des points** de caractéristique : automatique (dans les éléments
  choisis) ou manuelle, avec les paliers.
- **Détail de chaque stat** : en touchant une stat, voir d'où elle vient (base, points, parchemins,
  chaque objet, bonus de panoplie, exos, forgemagie). Ajouter un objet +100 Vitalité doit afficher
  exactement +100 Vitalité et +100 PV.
- Jet de chaque objet réglable (min, max, valeur précise) en plus de « parfaits/moyens ».
- Tout afficher : toutes les stats secondaires (tacle, fuite, retraits, esquives, initiative,
  invocations, soins, prospection, pods, dommages mêlée/distance/sorts/armes, résistances
  mêlée/distance…), même celles que le score n'utilise pas.
- Test obligatoire : pour chaque objet de la base, l'ajouter à un stuff vide change les totaux
  exactement de ses valeurs (hors bonus de panoplie et conditions).

### T3. Sorts de chaque classe et estimation des dégâts (FAIT, voir section 4)
Reste possible : poisons, invocations, effets sous condition d'état, bonus de sorts des objets de classe,
dégâts d'arme dans la suite de sorts, plusieurs cibles.
- Importer les sorts de chaque classe et leurs niveaux (dégâts min/max par élément, critique, coût PA,
  portée, lancers par tour, par cible, relance, poussée), et les **variantes** de sorts.
- **Estimation des dégâts** par sort, comme en jeu : min/max/moyenne, coup normal et critique, contre
  une cible réglable (résistances % et fixes), avec puissance, stat, dommages fixes, % dommages
  sorts/mêlée/distance, do crit, et dégâts de poussée par case.
- **Score par classe** : dégâts par tour = meilleure suite de sorts pour les PA disponibles
  (sac à dos avec lancers par tour et par cible), au lieu de « 11 par PA ». La classe change alors
  le stuff optimal. Garder le modèle générique en option pour comparer.
- Mettre à jour en même temps core.js et reqsolve.py (même formule), et le test de parité.

### T4. Forgemagie et exos (exos FAITS)
Fait : exos PA/PM/PO choisis par l'optimiseur (JS) et par CP-SAT (variables e_k, contraintes de Hall,
plafonds par AddMinEquality), option « Sans exo » / « À la main », badge PA/PM/PO sur l'objet exoté.
Iop Terre 155 équilibré exact : 3 120 dégâts / 4 723 PV eff. avec exos, 2 682 / 4 983 sans ; ~65 s.
Optimiseur du navigateur (amélioré) : 99,6 / 99,8 / 99,9 % de l'exact en ~30 s (Node) sur Iop Terre 155 équilibré,
Crâ Air 200 équilibré, Iop Feu/Eau 200 dégâts, sans stuffs précalculés comme départs (ils n'aidaient plus).
Ce qui a compté : échanges par paires incluant toujours les meilleurs objets à PA/PM (le palier 12 PA demande
deux changements), essai forcé 12 PA / 6 PM puis retour à la demande, perturbations de 3 à 9 objets avec une
phase à pénalités adoucies (R._soft, interne au JS), totaux incrémentaux par emplacement (addItem) et copies à
forme fixe (cloner) : ~35 % plus rapide. Le « calcul exact » reste exact pour la survie (Dinkelbach) mais linéarise
les dégâts. Survie max (exact / navigateur) : Iop 155 8 196 / 8 180, Crâ 200 17 789 / 17 029 ; Crâ 200 équilibré exact en ~120 s (avant la correction
de la survie, l'exact trouvait 7 953 et 17 669 : il était battu par le navigateur sur Iop).
Reste : exo Invocation, jets forgemagés éditables (overmax).
- Un exo par objet au maximum : PA, PM, PO ou Invocation (vérifier les règles 3.8 avant de coder :
  conditions des objets « PA < 12 », etc.). Option dans la demande : nombre d'exos autorisés et types.
- Jets forgemagés éditables à la main (overmax raisonnable, plafonds par stat à documenter).
- L'optimiseur (JS et exact) choisit où mettre les exos.

### T5. Partager un stuff par lien
- Encoder demande + stuff (+ parchemins, exos, jets) dans l'adresse (`#s=` en base64url compact).
- Ouvrir le lien recharge exactement le stuff. Bouton « Copier le lien ».

### T6. Version téléphone en ligne (GitHub Pages)
- Workflow `.github/workflows/pages.yml` déjà présent : publie web/ à chaque push sur main.
  Dans Settings > Pages du dépôt, choisir « GitHub Actions » comme source (à faire une fois).
- Sur Pages, pas de serveur : le bouton « Calcul exact » est caché, l'optimiseur rapide reste.
- web/app.js contient encore le code « Demander le calcul exact à Claude » (base de données de
  l'artefact claude.ai). Il ne s'active que dans claude.ai ; le garder ou le retirer proprement.

### T7. Sauvegarde sur le PC
- Avec le serveur local : enregistrer les stuffs dans `data/stuffs.json` (GET/POST /api/stuffs),
  sinon localStorage comme aujourd'hui. Export/import de tous les stuffs en un fichier.

## 6. Règles de travail

- Après chaque changement de formule : le test de parité JS/Python doit passer
  (`node tests/parity.js` à écrire en T2 : comparer core.js et reqsolve.py sur les 144 presets et sur
  des stuffs aléatoires).
- Garder le site utilisable sur un iPhone (largeur 390 px) et sur PC. Tester les deux.
- Garder les textes du site en français, sans jargon.
- Ne pas casser `python server.py`, `lancer.bat` ni le lanceur du bureau (tools/app/).
- L'utilisateur a autorisé à pousser directement sur main (l'appli du bureau se met à jour depuis main) :
  après les vérifications (parité, 390 px, PC), pousser sur la branche de travail puis sur main.
- Fichiers en UTF-8 (Windows : toujours `encoding='utf-8'` en Python).
- Icônes et données : propriété d'Ankama, projet de fan non commercial ; le dire dans le README.
