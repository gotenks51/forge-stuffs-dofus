# Dofus Stuff : optimiseur de stuffs

Un optimiseur de stuffs pour Dofus 3.8, dans l'esprit de DofusBook. Tu remplis une demande
(classe, niveau, éléments, dommages de poussée, PvP ou PvM, objectif), et la forge cherche la
meilleure panoplie parmi les 3 815 équipements du jeu.

- **Sur ton PC** : le site complet et le **calcul exact** (l'optimum garanti selon le modèle).
- **Sur ton téléphone** : la version en ligne avec l'optimiseur rapide (environ 99 % de l'optimum).

## Lancer sur Windows (appli sur le bureau, conseillé)

1. Ouvre **PowerShell** : touche Windows, tape `powershell`, Entrée.
2. Colle cette ligne puis appuie sur Entrée (une seule fois) :

   ```
   irm https://raw.githubusercontent.com/gotenks51/forge-stuffs-dofus/main/tools/app/installer.ps1 | iex
   ```

   L'icône **Dofus Stuff** apparaît sur le bureau et le site s'ouvre. Rien à télécharger à la main :
   Windows ne bloque pas cette installation (contrairement aux fichiers .bat d'un ZIP).
3. Ensuite, double-clique sur **Dofus Stuff** : il télécharge tout seul la dernière version du site
   (branche main), installe Python et OR-Tools la première fois si besoin, puis ouvre http://localhost:8000
4. Pour arrêter : ferme la fenêtre « Dofus Stuff » réduite dans la barre des tâches.

Le lanceur et la version installée sont dans `%LOCALAPPDATA%\DofusStuff` ; les stuffs enregistrés sur le PC
y sont gardés lors des mises à jour.

## Lancer sans installer

1. Installe Python 3.11 ou plus récent : https://www.python.org/downloads/
   À l'installation, coche bien **« Add python.exe to PATH »**.
2. Télécharge et décompresse le projet (ou `git clone https://github.com/gotenks51/forge-stuffs-dofus`).
3. Double-clique sur **`lancer.bat`**. La première fois, il installe OR-Tools (le solveur),
   puis le site s'ouvre tout seul sur http://localhost:8000
4. Pour arrêter : ferme la fenêtre noire (ou Ctrl+C).

Si Windows bloque `lancer.bat` (« fichier dangereux ») : clic droit > Propriétés > cocher
**Débloquer** > OK. Ou ouvre un terminal dans le dossier et tape `python server.py`.

Si la fenêtre affiche `WinError 4551 : Une stratégie de contrôle d'application a bloqué ce fichier`,
c'est le **Contrôle intelligent des applications** de Windows 11 qui bloque OR-Tools. Le site démarre
quand même, sans le bouton « Calcul exact » (l'optimiseur rapide reste). Désactiver ce contrôle
(Sécurité Windows > Contrôle des applications et du navigateur) débloque le calcul exact, mais
Windows ne permet pas de le réactiver ensuite sans réinstaller le système : à toi de voir.

À la main, la même chose :

```
pip install -r requirements.txt
python server.py
```

## La version téléphone

Le site est publié automatiquement sur GitHub Pages à chaque mise à jour du dépôt :
https://gotenks51.github.io/forge-stuffs-dofus/

À faire une seule fois : dans le dépôt, **Settings > Pages**, puis « Source » : **GitHub Actions**.

## Continuer avec Claude Code

Ouvre le dossier du projet dans Claude Code. Le fichier `CLAUDE.md` contient tout le contexte :
ce qui existe, le modèle de calcul, les règles du jeu appliquées et la liste des améliorations à
faire (mise à jour à chaque patch, tout voir et tout exact, parchemins, sorts de chaque classe et
estimation des dégâts, forgemagie et exos, partage par lien).

Pour commencer, tu peux simplement écrire : « Lis CLAUDE.md et fais la tâche T1. »

## Mettre à jour après un patch de Dofus

```
python tools/update.py
```

Le script télécharge les objets et panoplies (API dofusdude), les classes, les sorts, les icônes et les
portraits (fichiers du jeu exportés par dofusdude sur GitHub), reconstruit `web/db.json`,
`web/spells.json` et les planches d'icônes, puis affiche les objets ajoutés, retirés et modifiés.
Il faut Pillow (`pip install pillow`). `--hors-ligne` reconstruit sans rien retélécharger.

## Sources et droits

- Objets et panoplies : API dofusdude (https://api.dofusdu.de).
- Personnages entiers : rendus par le serveur d'images d'Ankama (static.ankama.com).
- Classes, sorts, icônes de sorts, portraits : fichiers de Dofus 3 exportés par dofusdude
  (https://github.com/dofusdude/dofus3-main). DofusDB n'est pas utilisé.
- Icônes : jeu Dofus. Toutes les données et images de Dofus appartiennent à Ankama.
  Projet de fan, non commercial et non affilié à Ankama.
