# Architecture

Une application statique : TypeScript, React, Three.js et Vite. Aucun serveur, tout se passe dans l'onglet.

| Dossier | Rôle |
| --- | --- |
| `src/core` | Moteur sans DOM : PNG, calques, pinceaux, modèles Minecraft, ZIP, bibliothèque, validation |
| `src/state` | `engine` (textures vivantes), `tools` (outils), `db` (IndexedDB), `io` (import, export), `store` (réglages) |
| `src/ui` | Composants React et les deux vues |
| `src/worker` | Téléchargement et lecture d'un client Minecraft hors du fil principal |
| `tests` | `unit` (Vitest, Node) et `e2e` (Playwright, vrais navigateurs) |

## Les pixels

Une texture est un tampon RGBA sans prémultiplication (`Buf`). Le PNG est lu et écrit par `core/png.ts`, sans passer par un canvas, pour qu'une texture non modifiée ressorte à l'identique. Chaque texture éditée garde ses calques ; le résultat est recomposé seulement dans le rectangle touché.

React ne voit jamais les pixels. `engine.onPixels` prévient les vues, qui redessinent à la prochaine image. Le store ne contient que des réglages et des compteurs de révision.

## Peindre en 3D

Un modèle devient une liste de `Quad` : une origine, deux arêtes 3D et un rectangle UV. Un quad relie donc chaque point de l'espace à un texel, dans les deux sens.

1. Un rayon part du pointeur et trouve le quad visible, en traversant les pixels transparents.
2. Le pinceau est une sphère centrée sur ce point. Les quads voisins qu'elle touche sont dépliés autour de leur arête commune : l'empreinte garde sa forme au passage d'un coin.
3. Le trait garde un masque de couverture par texture et l'applique à une copie d'avant le trait. Repasser au même endroit ne fonce donc pas la couleur.

L'estompe suit le même chemin, mais chaque empreinte dépose la couleur portée puis en ramasse une nouvelle (`Stroke.endDab`), en alpha prémultiplié pour ne pas noircir les bords transparents.

Un trait sur plusieurs textures est une seule étape d'historique.

## Minecraft

- Les versions viennent du manifeste `piston-meta.mojang.com`, le client de `piston-data.mojang.com`. Les deux autorisent les requêtes d'autres sites. L'empreinte SHA-1 est vérifiée.
- Le format du pack est lu dans `version.json`. À partir du format 65, l'export écrit `min_format` et `max_format`.
- `resources.download.minecraft.net` n'autorise pas les autres sites : le fichier de langue français est inaccessible, d'où les noms composés dans `core/frnames.ts`.
- Les entités et les coffres sont dessinés en code dans le jeu. `core/entity.ts` décrit la géométrie des plus courants.

## Sauvegarde

IndexedDB, base `noxara-texture-studio`. Chaque calque est un enregistrement recadré sur son contenu ; seuls les calques modifiés sont réécrits, 450 ms après le dernier geste et à la fermeture de la page.

Les dossiers sont lus par un sélecteur de dossier ou un glisser-déposer, qui marchent dans tous les navigateurs. L'API File System Access n'est pas utilisée : elle manque dans Firefox et Safari.
