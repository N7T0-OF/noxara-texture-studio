# Format `.nxts`

Un projet `.nxts` est une archive ZIP ordinaire.

| Chemin | Contenu |
| --- | --- |
| `nxts.json` | Projet, textures éditées, ordre et réglages des calques |
| `layers/<id>.png` | Pixels d'un calque ou d'un masque, sans perte |
| `files/assets/…` | Fichiers importés ou créés (modèles, textures) |
| `icon.png` | Icône du pack, facultative |

```json
{
  "format": 1,
  "app": "Noxara Texture Studio",
  "project": { "name": "Mon pack", "version": "1.21.1", "format": { "major": 34, "minor": 0 } },
  "docs": [{
    "path": "assets/minecraft/textures/block/dirt.png",
    "w": 16, "h": 16,
    "layers": [{ "id": "…", "name": "Calque 1", "type": "raster", "opacity": 1, "blend": "normal", "buf": "<id du PNG>" }]
  }],
  "own": []
}
```

- Les calques sont rangés du bas vers le haut. `parent` contient l'identifiant du groupe.
- Le blanc d'un masque montre, le noir cache.
- `own` liste les fichiers créés par l'application, par exemple un modèle aux faces indépendantes.
- `format` augmente seulement si un ancien lecteur ne peut plus ouvrir le fichier.

Le calque « Texture originale » est une copie de la texture de départ. Un `.nxts` peut donc contenir des textures de Mojang ou d'un autre auteur : gardez-le pour vous, et partagez plutôt le pack exporté.
