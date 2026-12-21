# claude-mods

Mods pour Claude Code, par kalann-tech.

## conso — bandeau de consommation

Un bandeau au-dessus de la zone de saisie, dans tous les projets, qui montre où en est le
contexte de la session : tokens utilisés sur la fenêtre, jauge avec le repère de compaction
automatique, coût estimé de la session. Deux boutons agissent directement : **Compacter** et
**Effacer**. Le **Détail** ouvre trois onglets (composition du contexte, ce qui pèse le plus dans
les messages, sous-agents), et **Rapport d'optimisation** demande à Claude un rapport chiffré
avec des conseils pour consommer moins. Le bandeau se met à jour à chaque fin de tour.

## Installation

À l'invite d'une session Claude Code dans un terminal :

```
/plugin install conso --marketplace kalann-tech/claude-mods
```

Répondez `y` pour ajouter le catalogue, puis choisissez la portée (`user` pour tous vos projets).

Depuis un shell :

```
claude plugin install conso --marketplace kalann-tech/claude-mods
```

Dans l'application de bureau, où `/plugin` ne fonctionne pas : cliquez sur + à côté de la zone
de saisie, puis Plugins, Add marketplace avec `kalann-tech/claude-mods`, puis Add plugin.

## Licence

MIT — voir [LICENSE](LICENSE).
