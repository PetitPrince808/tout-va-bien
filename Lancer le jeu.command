#!/bin/bash
# Double-clique sur ce fichier pour lancer « Tout va bien ! »
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node)"
[ -z "$NODE" ] && NODE="$(ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | sort -V | tail -1)"
for f in /opt/homebrew/bin/node /usr/local/bin/node; do [ -z "$NODE" ] && [ -x "$f" ] && NODE="$f"; done
if [ -z "$NODE" ]; then echo "Il manque Node.js. Installe-le depuis https://nodejs.org puis relance ce fichier."; read -r -p "Appuie sur Entrée pour fermer."; exit 1; fi
OUVRE=1 caffeinate -dims "$NODE" serveur.js
read -r -p "Le jeu est arrêté. Appuie sur Entrée pour fermer."
