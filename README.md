## Stratégie du bot (`strategy.js`)

### Principe : stratégie « zéro défaite »

D'après les règles du challenge, ni le bot ni le boss ne peuvent rejouer leur dernier signe effectivement joué. Après chaque manche résolue, le dernier coup du boss est connu : pour la manche suivante, il n'a donc plus que **2 choix possibles** au lieu de 3.

La stratégie consiste à jouer systématiquement le signe qui **perd contre le dernier signe du boss** (`COUNTER_LAST_BOSS`) :

| Dernier signe du boss | Coups possibles du boss | Coup joué par le bot | Résultats possibles |
| --- | --- | --- | --- |
| `rock` (pierre) | `paper` ou `scissors` | `scissors` (ciseaux) | `+1` vs `paper`, `0` vs `scissors` |
| `paper` (feuille) | `scissors` ou `rock` | `rock` (pierre) | `+1` vs `scissors`, `0` vs `rock` |
| `scissors` (ciseaux) | `rock` ou `paper` | `paper` (feuille) | `+1` vs `rock`, `0` vs `paper` |

### Justification mathématique

En prenant l'exemple où le boss vient de jouer `rock` (il jouera donc soit `paper`, soit `scissors` avec une probabilité égale dans le cas aléatoire 50/50) :

| Coup du bot | vs `paper` | vs `scissors` | Espérance (boss 50/50) | Risque de défaite |
| --- | --- | --- | --- | --- |
| **`scissors`** (choisi) | **+1** | **0** | **`+0,50`** | **0 %** |
| `rock` | -1 | +1 | `0,00` | 50 % |
| `paper` | 0 | -1 | `-0,50` | 50 % |

Cette stratégie apporte trois avantages :
- **Aucune défaite possible** une fois lancée (victoire `+1` ou égalité `0`).
- **Espérance positive (`+0,50` point/manche)** face à un boss aléatoire, et **`+1` point/manche** face à un boss suivant un cycle `rock → paper → scissors`.
- **Non-répétition naturellement respectée** en régime permanent : comme le boss change obligatoirement de signe à chaque manche, `COUNTER_LAST_BOSS[bossSign]` change aussi automatiquement d'une manche à l'autre.

### Informations exploitées

Comme les données historiques ne sont pas transmises automatiquement à `chooseSign(lastSign)`, `strategy.js` conserve la compatibilité avec `bot.js` (`module.exports = { SIGNS, chooseSign }`) tout en interrogeant l'API en arrière-plan :

- **`lastSign`** (fourni par `bot.js`) : utilisé en repli pour ne pas répéter son dernier signe tant qu'aucun coup du boss n'est connu (ex. première manche).
- **`GET /matches`** (interrogé toutes les `1 500 ms` via `fetch`) : authentifié avec `CHIFOUMI_TOKEN` lu depuis l'environnement ou le fichier `.env` local (jamais versionné). Le bot essaie les formats d'en-tête `Authorization: Bearer <token>`, `Authorization: <token>`, puis sans en-tête.
- **Identification de la manche la plus récente** : normalisation des signes (`normalizeSign`), recherche du champ du boss (`readBossSignFromMatch`) et tri des matchs selon le numéro de manche, la date ou l'identifiant (`getMatchOrderValue`, `extractLatestBossInfo`).
- **Cache synchrone (`cachedLastBossSign`)** : permet à `chooseSign` de rester synchrone sans modifier la boucle de jeu de `bot.js`. Le timer utilise `.unref()` pour ne pas bloquer la fermeture de Node.js lors des tests unitaires.

### Tests réalisés

#### 1. Tests unitaires locaux

Le second paramètre optionnel `lastBossSign` permet de vérifier le comportement de `chooseSign(lastSign, lastBossSign)` sur les cas principaux :

```bash
node -e "
const { chooseSign } = require('./strategy');
console.log('boss=rock     ->', chooseSign(null, 'rock'));     // attendu : scissors
console.log('boss=paper    ->', chooseSign('scissors', 'paper')); // attendu : rock
console.log('boss=scissors ->', chooseSign('rock', 'scissors'));  // attendu : paper
console.log('boss inconnu  ->', chooseSign('rock'));              // attendu : paper (≠ lastSign)
"