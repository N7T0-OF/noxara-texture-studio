# Noxara Texture Studio

Un studio de peinture pour les resource packs de **Minecraft Java Edition**, directement dans le navigateur. Ouvrez un bloc, dessinez sur son cube ou à plat, organisez vos calques, puis exportez un pack prêt à installer.

**[Ouvrir l'application](https://n7t0-of.github.io/noxara-texture-studio/)** · gratuit, sans compte, rien n'est envoyé sur un serveur

![L'éditeur, avec la vue 2D et le bloc en 3D côte à côte](docs/capture.png)

<sub>Les textures de cette capture sont inventées pour les tests : ce dépôt ne contient aucune ressource de Mojang.</sub>

## Ce que fait l'application

- **Peinture en 3D** sur les blocs, les objets et les entités courantes (une centaine de textures). Un trait passe d'une face à l'autre sans coupure.
- **Éditeur 2D** relié aux mêmes pixels : ce que vous peignez d'un côté apparaît de l'autre.
- **Calques** par texture : groupes, masques, écrêtage, 18 modes de fusion, opacité, verrou alpha, glisser-déposer.
- **Outils** : pinceaux réglables et importables, estompe, gomme, sélection (rectangle, lasso, baguette), pot, dégradé, pipette, déplacement, transformation, symétrie.
- **Ajustements** en direct sur un calque ou une sélection : flou, teinte, saturation, luminosité, contraste.
- **Couleurs** : disque, carré, harmonies, valeurs et palettes, dont les couleurs de la texture ouverte.
- **Interface flottante** : panneaux vitrés à déplacer par leur en-tête, tailles et opacité sous le pouce.
- **Résolutions** de 16 à 1024, 28 × 28, ou personnalisées. Chaque calque est redimensionné séparément.
- **Animations** : frise à réordonner, durée par image, import d'images, interpolation, lecture en direct, fichier `.mcmeta`.
- **Modèles JSON et UV** : créer, déplacer, tourner et texturer les éléments d'un modèle.
- **Couleurs exactes** sur l'herbe et les feuilles, que le jeu recolore selon le biome.
- **Scène de test** : mur, sol, construction, blocs reliés, quatre lumières.
- **Atelier** : réduction de palette, remplacement de couleur, contour, raccord des bords, motifs.
- **Plusieurs blocs à la fois** : copier un calque ailleurs, l'appliquer à une sélection, coller une face sur une autre.
- **Versions et sauvegardes** : historique par texture, sauvegardes complètes, analyse avant un changement de version de Minecraft.
- **Import** d'un pack `.zip`, d'un dossier ou d'images. En cas de doublon, rien n'est écrasé sans votre choix : remplacer, ignorer, dupliquer, comparer, fusionner ou ajouter en calque.
- **Export** d'un `.zip` vérifié (chemins, dimensions, modèles, métadonnées), avec vos seules modifications, une sélection ou le pack importé complet. Installation directe dans un dossier avec Chrome et Edge.
- **Sauvegarde automatique** dans le navigateur, et fichier de projet `.nxts` pour transporter vos calques.
- **Tactile et stylet** : pression, rejet de la paume, pincer pour zoomer, toucher à deux doigts pour annuler, mode stylet seul.
- **Application installable** sur ordinateur, iPad, iPhone et Android, avec son icône et sa fenêtre. Elle s'ouvre sans connexion et propose ses mises à jour.

## Installer l'application

Cliquez sur **Installer Noxara Texture Studio** dans la galerie. Sur iPad et iPhone : Safari, Partager, **Sur l'écran d'accueil**. Les détails, appareil par appareil, sont dans [Installer l'application](docs/installer.md).

## Les textures d'origine

Le dépôt et le site ne contiennent **aucun fichier de Minecraft**. Quand vous choisissez une version, votre navigateur télécharge le client officiel depuis les serveurs de Mojang, en extrait les textures et modèles, puis les garde sur votre appareil. Vous pouvez aussi fournir votre propre `.jar`, un `.zip` ou un dossier.

À l'export, les textures Vanilla que vous n'avez pas modifiées ne sont jamais incluses.

## Installer un pack

1. Ouvrez **Actions** (la clé, en haut à gauche), **Exporter le pack**, puis **Exporter le pack .zip**.
2. Dans Minecraft : Options, Packs de ressources, **Ouvrir le dossier des packs**.
3. Déposez-y le `.zip` et activez-le.

Le [guide d'utilisation](docs/guide.md) détaille le reste.

## Compatibilité

| Navigateur | Vérification |
| --- | --- |
| Chrome, Edge, Firefox | Tests automatiques complets à chaque modification |
| Safari (moteur WebKit) | Tests automatiques sur WebKit, pas sur un Mac réel |
| iPad, téléphone | Tests automatiques en émulation (taille d'écran, doigts, stylet simulé) |
| Installation dans Chrome et Edge | Vraie installation sous Windows à chaque modification (fenêtre, icône, raccourci) |

Le comportement sur un iPad réel avec Apple Pencil n'a pas encore été vérifié. L'installation sur iPad, iPhone, Android et Mac non plus. Un retour dans les [tickets](https://github.com/N7T0-OF/noxara-texture-studio/issues) est bienvenu.

Le format du pack est lu dans chaque version de Minecraft, récente comme ancienne (testé de 1.20.1 à 26.4.1).

## Limites connues

- Sous Windows, Chrome et Edge interdisent l'écriture dans `%APPDATA%\.minecraft`. L'installation directe marche seulement pour un dossier de jeu placé ailleurs ; sinon, prenez le `.zip`.
- La scène de test relie les blocs entre eux, mais ne calcule pas l'éclairage du jeu : les lumières sont une approximation.
- Les entités sans modèle intégré (dragon, chevaux, etc.) s'éditent à plat. Le jeu dessine leurs formes en code, il n'y a pas de fichier à lire.
- Les noms français sont composés par l'application et peuvent différer des noms officiels. La recherche accepte aussi l'anglais et les identifiants.
- L'interface est en français seulement.
- Sur iPad, iPhone et Safari, l'application installée ne voit pas les projets faits dans Safari : passez par un fichier `.nxts`.
- Effacer les données du navigateur efface les projets. Exportez un `.nxts` pour garder une copie.

## Développement

Il faut [Node.js](https://nodejs.org) 22 ou plus récent.

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # tests du moteur
npm run build        # vérifie les types et construit dans dist/
npx playwright install
npm run test:e2e     # tests dans les navigateurs, sur dist/
npm run check:vanilla -- 1.21.1   # contrôle le moteur sur un vrai client, téléchargé chez Mojang
```

- [Guide d'utilisation](docs/guide.md)
- [Audit de la version 2](docs/audit-2.0.md)
- [Architecture](docs/architecture.md)
- [Format de projet `.nxts`](docs/format-nxts.md)
- [Contribuer](CONTRIBUTING.md)
- [Journal des versions](CHANGELOG.md)

## Licence

Code sous [licence MIT](LICENSE). Police [Inter](https://rsms.me/inter/) (OFL), icônes [Lucide](https://lucide.dev) (ISC).

Projet non officiel, ni approuvé par Mojang ou Microsoft, ni associé à eux. Minecraft est une marque de Mojang Synergies AB. Vos packs doivent respecter les [règles d'utilisation de Minecraft](https://www.minecraft.net/usage-guidelines).
