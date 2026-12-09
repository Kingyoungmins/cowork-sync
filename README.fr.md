[English](README.md) | [한국어](README.ko.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | **Français** | [Español](README.es.md) | [Deutsch](README.de.md)

# commonhold

> Anciennement cowork-sync ; la commande est désormais `/commonhold:cowork`. Pour garder vos réglages, suivez cet ordre :
> 1. Dans chaque clone où la synchronisation tourne, arrêtez-la avec l'ancienne commande : `/cowork-sync:cowork stop`.
> 2. Installez commonhold comme indiqué ci-dessous, puis désactivez l'ancien plugin : `claude plugin disable cowork-sync@cowork-sync`.
> 3. Ouvrez une session Claude Code. À son démarrage, commonhold copie `user.json` et `repos.json` de l'ancien dossier de données (`plugins/data/cowork-sync-cowork-sync`) dans le sien. Il ne copie qu'un fichier que son dossier n'a pas encore, et ne modifie ni ne supprime jamais l'ancien dossier.
> 4. Supprimez l'ancien plugin : `claude plugin uninstall cowork-sync@cowork-sync --keep-data`. Sans `--keep-data`, Claude Code supprime l'ancien dossier de données ; si cela arrive avant l'étape 3, ces réglages sont perdus.
> 5. Relancez la synchronisation : `/commonhold:cowork start`.

Site web (en anglais) : [kingyoungmins.github.io/commonhold](https://kingyoungmins.github.io/commonhold/)

commonhold est un plugin Claude Code qui synchronise en temps réel l'arbre de
travail d'une branche git entre plusieurs clones. Chaque coéquipier travaille
sur son propre PC, dans son propre clone, avec sa propre session Claude Code.
Quand quelqu'un enregistre un fichier, la modification arrive dans l'arbre de
travail de tous les autres. Le seul moyen de transport est le dépôt git distant
du projet lui-même. Il n'y a aucun serveur.

commonhold est un projet personnel à source disponible (source-available). Il
n'est ni affilié à une entreprise ou à un employeur, ni parrainé ou approuvé
par l'un d'eux. Il est distribué sous la licence FSL-1.1-ALv2 (voir
[LICENSE.md](LICENSE.md)), et les contributions nécessitent le CLA décrit dans
[CONTRIBUTING.md](CONTRIBUTING.md).

## État : v0.2.0-preview

Ceci est une préversion précoce, pas un produit fini. Ce qui fonctionne
aujourd'hui : le moteur de synchronisation. Un processus d'arrière-plan (le
démon, ou daemon) par clone récupère les modifications enregistrées, les publie
sur le dépôt distant et écrit les modifications de vos coéquipiers dans votre
arbre de travail. Il a été testé sur un vrai dépôt GitHub avec deux clones :
des modifications dans des fichiers différents, dans un même fichier à dix
lignes d'écart et sur une même ligne ont toutes abouti au même état sur les
deux clones, sur un seul historique en avance rapide (fast-forward). Le cœur de
la visionneuse en lecture seule, qui affiche l'activité de l'équipe dans un
navigateur, est également inclus. Ce qui n'y est pas encore : l'interface des
mises de côté en cas de conflit (la version écartée est conservée, mais aucune
commande ne permet de la voir ni de la restaurer), les réservations au niveau
des fonctions (claims), les hooks de session Claude Code et la coordination
entre instances de Claude (dans cette préversion, Claude ne sait rien de la
synchronisation ; ses modifications se synchronisent comme celles de n'importe
quel autre fichier enregistré), la ligne de commande complète (save, doctor,
les vérifications au démarrage comme celle du dépôt distant privé, la mise en
pause et la reprise) et la visionneuse 2 (six langues, enregistrement vidéo,
montage des temps forts). N'utilisez la préversion que sur un dépôt de test.
[docs/STATUS.md](docs/STATUS.md) indique ce qui est fait et ce qui vient
ensuite.

## Prérequis

- Claude Code 2.1.270 ou plus récent.
- Node.js 20 ou plus récent dans le `PATH` (20.6 ou plus récent pour compiler
  depuis les sources).
- git 2.43 ou plus récent. La commande `start` refuse une version de git plus
  ancienne.
- Windows, macOS ou Linux.
- Un dépôt git distant **privé** qui accepte les références personnalisées
  (`refs/cowork/*`) et applique `--force-with-lease`. GitHub fait les deux. La
  commande `start` sonde l'hébergeur et refuse celui qui ne le fait pas.
- Des identifiants fournis par un assistant d'identification git (credential
  helper). commonhold désactive les invites interactives de git : un
  identifiant manquant donne donc un refus clair au lieu d'un blocage.

## Installation

Chaque PC qui participe installe le plugin et possède son propre clone du
dépôt.

Dans une session Claude Code :

```text
/plugin marketplace add Kingyoungmins/commonhold
/plugin install commonhold@commonhold
```

Ou depuis un shell :

```sh
claude plugin marketplace add Kingyoungmins/commonhold
claude plugin install commonhold@commonhold
```

Lancez `/reload-plugins` (ou redémarrez Claude Code) pour le charger. Les mises
à jour ne sont pas automatiques pour cette marketplace. Pour mettre à jour,
lancez `/plugin marketplace update commonhold`, puis
`claude plugin update commonhold@commonhold`. Pour supprimer le plugin,
lancez `claude plugin uninstall commonhold@commonhold`.

## Utilisation

Ouvrez Claude Code dans votre clone et tapez les commandes ci-dessous. Claude
Code nomme la commande du plugin `/commonhold:cowork` ; tapez ce nom en
entier. Les mêmes verbes s'exécutent aussi dans un terminal, sous la forme
`node "<plugin folder>/dist/cli.js" <verb>` ; `/commonhold:cowork view`
affiche ce chemin.

| Commande | Ce qu'elle fait |
| :- | :- |
| `/commonhold:cowork start [--branch <b>]` | Démarre la synchronisation de ce dépôt, sur la branche courante. Le premier PC crée le tableau partagé sur le dépôt distant ; chaque PC suivant le rejoint. Le démon continue de tourner en arrière-plan. |
| `/commonhold:cowork status` | Affiche un court résumé : l'état (`ok`, `degraded`, `offline`, `frozen`, `down`, etc.), la branche et ce qui attend encore d'être publié ou appliqué. |
| `/commonhold:cowork view` | Affiche la commande qui ouvre la visionneuse en lecture seule. La visionneuse ne s'ouvre que depuis un terminal : lancez-y cette commande et elle s'ouvre dans votre navigateur. Si votre build n'a pas encore le processus de la visionneuse, la commande refuse avec `RF_VIZ_START_FAILED` (voir [CHANGELOG.md](CHANGELOG.md)). |
| `/commonhold:cowork stop` | Arrête proprement le démon. Vos fichiers restent tels quels. |
| `/commonhold:cowork help` | Liste les commandes. |

Quand une commande refuse, elle affiche la raison avec un code, ainsi qu'une
ligne `next:` qui donne la commande à lancer. Quand c'est le démon lui-même qui
refuse de démarrer, ses propres lignes suivent
`the daemon did not start; it said:`.

Ce que vérifie `start` :

- La commande doit être lancée dans le clone principal. Un worktree lié ou un
  sous-module est refusé.
- La branche est extraite (checked out), existe sur le dépôt distant et n'est
  ni en avance ni en retard sur lui. Faites d'abord un push ou un pull. Aucun
  merge ni rebase ne doit être en cours.
- L'URL de fetch du dépôt distant est identique à son URL de push, et aucune
  réécriture `insteadOf` ne s'applique.
- Un seul démon tourne par clone.
- Si vous avez des modifications non commitées au premier démarrage, la
  commande s'arrête et vous demande de choisir : les partager avec l'équipe, ou
  les garder sur ce PC.

Pendant que la synchronisation tourne :

- Enregistrez vos fichiers comme d'habitude. Vos modifications enregistrées
  sont publiées, et celles de vos coéquipiers sont écrites dans vos fichiers.
- N'exécutez pas de commandes git qui déplacent `HEAD` dans un clone
  synchronisé (commit, switch, checkout, pull, merge, rebase, stash). La
  synchronisation se fige jusqu'à ce que `HEAD` revienne là où il était.
  Arrêtez d'abord la synchronisation.
- Il n'existe pas encore d'étape `save` qui transforme le travail partagé en
  commit sur la branche. Elle arrivera avec la ligne de commande complète.
  Voyez la préversion comme un moyen d'essayer la synchronisation en direct sur
  une branche de test.

Chaque clone garde ses propres fichiers sous `.git/cowork/` : `status.json`
(l'état courant) et `log/daemon-0.jsonl` (le journal du démon).

## Fonctionnement

1. Chaque clone fait tourner un démon. Il lit vos fichiers enregistrés à travers
   son propre index git privé et ne touche jamais au vôtre.
2. L'état partagé réside dans deux références personnalisées sur votre dépôt
   distant : `refs/cowork/<branch>/board`, une chaîne de commits du tableau qui
   n'avance qu'en fast-forward et qui fait autorité, et
   `refs/cowork/<branch>/code`, un miroir du dernier arbre partagé. Les noms de
   branche sont encodés en pourcentage (percent-encoding) dans ces références.
3. Chaque push est une avance rapide protégée par un bail
   (`--force-with-lease`), si bien qu'aucun PC ne peut écraser la mise à jour
   d'un autre. Le perdant fait un fetch et réessaie. Un budget commun à toute
   l'équipe (12 pushes par minute, 6 pendant une demi-heure après tout bridage)
   maintient une charge faible sur l'hébergeur.
4. Les modifications entrantes sont fusionnées avec `git merge-tree`, à l'aide
   de bases de fusion explicites.
5. Un fichier n'est écrit que s'il contient encore les octets que le démon a lus
   en dernier : une modification que vous venez d'enregistrer n'est donc jamais
   écrasée. Un groupe de fichiers est écrit en entier ou pas du tout.
6. Quand deux personnes modifient la même ligne, une version l'emporte et
   l'autre est conservée dans votre clone comme version mise de côté (hold).
   Elle n'est jamais jetée.
7. Les réglages, les hooks et les fichiers de CI (`.claude/`,
   `.github/workflows/`, `.gitattributes` et similaires) ne se synchronisent
   jamais en direct. Si l'historique du tableau est un jour réécrit, tous les
   PC se figent jusqu'à ce qu'il soit rétabli.
8. La préversion ne fait jamais de push sur votre branche
   (`refs/heads/<branch>`). Un simple `git fetch` ne télécharge pas les
   références personnalisées : votre historique git habituel reste donc propre.

## Consignes de sécurité

- commonhold écrit dans votre arbre de travail, tout comme les modifications
  de vos coéquipiers. Essayez-le d'abord sur un dépôt de test, et sauvegardez
  tout ce qui compte pour vous.
- N'utilisez qu'un dépôt distant **privé**. Tout ce que vous enregistrez dans
  un clone synchronisé est poussé vers `refs/cowork/*`, et quiconque peut lire
  le dépôt peut le récupérer. La préversion ne vérifie pas encore que le dépôt
  distant est privé.
- Les nouveaux fichiers dont le nom ressemble à celui d'un secret (`.env`,
  `*.pem`, `*.key`, `id_rsa*`, `*credentials*` et d'autres) ne sont pas
  partagés. Le contenu des fichiers n'est pas encore analysé à la recherche de
  secrets : ne mettez donc pas de secrets dans des fichiers synchronisés.
- Les fichiers de plus de 1 Mio ne sont pas partagés lorsqu'ils sont nouveaux,
  et les fichiers de 50 Mio ou plus ne se synchronisent jamais en direct.
- Arrêter la synchronisation ou désinstaller le plugin laisse les références
  personnalisées sur le dépôt distant. Une fois que tous les PC se sont
  arrêtés, vous pouvez les supprimer à la main, par exemple
  `git push origin --delete refs/cowork/main/board refs/cowork/main/code`.

## Licence

commonhold est publié sous la Functional Source License 1.1, avec l'Apache
License 2.0 comme licence future (FSL-1.1-ALv2, [LICENSE.md](LICENSE.md)). En
bref : vous pouvez l'utiliser, le copier, le modifier et le partager à toutes
fins, sauf pour un usage concurrent, c'est-à-dire le proposer à d'autres, ou
proposer quelque chose qui fait pour l'essentiel la même chose, en tant que
produit ou service commercial. L'usage interne, l'enseignement, la recherche et
les services professionnels fournis à un titulaire de licence sont autorisés.
Chaque version devient disponible sous l'Apache License 2.0 deux ans après sa
publication.

Les contributions nécessitent l'accord de licence de contributeur figurant dans
[CLA.md](CLA.md). Consultez [CONTRIBUTING.md](CONTRIBUTING.md) pour savoir
comment le signer et comment travailler sur le code.

## Contact

Questions : minzbusiness0204@gmail.com. Merci de signaler les problèmes de
sécurité via le signalement privé de vulnérabilités du dépôt, et non par
e-mail. Voir [SECURITY.md](SECURITY.md).
