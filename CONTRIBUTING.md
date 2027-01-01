# Contribuer

Merci de votre aide. Un bug se signale dans les [tickets](https://github.com/N7T0-OF/noxara-texture-studio/issues) avec le navigateur, la version de Minecraft et les étapes pour le reproduire.

## Proposer une modification

1. Créez une branche depuis `main`.
2. `npm install`, puis `npm run dev`.
3. Ajoutez un test pour ce que vous changez : `tests/unit` pour le moteur, `tests/e2e` pour l'interface.
4. Lancez `npm test`, `npm run build` et `npm run test:e2e`.
5. Ajoutez une ligne sous « À venir » dans `CHANGELOG.md`, puis ouvrez une pull request.

## Règles

- **Aucun fichier de Mojang dans le dépôt**, même dans les tests ou les captures. `tests/fixture.ts` fabrique un faux client avec des textures inventées.
- **Rien ne quitte l'appareil.** Pas de statistiques, pas de service tiers. Les seules requêtes externes vont aux serveurs officiels de Mojang.
- `src/core` reste sans React ni DOM, pour être testable dans Node.
- Les pixels vivent dans des tampons RGBA, jamais dans un `<canvas>` : un canvas prémultiplie l'alpha et abîme les couleurs des pixels transparents.
- L'interface est en français, avec des phrases courtes.

## Publier une version

1. Changez `version` dans `package.json` et renommez « À venir » dans `CHANGELOG.md`.
2. `git tag v1.2.3 && git push --tags`. GitHub Actions crée la release avec le site compilé.

Chaque envoi sur `main` met à jour le site une fois tous les tests passés.
