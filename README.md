# Sunu Flix 2.0

Application Node.js / Express / Socket.IO avec salons privés, invitation par lien/code, chat et partage d'écran WebRTC.

## Structure

Tous les fichiers sont à la racine : `server.js`, `package.json`, `index.html`, `style.css`, `app.js`.

## Lancer en local

```bash
npm install
npm start
```

Ouvrir http://localhost:3000. Le partage d'écran exige un contexte sécurisé : localhost en local ou HTTPS en production.

## Déployer sur Render

Créer un Web Service relié au dépôt GitHub :
- Build Command : `npm install`
- Start Command : `npm start`
- Runtime : Node

Render fournit automatiquement `PORT`.

## Réseau / TURN

Le projet configure des serveurs STUN publics. Certains réseaux, pare-feu ou opérateurs empêchent les connexions WebRTC directes. Pour une meilleure compatibilité, configure un service TURN fiable et ajoute dans Render :
- `TURN_URL` : URL(s) TURN séparées par des virgules
- `TURN_USERNAME` : identifiant TURN
- `TURN_CREDENTIAL` : secret TURN

Ne publie jamais les identifiants TURN dans le code client ou dans un dépôt public.

## Limites importantes

- Le partage d'écran nécessite HTTPS (ou localhost) et l'autorisation du navigateur.
- Le son dépend du navigateur et de la source choisie. Chrome permet généralement de partager le son d'un onglet en cochant l'option correspondante.
- Les salons sont stockés en mémoire : ils disparaissent si le serveur redémarre. Cette version vise un serveur Render unique, pas plusieurs instances.
- Le partage WebRTC est en maillage : chaque participant envoie son flux directement aux autres. Pour de grands salons, il faudra un serveur média SFU.
