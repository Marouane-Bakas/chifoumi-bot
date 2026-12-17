'use strict';

const path = require('node:path');
const {setTimeout: sleep} = require('node:timers/promises');

// Charge les variables d'environnement depuis le fichier .env situé à côté du script.
require('dotenv').config({path: path.join(__dirname, '.env'), quiet: true});

const {getCurrentRound, submitSign} = require('./api');
const {chooseSign} = require('./strategy');

const API_URL = 'https://chifoumi.formatrice-ia.fr';

async function run() {
    // Le token identifie le joueur auprès de l'API.
    const token = (process.env.CHIFOUMI_TOKEN || '').trim();

    if (!token) {
        throw new Error('CHIFOUMI_TOKEN est obligatoire (fichier .env ou variable d’environnement).');
    }

    // Dernière manche et dernier signe acceptés par le serveur.
    // Ces variables sont réinitialisées à chaque lancement.
    let lastRoundId = null;
    let lastSign = null;

    console.log(`Serveur : ${API_URL}`);

    while (true) {
        try {
            const round = await getCurrentRound(API_URL, token);

            // Ne joue que pendant une manche ouverte et non encore jouée localement.
            if (round.phase === 'open' && round.round_id !== lastRoundId) {
                // La stratégie reçoit le dernier signe mémorisé.
                const sign = chooseSign(lastSign);

                await submitSign(API_URL, token, sign);

                // Met à jour la mémoire uniquement après une soumission réussie.
                lastRoundId = round.round_id;
                lastSign = sign;

                console.log(`[manche ${lastRoundId}] signe joué : ${sign}`);
            }
        } catch (error) {
            console.error('[erreur]', error.message);

            // Arrête le bot si le serveur refuse l'authentification ou l'accès.
            if (error.status === 401 || error.status === 403) {
                process.exitCode = 1;
                return;
            }
        }

        // Espace les appels au serveur de deux secondes.
        await sleep(2000);
    }
}

// Traite les erreurs non interceptées dans la boucle et signale un échec au système.
run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
