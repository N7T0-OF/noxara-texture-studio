# Audit de la version 2.0

État au 1er janvier 2027. « Testée » veut dire couverte par un test automatique qui vérifie le résultat, pixels ou fichiers compris.

## Point de départ

La version 1.0 peignait correctement en 2D et en 3D, mais quatre points gênaient le travail réel : on perdait du temps à changer de bloc, un calque ne quittait pas sa texture, les modèles ne se modifiaient pas, et l'herbe changeait de couleur selon la face.

## État des fonctions

| Fonction | État |
| --- | --- |
| Navigation, recherche rapide, favoris, récents, grille | Terminée et testée |
| Calques vers un autre bloc ou plusieurs, copie de faces | Terminée et testée |
| Variantes aléatoires | Terminée et testée, vérifiée dans Minecraft 26.3 |
| Couleurs exactes sur l'herbe | Terminée et testée, vérifiée dans Minecraft 26.3 |
| Éditeur de modèles JSON et d'UV | Terminée et testée, dimensions vérifiées dans Minecraft 26.3 |
| Frise d'animation, import d'images | Terminée et testée |
| Atelier : palette, couleur, motif | Terminée et testée |
| Atelier : contour, raccord, grain | Terminée, calculs testés, fenêtre vérifiée à l'œil |
| Comparaison détaillée | Terminée et testée |
| Scène de test et lumières | Terminée et testée ; lumières approximatives |
| Versions par texture, sauvegardes, stockage | Terminée et testée |
| Analyse et migration entre versions | Terminée et testée, essayée sur les vraies 1.20.1 et 1.21.1 |
| Fusion de packs | Terminée et testée |
| Export complet, modifications ou sélection | Terminée et testée |
| Installation directe | Terminée, testée dans un dossier simulé, non testée sur un vrai dossier de jeu |
| Gestes, stylet seul, pression, rejet de la paume | Terminée mais non testée sur matériel réel |
| Espaces de travail, raccourcis | Terminée et testée |
| Entités | Partielle : une centaine de textures en 3D, les autres à plat |
| Modèles d'armure portée | Non implémentée : ces textures s'éditent à plat |
| Éclairage réel du jeu, transparence triée entre blocs | Non implémentée |
| Comparaison de trois packs ou plus | Non implémentée |

## Anomalies corrigées

- Herbe : la teinte du biome s'appliquait au dessus mais pas aux côtés.
- Plantage en revenant à la galerie pendant un chargement.
- Glisser perdu dans Safari quand le geste finissait avant le rafraîchissement de l'écran (calques et images d'animation).
- Faces superposées : le pinceau pouvait peindre celle du dessous.

## Vérification dans Minecraft

Un pack fait avec l'interface à partir du client officiel 26.3 a été chargé dans ce même jeu par un test automatique Fabric. Le jeu l'a déclaré compatible. Les captures montrent la terre peinte, l'herbe de même couleur dessus et sur les côtés, la variante de pierre alternée dans un mur et la dalle agrandie. Les captures ne sont pas publiées, car elles montrent des textures de Mojang.

## Limites

- Aucun essai sur un iPad réel, un Apple Pencil ou un Mac.
- Chrome et Edge interdisent `%APPDATA%\.minecraft` sous Windows.
- Firefox et Safari n'ont pas l'installation directe.
